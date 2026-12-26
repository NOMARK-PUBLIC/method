#!/usr/bin/env node
'use strict';
/**
 * PreToolUse: advisory large-read delegation gate.
 *
 * Intent
 *   When Claude is about to read a large, non-governance file whole, put one
 *   short note in front of the model offering a cheaper route — delegate the
 *   read to a subagent on a cheap model and keep only the answer in context.
 *   Adopted from spotify/portal-ai-plugins' `shunt` check-file-size hook with
 *   the posture inverted: shunt DENIES the Read, this one only advises.
 *   See docs/audits/shunt-hook-pattern-assessment-2026-09-14.md §3.3
 *   ("Build the gate advisory-first, on additionalContext, not deny").
 *
 *   The advice travels on stdout as
 *   `hookSpecificOutput.additionalContext`, NOT on stderr. Per the published
 *   Claude Code hook reference, stderr from a hook that exits 0 reaches the
 *   debug log only and the model never sees it. Measured against
 *   dispatch-registry.json at the time of writing: of the 16 OTHER hooks on
 *   PreToolUse, all 16 write to stderr and 15 carry no additionalContext path
 *   at all (knight-hook.cjs is the one exception) — so whatever they say on an
 *   exit-0 path is said to nobody. Re-derive rather than trust this count; the
 *   registry moves. The
 *   deprecated top-level `decision` field is deliberately not used
 *   (assessment doc, "What not to take").
 *
 * Failure Mode
 *   FAILS OPEN, on purpose, at every error path: unparseable payload, missing
 *   field, stat/read failure, an inconclusive bounded count — all return
 *   `{ exitCode: 0 }` with no advice. It never returns exitCode 2 and never
 *   emits a permissionDecision, so it cannot deny anything.
 *
 *   This does not contradict docs/reference/fail-closed-evaluation.md. That
 *   checklist governs guards at a trust boundary, where "I could not evaluate
 *   this" must mean "denied". This is an ECONOMIC advisory: the worst outcome
 *   of a miss is one read costing full price. The worst outcome of failing
 *   closed would be a broken advisory making the repo unreadable — the exact
 *   cost knight-hook.cjs:336-339 names for its DIAGNOSTIC_TOOLS exemption:
 *   "Denying them here protected nothing and cost everything: a session could
 *   not read the file that would explain why the hook was broken." Items 1
 *   (byte cap) and 4-as-inverted (any error ⇒ stay silent, never half-advise)
 *   of that checklist are still honoured.
 *
 * Trust Boundary
 *   Input is the raw PreToolUse payload string produced by the harness from
 *   agent-chosen tool arguments. `tool_input.file_path` is an agent-supplied
 *   path and is treated as untrusted: it is only ever passed to fs.openSync
 *   (read-only, no write, no spawn, no network) and echoed back into the
 *   advice truncated to PATH_DISPLAY_CAP characters. Nothing is executed.
 *   Symlinks are not resolved — the governance matcher runs on the literal
 *   path, so a symlink pointing at a governance file is a known bypass that
 *   costs at most an unwanted advisory, never a denied read.
 *
 * Invariants
 *   - Fires on tool_name === 'Read' only. Bash/Grep/Glob are out of scope:
 *     hook-dispatch.cjs merges the event's hookSpecificOutput by RANK, not by
 *     hook order — mergeHookSpecificOutput keeps the most restrictive
 *     permissionDecision any hook emitted (deny > ask > allow > absent) along
 *     with only that decision's reasons, and concatenates every hook's
 *     additionalContext. This hook emits additionalContext alone and never a
 *     permissionDecision, so it cannot lower a knight-hook.cjs deny in any
 *     registry position (and knight can never deny Read at all —
 *     DIAGNOSTIC_TOOLS). Read-only scope is therefore a scope choice, not a
 *     safety dependency on ordering.
 *   - GOVERNANCE_BASENAMES / GOVERNANCE_SEGMENTS are skipped unconditionally
 *     at any depth. CHARTER Article II forbids a second-hand summary standing
 *     in for a primary read of these; there is no threshold at which that
 *     becomes acceptable, so the exclusion is checked before the line count.
 *   - Never denies, never blocks, never writes to disk.
 *
 * Performance Shape
 *   One fstat plus at most READ_CAP (256 KiB) of a single sequential read,
 *   then a native Buffer#indexOf newline scan over what was read. No spawn,
 *   no `wc`, no recursion, one Buffer allocation bounded by READ_CAP.
 *   Chosen because every hook on PreToolUse (17 including this one, as the
 *   registry stands) shares ONE 10s budget and runs
 *   sequentially: 256 KiB is ~2 orders of magnitude above the byte size of a
 *   350-line source file, so the cap is never reached on the population this
 *   hook exists to advise on, while a pathological multi-MB file costs a
 *   fixed quarter-megabyte rather than its whole size. Files whose first
 *   READ_CAP bytes do not already settle the question are SKIPPED, not
 *   re-read — degrading to silence is the bounded outcome.
 *   A file of size <= threshold bytes cannot have more than threshold lines,
 *   so it short-circuits after the fstat with no read at all.
 *
 * Extension Point
 *   THRESHOLD_DEFAULT = 350 is inherited verbatim from Spotify's
 *   SHUNT_MIN_LINES, measured against a 162K-line Java monorepo. It has NO
 *   nomark-specific justification yet — .nomark/metrics/costs.jsonl is the
 *   thing that will set the real number (assessment doc §3.5), and until it
 *   has records any claimed saving would be a fabricated metric under CHARTER
 *   Article II. Tune via NOMARK_DELEGATE_MIN_LINES; change the default only
 *   against cost-ledger evidence. Escalating from advisory to "ask"/"deny"
 *   needs an owner adjudication (/board) first — assessment doc §2 finding 2.
 *
 * Validation
 *   node --test packages/method/nomark_v2/code/claude-harness/hooks/__tests__/delegate-read-advisor.test.cjs
 *   Passing = every assertion green, including the known-bypass cases which
 *   assert the bypass, not a fix for it.
 *
 * Hook ID: delegate-read-advisor
 */
