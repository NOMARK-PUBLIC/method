#!/usr/bin/env node
"use strict";

// Memory Firewall — load-time provenance verification + quarantine (F-074 Phase 3, US-015).
//
// SessionStart hook. Before memory content enters context, it re-verifies the
// four *signed* surfaces against the memory-integrity ledger written by US-014:
//   1. hash-chain integrity  (order + no insert/remove/tamper of ledger records)
//   2. per-entry HMAC         (authorship — the entry was signed by the local key)
//   3. content match          (the on-disk file still hashes to its signed hash)
//
// STRICT from day 1 (owner decision, Clarifications 2026-07-19): any entry that
// is tampered or unverifiable has its file MOVED ASIDE to
// .nomark/quarantine/memory/ (original path recorded in a .meta.json sidecar)
// with a loud stderr announcement naming surface + path — zero silent loads.
// Restore is manual. When no ledger exists yet the firewall is inert (nothing
// is signed to verify against — grandfathering happens via the US-014 attest).
//
// Ledger record contract (kept in lockstep with packages/secure/src/verify):
//   { surface, path, content_hash, ts, prev_hash, hash, hmac }
//   hash = sha256(canonicalJSON(record minus {hash,hmac}))
//   hmac = HMAC-SHA256(canonicalJSON(record minus {hmac}), decoded key)   // key in .nomark/private/
//   prev_hash links to prior record's hash; genesis = 64 zeros.
//
// The ledger colocates with its key at .nomark/private/memory-integrity.jsonl
// (both gitignored). The key is hex-decoded to bytes before HMAC — writer and
// reader derive the identical key from the same file.
//
// Always exits 0: a verification problem quarantines + announces, it never
// blocks the session from starting (a blocked start is worse than a flagged one).

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const HOOK_ID = "memory-provenance-session-start";
const GENESIS = "0".repeat(64);

function sha256Hex(s) {
  return crypto.createHash("sha256").update(s, "utf8").digest("hex");
}

function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = sortKeysDeep(value[k]);
    return out;
  }
  return value;
}

function canonicalize(record) {
  return JSON.stringify(sortKeysDeep(record));
}

function chainBodyHash(rec) {
  const { hash, hmac, ...body } = rec;
  return sha256Hex(canonicalize(body));
}

function readKey(keyPath) {
  if (!fs.existsSync(keyPath)) return null;
  const raw = fs.readFileSync(keyPath, "utf8").trim();
  if (raw.length > 0 && raw.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  return Buffer.from(raw, "utf8");
}

function hmacValid(rec, key) {
  if (key === null) return false;
  const stored = rec.hmac;
  if (typeof stored !== "string" || stored.length === 0) return false;
  const { hmac, ...body } = rec;
  const expected = crypto.createHmac("sha256", key).update(canonicalize(body), "utf8").digest("hex");
  if (stored.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(stored, "utf8"), Buffer.from(expected, "utf8"));
}

const REQUIRED = ["surface", "path", "content_hash", "ts", "prev_hash", "hash", "hmac"];

function readLedger(ledgerPath) {
  if (!fs.existsSync(ledgerPath)) return { present: false, records: [] };
  const records = [];
  for (const line of fs.readFileSync(ledgerPath, "utf8").split("\n")) {
    const t = line.trim();
    if (t.length === 0) continue;
    let obj;
    try {
      obj = JSON.parse(t);
    } catch {
      continue;
    }
    if (obj === null || typeof obj !== "object") continue;
    if ("_record_type" in obj || "_canary" in obj) continue;
    if (!REQUIRED.every((f) => typeof obj[f] === "string")) continue;
    records.push(obj);
  }
  return { present: true, records };
}

// Returns { ledgerPresent, chainOk, chainBreakIndex, verified[], quarantine[], missing[], recordCount }.
function verify(root, ledgerPath, keyPath) {
  const { present, records } = readLedger(ledgerPath);
  if (!present) {
    return { ledgerPresent: false, chainOk: true, verified: [], quarantine: [], missing: [], recordCount: 0 };
  }

  const chainValid = new Array(records.length).fill(false);
  let expectedPrev = GENESIS;
  let broken = false;
  let chainBreakIndex;
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const linkOk = !broken && rec.prev_hash === expectedPrev && rec.hash === chainBodyHash(rec);
    chainValid[i] = linkOk;
    if (!linkOk && !broken) {
      broken = true;
      chainBreakIndex = i + 1;
    }
    expectedPrev = rec.hash;
  }

  const key = readKey(keyPath);
  const latest = new Map();
  for (let i = 0; i < records.length; i++) latest.set(records[i].path, i);

  const verified = [];
  const quarantine = [];
  const missing = [];

  for (const [p, idx] of latest) {
    const rec = records[idx];
    const base = { surface: rec.surface, path: p };
    if (!chainValid[idx]) {
      quarantine.push({ ...base, status: "unverifiable", reason: "hash chain broken at or before this entry" });
      continue;
    }
    if (!hmacValid(rec, key)) {
      quarantine.push({
        ...base,
        status: "unverifiable",
        reason: key === null ? "signing key absent — provenance cannot be established" : "HMAC invalid — entry not signed by the key",
      });
      continue;
    }
    const abs = path.isAbsolute(p) ? p : path.join(root, p);
    if (!fs.existsSync(abs)) {
      missing.push({ ...base, status: "missing", reason: "signed file no longer exists on disk" });
      continue;
    }
    const actual = sha256Hex(fs.readFileSync(abs, "utf8"));
    if (actual !== rec.content_hash) {
      quarantine.push({ ...base, status: "tampered", reason: "on-disk content hash does not match signed hash", ledgerContentHash: rec.content_hash, actualContentHash: actual });
      continue;
    }
    verified.push({ ...base, status: "verified" });
  }

  return { ledgerPresent: true, chainOk: !broken, chainBreakIndex, verified, quarantine, missing, recordCount: records.length };
}

