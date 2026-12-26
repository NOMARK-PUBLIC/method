#!/usr/bin/env node
/**
 * Stop hook: deterministic corpus capture (F-097 STORY-FW-002).
 *
 * F-074 built `ndo-emit.mjs` — a fail-closed, schema-validated writer for governed
 * Decision -> Outcome records — and then wired it to almost nothing. Its PRD lists the
 * call sites as a deferred backlog, first item: "BLOCKED stories at close (progress.md /
 * graph) -> blocked". `.nomark/outcomes/` has never existed in this checkout, so the
 * failure class the outcome model needs has had no producer at all.
 *
 * This hook is that producer, and the point is that it is a HOOK. Nothing here waits for
 * an agent to run a skill, remember a command, or decide that this session was worth
 * recording. It fires on Stop, reads the same progress.md projection the session-evidence
 * hook already uses, and deposits one record.
 *
 * ── What it will NOT do ────────────────────────────────────────────────────────────
 *
 * FAIL-SOFT, ALWAYS. A broken emitter, an absent store, a malformed progress.md — none of
 * them may cost the user their turn. Every path returns exitCode 0. This hook produces
 * telemetry; it is not a gate. Its ABSENCE is gated instead, by the `corpus-capture`
 * knight exit check (STORY-FW-003), which is what makes silent breakage impossible
 * without making breakage fatal.
 *
 * NO RECORD FOR A SESSION STILL IN FLIGHT. Only DONE and BLOCKED are terminal. IN
 * PROGRESS and PARTIAL get nothing, per allocate.cjs's FR-004 doctrine: "an absent record
 * is an open loop, never a success." Emitting `succeeded` for unfinished work would
 * poison the corpus with exactly the survivorship bias this feature exists to correct.
 *
 * NO LEAKY FEATURES. The story counts that produced the label stay out of the Decision
 * record and live only in `observed_outcome` prose, which no loader featurizes. Measured
 * on the live chain: outcome==BLOCKED <=> blocked>0 <=> done<total, so promoting those
 * counts would restate the label as a predictor. `purpose` is deliberately fixed for the
 * same reason — `purpose_len` IS a feature, so a purpose string that grew with the story
 * count would smuggle the label in through its length.
 *
 * Hook ID: flywheel-capture
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const HOOK_ID = "flywheel-capture";
const HOOK_EVENTS = ["Stop"];

/** Terminal projections only. PARTIAL / IN PROGRESS are open loops — see the header. */
const TERMINAL = { DONE: "succeeded", BLOCKED: "blocked" };

/** Fixed by design: purpose_len is a feature, so this string must not vary with status. */
const PURPOSE = "Session-scoped governed work, recorded at session end by flywheel-capture.";

const EMITTER_REL = "packages/method/nomark_v2/code/scripts/ndo-emit.mjs";
const STORE_REL = ".nomark/outcomes/ledger.jsonl";
const EVIDENCE_REL = ".nomark/evidence/session-evidence.jsonl";
const BREACHES_REL = ".nomark/audit/breaches.jsonl";
const EMIT_TIMEOUT_MS = 15000;

/** The projection is single-sourced from the observe hook — never re-implemented here.
 * A distributed harness copy may resolve the sibling differently, and a missing module
 * must not crash a session, so the require is defensive and capture simply no-ops. */
function loadProjector() {
  try {
    return require("./observe-session-end.cjs").determineOutcome;
  } catch {
    return null;
  }
}

/** The application ledger (STORY-FW-006a). Optional by the same rule as everything else
 * here: a missing sibling must not cost a turn. */
function loadApplications() {
  try {
    return require("../../scripts/instinct-applications.cjs");
  } catch {
    return null;
  }
}

/** True when this session already has a Decision in the store (Stop can re-fire). */
function alreadyRecorded(root, decisionId) {
  const store = path.join(root, STORE_REL);
  let text;
  try {
    text = fs.readFileSync(store, "utf8");
  } catch {
    return false; // no store yet — nothing recorded
  }
  // Substring pre-filter first: the store is append-only and grows without bound, and
  // JSON.parse per line on every Stop would be the expensive path for the common answer.
  if (!text.includes(`"${decisionId}"`)) return false;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line);
      if (rec._record_type === "decision" && rec.decision_id === decisionId) return true;
    } catch {
      /* a torn line is not a match */
    }
  }
  return false;
}