const fs = require('node:fs');
const path = require('node:path');

const HOOK_ID = 'delegate-read-advisor';
const HOOK_EVENTS = ['PreToolUse'];

const THRESHOLD_DEFAULT = 350;
const READ_CAP = 256 * 1024;
const PATH_DISPLAY_CAP = 120;

const GOVERNANCE_BASENAMES = new Set([
  'charter.md',
  'nomark.md',
  'claude.md',
  'solution.md',
  'progress.md',
  'agents.md',
  'review.md',
]);

// Directory exclusions, matched on path SEGMENTS (not substrings) at any depth.
// Every entry is a multi-segment run. file_path arrives ABSOLUTE from the
// harness, so no run can be pinned to index 0 — specificity, not position, is
// what anchors an entry, and a one-segment run has none: it matches any
// directory anywhere that merely shares the name. The three `standards` runs
// name the governance trees that exist; a bare ['standards'] covered the same
// files plus any future src/standards/, for no gain.
const GOVERNANCE_SEGMENTS = [
  ['.nomark', 'evidence'],
  ['.nomark', 'memory'],
  ['docs', 'adr'],
  // Deliberately the bare segment at any depth, not the three subtrees that
  // exist today. The two failure directions are not symmetric: over-matching a
  // source directory named `standards` costs one advisory suggestion, while
  // under-matching lets a governance document be summarised, which CHARTER
  // Article II forbids absolutely. An exclusion list protecting an absolute
  // rule fails safe by excluding. This also covers files directly under
  // standards/ and any subtree added later without touching this hook.
  ['standards'],
  ['tasks', 'lessons.md'],
];

// path.posix.normalize collapses `.` and resolves `..` BEFORE the run match below.
// Without it `docs/./adr/x.md` and `docs/x/../adr/x.md` split into segment lists that
// no ['docs','adr'] run matches, and a governance document would be advised for
// summarisation — the one outcome this exclusion exists to make impossible. Backslashes
// are folded first so a Windows-style path normalises on the same code path. A leading
// `..` that survives normalisation is harmless here: it simply never matches a run.
function segments(filePath) {
  const posix = filePath.replace(/\\/g, '/');
  return path.posix
    .normalize(posix)
    .split('/')
    .filter((s) => Boolean(s) && s !== '.')
    .map((s) => s.toLowerCase());
}

