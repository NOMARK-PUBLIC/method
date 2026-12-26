#!/usr/bin/env node
/**
 * SessionEnd: enforce FR-004 — close the outcome loop.
 *
 * "IF a delegation, allocation or phase is opened THEN it may not be considered
 * settled until a terminal outcome record exists; an absent record is an open
 * loop, never a success."
 *
 * 39 allocations sat open across ten days ($185.50 planned) because nothing ever
 * looked. An absent outcome is indistinguishable from work still in flight, so
 * nobody could tell the difference between "running" and "abandoned".
 *
 * WHY AUTO-RECONCILE RATHER THAN WARN OR BLOCK
 *
 * A warning was tried by precedent and does not work: LES-002 was a warning for
 * 19 days and the same class recurred four times. But blocking SessionEnd is
 * worse — a session ends with open allocations precisely BECAUSE something went
 * wrong, so blocking compounds a failure instead of preventing one, and it can
 * wedge a session that legitimately cannot close (a dead worker cannot report).
 *
 * So this closes the loop honestly instead: every allocation this session opened
 * and did not close is recorded `verified: null, unresolved: true` with the reason
 * and timestamp. That is not an invented result — it is the only thing actually
 * known, and it is strictly more informative than silence. After this hook runs,
 * "no outcome record" can only mean "still running", never "quietly abandoned".
 *
 * Under NOMARK_HOOK_PROFILE=strict it additionally reports non-zero so the gap is
 * loud, matching allocation-guard's existing profile convention.
 *
 * FAIL-SOFT: a session must never fail to end because bookkeeping failed.
 *
 * Hook ID: allocation-closure
 */
"use strict";

const fs = require("fs");
const path = require("path");

const HOOK_ID = "allocation-closure";
const HOOK_EVENTS = ["SessionEnd"];

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) return { exitCode: 0 };

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const sessionId = ctx.session_id || env.CLAUDE_CODE_SESSION_ID || null;
  // Without a session id this hook cannot tell which allocations THIS session
  // owes an outcome for, and reconciling another session's live work would be
  // worse than doing nothing.
  if (!sessionId) return { exitCode: 0 };

  const root = env.CLAUDE_PROJECT_DIR || process.cwd();
  const allocate = path.join(root, "packages", "method", "nomark_v2", "code", "scripts", "allocate.cjs");
  const ledger = path.join(root, ".nomark", "metrics", "allocations.jsonl");
  if (!fs.existsSync(allocate) || !fs.existsSync(ledger)) return { exitCode: 0 };

  let openAllocations;
  let reconcileOpen;
  try {
    ({ openAllocations, reconcileOpen } = require(allocate));
    if (typeof openAllocations !== "function" || typeof reconcileOpen !== "function") return { exitCode: 0 };
  } catch {
    return { exitCode: 0 };
  }

  try {
    const open = openAllocations(ledger, { sessionId });
    if (open.length === 0) return { exitCode: 0 };

    const planned = open.reduce((a, r) => a + ((r.expected && r.expected.cost_usd) || 0), 0);
    reconcileOpen(ledger, {
      before: null,
      sessionId,
      reason: `session ${sessionId} ended without recording an outcome (FR-004 auto-reconcile)`,
    });

    let stderr =
      `[ALLOCATION-CLOSURE] ${open.length} allocation(s) opened this session had no outcome ` +
      `($${planned.toFixed(2)} planned). Recorded as UNRESOLVED — an honest unknown, not a result.\n` +
      `[ALLOCATION-CLOSURE] Close them properly next time: ` +
      `allocate.cjs outcome --allocation-id <id> --verified true|false\n`;

    if (env.NOMARK_HOOK_PROFILE === "strict") {
      stderr += "[ALLOCATION-CLOSURE] strict profile: unclosed allocations are a reportable gap.\n";
      return { exitCode: 2, stderr };
    }
    return { exitCode: 0, stderr };
  } catch {
    return { exitCode: 0 };
  }
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
