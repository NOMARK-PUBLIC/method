#!/usr/bin/env node
/**
 * Stop: Owner-Tenant Session Ingestion (F-082 AC-3)
 *
 * Submits the newest finalized session record from .nomark/sessions/ to the
 * nomark-cloud product front door (https://mcp.nomark.ai/extract) as the
 * owner tenant, using the owner API key from .nomark/private/nomark.env —
 * never the Supabase service key.
 *
 * One fact per session: decisions from the session-summary when present,
 * else the session descriptor (scope/features/topics) — always real data,
 * never fabricated. The file's DO-NOT-TRAIN canary token rides along in the
 * payload and is preserved on every ledger row (F-082 AC-2).
 *
 * Best-effort seam, same contract as the telemetry mirrors: every outcome is
 * a visible one-liner on stderr, exit 0 always, a commit/Stop is never
 * blocked. Ingest log: .nomark/metrics/session-ingest.jsonl (dedup key).
 *
 * CLI: node session-ingest.cjs [--file <session.jsonl>] [--dry-run]
 * Hook ID: session-ingest
 */
const fs = require("fs");
const path = require("path");

const PROJECT_DIR = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const SESSIONS_DIR = path.join(PROJECT_DIR, ".nomark", "sessions");
const KEY_FILE = path.join(PROJECT_DIR, ".nomark", "private", "nomark.env");
const KEY_NAME = "NOMARK_API_KEY";
const INGEST_LOG = path.join(PROJECT_DIR, ".nomark", "metrics", "session-ingest.jsonl");
const EXTRACT_URL = process.env.NOMARK_EXTRACT_URL || "https://mcp.nomark.ai/extract";

function out(msg) {
  process.stderr.write(`[SESSION INGEST] ${msg}\n`);
}

function readApiKey() {
  try {
    for (const line of fs.readFileSync(KEY_FILE, "utf8").split("\n")) {
      const [name, ...rest] = line.split("=");
      if (name.trim() === KEY_NAME && rest.length > 0) {
        return rest.join("=").trim();
      }
    }
  } catch {
    // fall through — visible skip below
  }
  return null;
}

function readRecords(file) {
  const records = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      // forward-compatibility rule: skip unreadable records
    }
  }
  return records;
}

function newestFinalizedSession() {
  let files;
  try {
    files = fs.readdirSync(SESSIONS_DIR).filter((f) => f.endsWith(".jsonl")).sort();
  } catch {
    return null;
  }
  for (const f of files.reverse()) {
    const full = path.join(SESSIONS_DIR, f);
    const records = readRecords(full);
    if (records.some((r) => r.type === "session-summary")) {
      return { file: full, records };
    }
  }
  return null;
}

function alreadyIngested(sessionId) {
  try {
    return fs.readFileSync(INGEST_LOG, "utf8")
      .split("\n")
      .filter(Boolean)
      .some((l) => {
        try {
          return JSON.parse(l).session_id === sessionId;
        } catch {
          return false;
        }
      });
  } catch {
    return false;
  }
}

function buildPayload(records) {
  const canary = records.find((r) => r._record_type === "canary")?._canary;
  const meta = records.find((r) => r.type === "session-meta") ?? {};
  const summary = records.find((r) => r.type === "session-summary") ?? {};
  const sessionId = meta.id || `session-${Date.now()}`;

  const decisions = Array.isArray(summary.decisions) ? summary.decisions.filter(Boolean) : [];
  const value = decisions.length > 0
    ? decisions.join("; ").slice(0, 800)
    : [
        meta.scope ? `scope=${meta.scope}` : null,
        Array.isArray(meta.features) && meta.features.length ? `features=${meta.features.join(",")}` : null,
        Array.isArray(meta.topics) && meta.topics.length ? `topics=${meta.topics.slice(0, 6).join(",")}` : null,
      ].filter(Boolean).join("; ").slice(0, 800);

  if (!value) return null;

  return {
    sessionId,
    body: {
      source: "nomark-code-session",
      canary,
      facts: [{
        field: `session_${sessionId}`,
        value,
        evidence: decisions.length > 0
          ? `session-summary decisions (${meta.date ?? "undated"})`
          : `session-meta descriptor (${meta.date ?? "undated"}) — no decisions recorded`,
        confidence: decisions.length > 0 ? 0.8 : 0.5,
      }],
    },
  };
}

async function main() {
  if ((process.env.NOMARK_DISABLED_HOOKS || "").includes("session-ingest")) return;

  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const fileArg = args.includes("--file") ? args[args.indexOf("--file") + 1] : null;

  const session = fileArg
    ? { file: fileArg, records: readRecords(fileArg) }
    : newestFinalizedSession();
  if (!session) {
    out("skipped — no finalized session in .nomark/sessions/");
    return;
  }

  const payload = buildPayload(session.records);
  if (!payload) {
    out(`skipped — nothing ingestible in ${path.basename(session.file)}`);
    return;
  }
  if (!fileArg && alreadyIngested(payload.sessionId)) {
    out(`skipped — ${payload.sessionId} already ingested`);
    return;
  }

  if (dryRun) {
    out(`dry-run payload for ${payload.sessionId}:`);
    process.stderr.write(JSON.stringify(payload.body, null, 2) + "\n");
    return;
  }

  const key = readApiKey();
  if (!key) {
    out(`skipped — no ${KEY_NAME} in .nomark/private/nomark.env (owner key, never the service key)`);
    return;
  }

  let result;
  try {
    const res = await fetch(EXTRACT_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload.body),
      signal: AbortSignal.timeout(8000),
    });
    const body = await res.json().catch(() => ({}));
    result = { status: res.status, signals: body.signalsExtracted ?? null, error: body.error ?? null };
  } catch (err) {
    out(`skipped (transport error) — ${err.message}`);
    return;
  }

  if (result.status !== 200) {
    out(`failed (HTTP ${result.status}) — ${result.error ?? "unknown"}`);
    return;
  }

  try {
    fs.mkdirSync(path.dirname(INGEST_LOG), { recursive: true });
    fs.appendFileSync(INGEST_LOG, JSON.stringify({
      session_id: payload.sessionId,
      file: path.basename(session.file),
      at: new Date().toISOString(),
      signals: result.signals,
      canary: Boolean(payload.body.canary),
    }) + "\n");
  } catch {
    // log write failure is not worth more than the line below
  }
  out(`ingested ${payload.sessionId} (${result.signals} signal(s), canary=${Boolean(payload.body.canary)})`);
}

main().catch((err) => {
  out(`skipped (unexpected error) — ${err.message}`);
});