function isGovernance(filePath) {
  const parts = segments(filePath);
  if (parts.length === 0) return false;
  if (GOVERNANCE_BASENAMES.has(parts[parts.length - 1])) return true;
  for (const run of GOVERNANCE_SEGMENTS) {
    for (let i = 0; i + run.length <= parts.length; i++) {
      let hit = true;
      for (let j = 0; j < run.length; j++) {
        if (parts[i + j] !== run[j]) { hit = false; break; }
      }
      if (hit) return true;
    }
  }
  return false;
}

function threshold(env) {
  const n = Number(env.NOMARK_DELEGATE_MIN_LINES);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : THRESHOLD_DEFAULT;
}

/**
 * Returns { lines, truncated } only when the file is CONCLUSIVELY over `min`
 * lines; null for every other outcome — unreadable, under threshold, or
 * inconclusive because the answer lies past READ_CAP.
 */
function overThresholdLineCount(filePath, min) {
  let fd;
  try { fd = fs.openSync(filePath, 'r'); } catch { return null; }
  try {
    const size = fs.fstatSync(fd).size;
    if (size <= min) return null;
    const want = Math.min(size, READ_CAP);
    const buf = Buffer.allocUnsafe(want);
    let read = 0;
    while (read < want) {
      const n = fs.readSync(fd, buf, read, want - read, read);
      if (n <= 0) break;
      read += n;
    }
    const view = buf.subarray(0, read);
    let lines = 0;
    for (let i = view.indexOf(10); i !== -1; i = view.indexOf(10, i + 1)) lines++;
    const truncated = read < size;
    if (!truncated && read > 0 && view[read - 1] !== 10) lines++;
    if (lines <= min) return null;
    return { lines, truncated };
  } catch {
    return null;
  } finally {
    try { fs.closeSync(fd); } catch { /* already gone */ }
  }
}

function advice(filePath, count, min) {
  const shown = filePath.length > PATH_DISPLAY_CAP
    ? '…' + filePath.slice(-(PATH_DISPLAY_CAP - 1))
    : filePath;
  const size = `${count.lines}${count.truncated ? '+' : ''}`;
  return `[${HOOK_ID}] ${shown} is ${size} lines (threshold ${min}, NOMARK_DELEGATE_MIN_LINES). `
    + 'Optional cheaper route: delegate this read to a subagent on a cheap model with a specific '
    + 'question and keep only its answer in context. Read it directly instead whenever you need '
    + 'exact line numbers, verbatim text, or the whole file — this is advice, not a restriction.';
}

function run(input, env = process.env) {
  const silent = { exitCode: 0 };
  if ((env.NOMARK_DISABLED_HOOKS || '').includes(HOOK_ID)) return silent;

  try {
    let ctx;
    try { ctx = JSON.parse(input); } catch { return silent; }
    if (!ctx || typeof ctx !== 'object') return silent;
    if (ctx.tool_name !== 'Read') return silent;

    const toolInput = ctx.tool_input && typeof ctx.tool_input === 'object' ? ctx.tool_input : {};
    // offset/limit present at all ⇒ already a targeted read. `0` counts as
    // present: a known bypass, pinned as such in the test suite.
    if (toolInput.offset !== undefined && toolInput.offset !== null) return silent;
    if (toolInput.limit !== undefined && toolInput.limit !== null) return silent;

    const filePath = typeof toolInput.file_path === 'string' ? toolInput.file_path : '';
    if (!filePath) return silent;
    if (isGovernance(filePath)) return silent;

    const min = threshold(env);
    const count = overThresholdLineCount(filePath, min);
    if (!count) return silent;

    return {
      exitCode: 0,
      stdout: JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          additionalContext: advice(filePath, count, min),
        },
      }),
    };
  } catch {
    return silent;
  }
}

if (require.main === module) {
  let input = '';
  try { input = fs.readFileSync(0, 'utf8'); } catch { process.exit(0); }
  const verdict = run(input);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
