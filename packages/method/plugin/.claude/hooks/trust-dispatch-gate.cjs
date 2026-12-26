#!/usr/bin/env node
'use strict';
/**
 * PreToolUse: trust-gated subagent dispatch (constitutional-stack fix #3).
 *
 * Makes the essay's flagship claim — "a runtime read the score and closed the
 * capability" — literally true for subagent dispatch. CHARTER Article XI.3:
 *   - 0.2–0.49 Restricted → "No subagent dispatch"
 *   - 0.0–0.19 Probation  → no autonomous action
 * This hook reads the live trust score before an Agent (subagent) dispatch and
 * BLOCKS it (exit 2) when score < 0.5 — enforcement by a separate process, not
 * advisory prose the model self-applies (autonomy-signal.cjs stays read-only).
 *
 * Dispatch requires a finite score in [0, 1]. A missing or damaged trust record
 * leaves the operator able to inspect the project and restore a verified score.
 *
 * The threshold itself is no longer this file's to hold. It resolves a score to
 * a level and asks scripts/lib/authority.cjs, the one pure decision function
 * (buzz pick 4) — which is where the 'subagent-dispatch' minimum now lives,
 * alongside every other action class, matrix-tested.
 *
 * This gate necessarily enforces the WEAKER of the CHARTER's two dispatch
 * clauses. XI.3 forbids subagent dispatch outright at Restricted, and forbids
 * *autonomous* dispatch at Supervised — a distinction a PreToolUse hook cannot
 * draw, because nothing in the tool payload says whether the owner asked for
 * this dispatch. So it decides 'subagent-dispatch' and leaves
 * 'subagent-dispatch-autonomous' to callers that know, rather than guessing and
 * blocking owner-directed work at 0.5–0.79.
 *
 * Hook ID: trust-dispatch-gate
 */
const fs = require('node:fs');
const path = require('node:path');

const { decideAuthority, levelForScore } = require('../../scripts/lib/authority.cjs');

const DISPATCH_TOOLS = new Set(['Agent', 'Task']);
const DISPATCH_ACTION = 'subagent-dispatch';

function run(input, env = process.env) {
  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }
  if (!ctx || !DISPATCH_TOOLS.has(ctx.tool_name)) return { exitCode: 0 };

  const projectDir = env.CLAUDE_PROJECT_DIR || process.cwd();
  const scoreFile = path.join(projectDir, '.nomark', 'metrics', 'trust', 'score.json');

  let score;
  try {
    const data = JSON.parse(fs.readFileSync(scoreFile, 'utf8'));
    score = typeof data.current === 'number' ? data.current : (typeof data.score === 'number' ? data.score : null);
  } catch {
    score = null;
  }
  if (!Number.isFinite(score) || score < 0 || score > 1) {
    return { exitCode: 2, stderr: '[TRUST DISPATCH GATE] A verified trust score in [0, 1] is required for delegation.\n' };
  }

  const verdict = decideAuthority({ action: DISPATCH_ACTION, score });
  if (!verdict.allowed) {
    return {
      exitCode: 2,
      stderr:
        `[TRUST DISPATCH GATE] BLOCKED: trust ${score} → ${levelForScore(score)}, ` +
        `${DISPATCH_ACTION} needs ${verdict.minLevel} (CHARTER ${verdict.charter}). ` +
        `Earn trust via verified completions or request an owner /commend before ` +
        `dispatching subagents.\n`,
    };
  }
  return { exitCode: 0 };
}

const HOOK_ID = 'trust-dispatch-gate';
const HOOK_EVENTS = ['PreToolUse'];

if (require.main === module) {
  let input = '';
  try {
    input = fs.readFileSync(0, 'utf8');
  } catch {
    process.exit(0);
  }
  const verdict = run(input);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
