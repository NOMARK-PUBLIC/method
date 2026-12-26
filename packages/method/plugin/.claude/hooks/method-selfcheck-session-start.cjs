#!/usr/bin/env node
'use strict';
/**
 * SessionStart: surface method self-diagnosis (EP-019 #1).
 *
 * Runs the method-selfcheck meta-monitor and surfaces any findings (saturated
 * metrics, mono-failure breach distributions, dead telemetry) at session start —
 * so the failure class a human had to find by hand in the 2026-05-30 audit is
 * caught automatically, every session.
 *
 * Cost-disciplined (EP-019 #2): emits a systemMessage ONLY when there are
 * findings; stays silent when CLEAN. Defensive: any error → continue, exit 0.
 *
 * Hook ID: method-selfcheck-session-start
 */
const HOOK_ID = 'method-selfcheck-session-start';
const HOOK_EVENTS = ['SessionStart'];

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || '').includes(HOOK_ID)) {
    return { exitCode: 0, stdout: JSON.stringify({ continue: true }) + '\n' };
  }
  try {
    const selfcheck = require('../../scripts/method-selfcheck.cjs');
    const { findings } = selfcheck.run();
    // Only actionable findings (warn/action) trigger the session-start banner. An
    // `info` finding — e.g. a clean repo whose trust score is pinned at the healthy
    // 1.0 ceiling — is real signal worth keeping in the tool's own output, but
    // nagging it every session is the false positive this hook was reported for.
    // Info stays visible on demand via `node scripts/method-selfcheck.cjs`.
    const actionable = findings.filter((f) => f.severity === 'warn' || f.severity === 'action');
    if (!actionable.length) {
      return { exitCode: 0, stdout: JSON.stringify({ continue: true }) + '\n' }; // silent when nothing actionable
    }
    const lines = actionable.map(
      (f) => `- [${f.severity.toUpperCase()}] ${f.check}: ${f.message}`
    );
    const systemMessage =
      `## Method self-check — ${actionable.length} finding(s)\n\n` +
      lines.join('\n') +
      `\n\nThe method's own telemetry shows a degraded signal. Run \`node nomark_v2/code/scripts/method-selfcheck.cjs\` for detail.`;
    return { exitCode: 0, stdout: JSON.stringify({ continue: true, systemMessage }) + '\n' };
  } catch {
    return { exitCode: 0, stdout: JSON.stringify({ continue: true }) + '\n' }; // never block a session
  }
}

if (require.main === module) {
  const verdict = run('');
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  process.exit(verdict.exitCode || 0);
} else {
  module.exports = { HOOK_EVENTS, HOOK_ID, run };
}