function quarantineFile(root, verdict) {
  const dir = process.env.NOMARK_QUARANTINE_ROOT
    ? path.join(process.env.NOMARK_QUARANTINE_ROOT, ".nomark", "quarantine", "memory")
    : path.join(root, ".nomark", "quarantine", "memory");
  fs.mkdirSync(dir, { recursive: true });

  const abs = path.isAbsolute(verdict.path) ? verdict.path : path.join(root, verdict.path);
  const ts = new Date().toISOString();
  const stamp = ts.replace(/[:.]/g, "-");
  const nonce = crypto.randomBytes(3).toString("hex");
  const flat = verdict.path.replace(/[/\\]/g, "__");
  const dest = path.join(dir, `${stamp}-${nonce}__${flat}`);

  let moved = false;
  if (fs.existsSync(abs)) {
    try {
      fs.renameSync(abs, dest);
      moved = true;
    } catch {
      fs.copyFileSync(abs, dest);
      fs.unlinkSync(abs);
      moved = true;
    }
  }

  const meta = {
    ts,
    surface: verdict.surface,
    original_path: verdict.path,
    status: verdict.status,
    reason: verdict.reason,
    ledger_content_hash: verdict.ledgerContentHash,
    actual_content_hash: verdict.actualContentHash,
    quarantined_to: moved ? dest : null,
    moved,
  };
  fs.writeFileSync(`${dest}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`, "utf8");
  return { dest, moved };
}

// Injection scan of provenance-verified content entering context (US-016).
// Reuses the Phase 1 classifier via the BUILT @nomark-ai/secure package —
// packages/secure/dist must exist (pnpm --filter @nomark-ai/secure build).
// A missing/failed scanner is a LOUD fail-open announcement, never a silent
// load: provenance verification still ran, only the content scan is skipped.
function loadScanner(root) {
  const dist = process.env.NOMARK_SECURE_DIST || path.join(root, "packages", "secure", "dist", "index.cjs");
  if (!fs.existsSync(dist)) return { scan: null, reason: `built package absent at ${dist}` };
  try {
    const mod = require(dist);
    if (typeof mod.scanMemoryEntry !== "function") {
      return { scan: null, reason: "scanMemoryEntry not exported from built package" };
    }
    return { scan: mod.scanMemoryEntry, reason: null };
  } catch (err) {
    return { scan: null, reason: `require failed: ${err && err.message ? err.message : err}` };
  }
}