/** Risk from a recorded integrity breach for THIS session — a process fact, not a status.
 * Deliberately not derived from the outcome: that would be the label wearing a hat. */
function riskLevel(root, sessionId) {
  if (!sessionId || sessionId === "unknown") return "low";
  try {
    const text = fs.readFileSync(path.join(root, BREACHES_REL), "utf8");
    if (!text.includes(sessionId)) return "low";
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line);
        if (rec.session_id === sessionId && rec.class) return "high";
      } catch {
        /* skip */
      }
    }
  } catch {
    /* no breach ledger — low */
  }
  return "low";
}

function run(input) {
  try {
    let ctx = {};
    try {
      ctx = JSON.parse(input || "{}") || {};
    } catch {
      return { exitCode: 0 };
    }

    const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
    const sessionId = ctx.session_id || "unknown";
    if (sessionId === "unknown") return { exitCode: 0 }; // cannot key a record

    const determineOutcome = loadProjector();
    if (!determineOutcome) return { exitCode: 0 };

    let progress;
    try {
      progress = fs.readFileSync(path.join(root, "progress.md"), "utf8");
    } catch {
      return { exitCode: 0 }; // no progress.md — nothing governed to record
    }

    const projection = determineOutcome(progress) || {};
    const status = TERMINAL[projection.outcome];
    if (!status) return { exitCode: 0 }; // open loop — correctly leaves no record

    // Settle every instinct this session was shown, using the terminal outcome already
    // computed above. Deliberately BEFORE the alreadyRecorded short-circuit: the NDO
    // record and the application ledger are separate stores, and a re-fired Stop must
    // still be able to settle if the first attempt's ledger write failed. Idempotent per
    // session, so doing it twice is free.
    const applications = loadApplications();
    if (applications) {
      try {
        applications.settleSession(root, { sessionId, outcome: projection.outcome });
      } catch { /* telemetry never costs a turn */ }
    }

    const decisionId = `session:${sessionId}`;
    if (alreadyRecorded(root, decisionId)) return { exitCode: 0 };

    const emitter = path.join(root, EMITTER_REL);
    if (!fs.existsSync(emitter)) return { exitCode: 0 };

    const args = [
      emitter,
      "emit",
      "--decision-id", decisionId,
      "--outcome", status,
      "--type", "session",
      "--risk", riskLevel(root, sessionId),
      "--purpose", PURPOSE,
      // Counts live in the prose, never in the Decision — see the header.
      "--observed",
      `progress.md projection at session end: ${projection.outcome} ` +
        `(${projection.done || 0} done, ${projection.blocked || 0} blocked, of ${projection.total || 0}).`,
      "--root", root,
    ];
    // Cite the signed chain so evidence_boundary "required" is one this record honours.
    if (fs.existsSync(path.join(root, EVIDENCE_REL))) {
      args.push("--evidence-ref", EVIDENCE_REL, "--evidence-type", "record");
    }

    try {
      execFileSync("node", args, { cwd: root, stdio: "ignore", timeout: EMIT_TIMEOUT_MS });
    } catch (err) {
      // Fail-closed emitter rejected the record, or node is unavailable. Either way the
      // turn ends; the missing record is the exit check's business, not ours.
      return { exitCode: 0, stderr: `[${HOOK_ID}] emit skipped: ${err.message}\n` };
    }

    return { exitCode: 0, stderr: `[${HOOK_ID}] recorded ${decisionId} [${status}]\n` };
  } catch (err) {
    // The contract is absolute: capture never costs a turn.
    return { exitCode: 0, stderr: `[${HOOK_ID}] skipped: ${err.message}\n` };
  }
}

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
} else {
  module.exports = { run, HOOK_ID, HOOK_EVENTS, TERMINAL, alreadyRecorded, riskLevel };
}