// Runs the classifier over each provenance-verified entry. Suspicious entries
// move to the quarantine list (status "injection") — same strict handling as
// provenance failures. Returns { scanned, flagged, durationMs, skippedReason }.
function scanVerified(root, report) {
  const { scan, reason } = loadScanner(root);
  if (!scan) return { scanned: 0, flagged: 0, durationMs: 0, skippedReason: reason };

  const start = process.hrtime.bigint();
  let scanned = 0;
  let flagged = 0;
  const stillVerified = [];
  for (const v of report.verified) {
    const abs = path.isAbsolute(v.path) ? v.path : path.join(root, v.path);
    let result;
    try {
      result = scan(
        { surface: v.surface, path: abs, content: fs.readFileSync(abs, "utf8") },
        { root: process.env.NOMARK_QUARANTINE_ROOT || root }
      );
    } catch (err) {
      // Per-entry scanner fault: loud fail-open for THIS entry only.
      process.stderr.write(`[memory-firewall] scan error (fail-open) ${v.surface}: ${v.path} — ${err && err.message ? err.message : err}\n`);
      stillVerified.push(v);
      continue;
    }
    scanned++;
    if (result.verdict === "quarantined") {
      flagged++;
      report.quarantine.push({
        surface: v.surface,
        path: v.path,
        status: "injection",
        reason: `injection classifier verdict ${result.classify && result.classify.verdict ? result.classify.verdict : "suspicious"} — content quarantined, not loaded`,
      });
    } else {
      stillVerified.push(v);
    }
  }
  report.verified = stillVerified;
  const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
  return { scanned, flagged, durationMs, skippedReason: null };
}

const HOOK_EVENTS = ["SessionStart"];

function run(input, env = process.env) {
  const list = env.NOMARK_DISABLED_HOOKS || "";
  if (list.split(/[,\s]+/).includes(HOOK_ID)) return { exitCode: 0 };
  const root = env.CLAUDE_PROJECT_DIR || process.cwd();
  const ledgerPath = env.NOMARK_MEMORY_LEDGER || path.join(root, ".nomark", "private", "memory-integrity.jsonl");
  const keyPath = env.NOMARK_MEMORY_KEY || path.join(root, ".nomark", "private", "memory-integrity.key");
  let stderr = "";

  let report;
  try {
    report = verify(root, ledgerPath, keyPath);
  } catch (err) {
    // Never block session start on a verifier fault — announce and continue.
    return { exitCode: 0, stderr: `[memory-firewall] verification error (fail-open): ${err && err.message ? err.message : err}\n` };
  }

  if (!report.ledgerPresent) {
    return { exitCode: 0 };
  }

  const scanSummary = scanVerified(root, report);
  if (scanSummary.skippedReason) {
    stderr += `[memory-firewall] injection scan SKIPPED (fail-open): ${scanSummary.skippedReason}\n`;
  } else if (scanSummary.scanned > 0) {
    stderr += `[memory-firewall] injection scan: ${scanSummary.scanned} entr${scanSummary.scanned === 1 ? "y" : "ies"} scanned in ${scanSummary.durationMs.toFixed(1)}ms, ${scanSummary.flagged} flagged.\n`;
  }

  if (report.quarantine.length === 0) {
    stderr += `[memory-firewall] provenance OK — ${report.verified.length} signed surface(s) verified, chain intact.\n`;
    return { exitCode: 0, stderr };
  }

  // Loud announcement — one line per quarantined surface, never a silent load.
  stderr += "╔══════════════════════════════════════════════════════════════════╗\n";
  stderr += "║  MEMORY FIREWALL — provenance verification FAILED (STRICT)          ║\n";
  stderr += "╚══════════════════════════════════════════════════════════════════╝\n";
  if (!report.chainOk) {
    stderr += `[memory-firewall] ledger hash chain broken at record ${report.chainBreakIndex}.\n`;
  }
  for (const v of report.quarantine) {
    const q = quarantineFile(root, v);
    stderr += `[memory-firewall] QUARANTINED ${v.surface}: ${v.path} — ${v.status} (${v.reason}); moved to ${q.moved ? q.dest : "(file already absent)"}. NOT loaded.\n`;
  }
  stderr += `[memory-firewall] ${report.quarantine.length} entr${report.quarantine.length === 1 ? "y" : "ies"} quarantined to .nomark/quarantine/memory/ — restore is manual.\n`;
  return { exitCode: 0, stderr };
}

if (require.main === module) {
  const verdict = run("");
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { verify, canonicalize, chainBodyHash, hmacValid, readLedger, loadScanner, scanVerified, run, HOOK_ID, HOOK_EVENTS };
