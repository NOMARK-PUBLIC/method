#!/usr/bin/env node
'use strict';
/**
 * Stop hook: Measured Gate — one advisory gate over all three calibration domains.
 *
 * Runs the shared calibration kernel (scripts/calibration/lib/) at the end of a turn:
 *
 *   prose  — the last assistant message, against the nomark-voice slop signals.
 *            Until now that skill was prompt-only: nothing mechanical enforced it.
 *   secure — the SAME text, against the MCP injection rules. A Stop hook is where
 *            injected content shows up echoed back in the model's own words, which is
 *            past the PreToolUse/PostToolUse boundary secure-dispatch.cjs watches.
 *   drift  — current repository state, via the conjunctive ladder that sits beside
 *            the additive scripts/drift-scorer.cjs.
 *
 * ADVISORY BY DEFAULT — and that default is a measurement decision, not timidity.
 * docs/calibration/REPORT.md reports the firing rates these SPECs produce over this
 * repository's own corpora (prose 0.71% of 3798 documents at medium, secure 0.76% of
 * 4977, drift 0% of 331 reconstructed states). Those are corpus rates. The rate this
 * gate fires at on live assistant turns has never been observed, because nothing has
 * ever run these SPECs on live turns. Blocking on an unlived firing rate is how a gate
 * earns its way into NOMARK_DISABLED_HOOKS in a week. So the default emits a
 * systemMessage and writes a log line; `NOMARK_GATE_MODE=block` is the opt-in, to be
 * taken once .nomark/metrics/gate/ holds enough days to say what the live rate is.
 *
 * Environment:
 *   NOMARK_GATE_MODE=advisory|block|off   default advisory. Only `block` may return a
 *                                         block decision; anything unrecognised falls
 *                                         back to advisory (never to block).
 *   NOMARK_GATE_SENSITIVITY=low|medium|high   default medium.
 *   NOMARK_GATE_EVIDENCE=on|off           default on. At most 3 quoted items, taken
 *                                         round-robin so one loud domain cannot crowd
 *                                         the others out.
 *   NOMARK_DISABLED_HOOKS                 contains `measured-gate` -> no-op.
 *
 * Bounded (the nopus rule): `stop_hook_active === true` returns {} before anything
 * else runs, exactly as observe-session-end.cjs:244 does — so the Stop that follows a
 * block is never gated again, and a stop can produce at most one block.
 *
 * Fails OPEN and silent: every path is wrapped, and any throw returns {}. A broken
 * gate must never wedge a session.
 *
 * Logs one JSONL line per evaluation to .nomark/metrics/gate/YYYY-MM-DD.jsonl with the
 * scalar metrics, the fired signal names, sensitivity, mode and decision — and NEVER
 * the message text. That log is the mechanism that makes the live firing rate
 * measurable, which is the precondition for ever flipping the default to block.
 * .nomark/metrics/ is git-ignored telemetry: the directory is created at runtime and
 * nothing under it is committed.
 *
 * Hook ID: measured-gate
 */

const fs = require('node:fs');
const path = require('node:path');

const HOOK_ID = 'measured-gate';
const HOOK_EVENTS = ['Stop'];

const MODES = ['advisory', 'block', 'off'];
const DEFAULT_MODE = 'advisory';
const SENSITIVITIES = ['low', 'medium', 'high'];
const DEFAULT_SENSITIVITY = 'medium';
const MAX_EVIDENCE = 3;
// lazy: read only the transcript tail instead of streaming the whole file,
// ceiling: a single assistant turn larger than this is measured partially or skipped,
// upgrade trigger: a turn that large ever appears in a .nomark/metrics/gate/ line with
// prose.wordCount clipped against the bound.
const MAX_TRANSCRIPT_TAIL_BYTES = 512 * 1024;

const KERNEL_DIR = path.join(__dirname, '..', '..', 'scripts', 'calibration', 'lib');

/**
 * @returns {{ policy: object, prose: object, secure: object, drift: object }}
 */
function loadKernel() {
  return {
    policy: require(path.join(KERNEL_DIR, 'policy.cjs')),
    prose: require(path.join(KERNEL_DIR, 'prose.cjs')),
    secure: require(path.join(KERNEL_DIR, 'secure-metrics.cjs')),
    drift: require(path.join(KERNEL_DIR, 'drift-metrics.cjs')),
  };
}

/**
 * @param {string} value
 * @param {string[]} allowed
 * @param {string} fallback
 * @returns {string}
 */
function oneOf(value, allowed, fallback) {
  const normalised = String(value === undefined || value === null ? '' : value).trim().toLowerCase();
  return allowed.includes(normalised) ? normalised : fallback;
}

/**
 * @param {string} input
 * @returns {Record<string, unknown>}
 */
function parseInput(input) {
  if (!input || !String(input).trim()) return {};
  try {
    const parsed = JSON.parse(input);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Last `maxBytes` of a file, with any partial leading line dropped.
 * @param {string} filePath
 * @param {number} maxBytes
 * @returns {string}
 */
function readTail(filePath, maxBytes) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - maxBytes);
    const length = size - start;
    if (length <= 0) return '';
    const buffer = Buffer.alloc(length);
    fs.readSync(fd, buffer, 0, length, start);
    const text = buffer.toString('utf8');
    if (start === 0) return text;
    const firstBreak = text.indexOf('\n');
    return firstBreak === -1 ? '' : text.slice(firstBreak + 1);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Same resolution order as transcript-thinking-capture.cjs: the hook context first,
 * then ~/.claude/projects/<slug>/<session_id>.jsonl.
 * @returns {string|null}
 */
function resolveTranscriptPath(ctx, env, projectDir) {
  if (ctx && typeof ctx.transcript_path === 'string' && ctx.transcript_path
    && fs.existsSync(ctx.transcript_path)) {
    return ctx.transcript_path;
  }
  const sessionId = (ctx && ctx.session_id) || env.CLAUDE_SESSION_ID;
  if (!sessionId) return null;
  const cwd = (ctx && ctx.cwd) || projectDir;
  const slug = String(cwd).replace(/^\//, '').replace(/\//g, '-');
  const candidate = path.join(env.HOME || '', '.claude', 'projects', `-${slug}`, `${sessionId}.jsonl`);
  return fs.existsSync(candidate) ? candidate : null;
}

/**
 * Text blocks of the most recent main-thread assistant turn. Sidechain (subagent)
 * turns are skipped: they are not this session's output.
 * @param {string} transcriptPath
 * @returns {string}
 */
function lastAssistantText(transcriptPath) {
  const lines = readTail(transcriptPath, MAX_TRANSCRIPT_TAIL_BYTES).split('\n');
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (line === '') continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (!record || record.type !== 'assistant' || record.isSidechain === true) continue;
    const content = record.message && record.message.content;
    if (!Array.isArray(content)) continue;
    const text = content
      .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('\n\n')
      .trim();
    if (text !== '') return text;
  }
  return '';
}

/**
 * @returns {{ domain: string, fired: boolean, metrics: Record<string, number>,
 *   signals: string[], evidenceKeys: string[], evidence: Array<{key:string,quote:string,detail:string}> }}
 */
function evaluateDomain(domain, adapter, input, policy, sensitivity, wantEvidence) {
  const metrics = adapter.measure(input);
  const verdict = policy.evaluate(metrics, adapter.SPEC, sensitivity);
  const evidence = wantEvidence && verdict.fired
    ? adapter.evidenceFor(input, metrics).filter((item) => verdict.evidenceKeys.includes(item.key))
    : [];
  return {
    domain,
    fired: verdict.fired,
    metrics,
    signals: verdict.signals,
    evidenceKeys: verdict.evidenceKeys,
    evidence,
  };
}

/**
 * At most `limit` quoted items, taken round-robin across the domains that fired so a
 * single loud domain cannot fill the budget on its own.
 * @returns {Array<{ domain: string, key: string, quote: string, detail: string }>}
 */
function selectEvidence(results, limit) {
  const queues = results.map((result) => result.evidence.map((item) => ({ domain: result.domain, ...item })));
  const out = [];
  let drained = false;
  while (out.length < limit && !drained) {
    drained = true;
    for (const queue of queues) {
      if (out.length >= limit) break;
      const item = queue.shift();
      if (item === undefined) continue;
      drained = false;
      out.push(item);
    }
  }
  return out;
}

/**
 * Best-effort telemetry append. A read-only or full filesystem must not cost the
 * session its advisory message, so a write failure is swallowed here rather than
 * escalated to the outer fail-open catch.
 * @returns {boolean} whether the line was written
 */
function appendLog(projectDir, record) {
  try {
    const dir = path.join(projectDir, '.nomark', 'metrics', 'gate');
    fs.mkdirSync(dir, { recursive: true });
    const day = String(record.ts).split('T')[0];
    fs.appendFileSync(path.join(dir, `${day}.jsonl`), `${JSON.stringify(record)}\n`);
    return true;
  } catch {
    return false;
  }
}

/**
 * @returns {string}
 */
function buildMessage(mode, sensitivity, results, evidence, logged) {
  const fired = results.filter((result) => result.fired);
  const names = [];
  for (const result of fired) {
    for (const signal of result.signals) names.push(`${result.domain}/${signal}`);
  }
  const verb = mode === 'block' ? 'BLOCKED' : 'advisory';
  const lines = [
    `[measured-gate] ${verb} — ${names.length} signal${names.length === 1 ? '' : 's'} fired at sensitivity=${sensitivity}`,
  ];
  for (const name of names) lines.push(`  · ${name}`);
  if (evidence.length > 0) {
    lines.push('evidence:');
    for (const item of evidence) {
      const quote = String(item.quote).replace(/\s+/g, ' ').trim();
      lines.push(`  · [${item.domain}/${item.key}] ${item.detail}${quote ? ` — "${quote}"` : ''}`);
    }
  }
  lines.push(mode === 'block'
    ? 'Set NOMARK_GATE_MODE=advisory to downgrade this gate to a warning.'
    : 'Advisory only — nothing is blocked. Firing rates: docs/calibration/REPORT.md.');
  if (logged) lines.push('Logged to .nomark/metrics/gate/ (scalars only, never the message text).');
  return lines.join('\n');
}

/**
 * @param {string} input hook payload (JSON on stdin)
 * @param {Record<string, string|undefined>} env
 * @param {{ loadKernel?: () => object, now?: () => Date }} [overrides] test seams
 * @returns {{ exitCode?: number, stdout?: string, stderr?: string }}
 */
function run(input, env = process.env, overrides = {}) {
  try {
    if (String(env.NOMARK_DISABLED_HOOKS || '').includes(HOOK_ID)) return { exitCode: 0 };

    const mode = oneOf(env.NOMARK_GATE_MODE, MODES, DEFAULT_MODE);
    if (mode === 'off') return { exitCode: 0 };

    const ctx = parseInput(input);
    // Re-block guard (observe-session-end.cjs:244): the Stop raised by our own block
    // carries stop_hook_active, and gating it again is how a session gets wedged.
    if (ctx.stop_hook_active === true) return {};

    const sensitivity = oneOf(env.NOMARK_GATE_SENSITIVITY, SENSITIVITIES, DEFAULT_SENSITIVITY);
    const wantEvidence = oneOf(env.NOMARK_GATE_EVIDENCE, ['on', 'off'], 'on') === 'on';
    const projectDir = env.CLAUDE_PROJECT_DIR || process.cwd();
    const now = (overrides.now || (() => new Date()))();

    const kernel = (overrides.loadKernel || loadKernel)();
    const { policy } = kernel;

    const results = [];
    const skipped = {};

    const transcriptPath = resolveTranscriptPath(ctx, env, projectDir);
    const text = transcriptPath ? lastAssistantText(transcriptPath) : '';
    if (text === '') {
      skipped.prose = 'no-assistant-text';
      skipped.secure = 'no-assistant-text';
    } else {
      results.push(evaluateDomain('prose', kernel.prose, text, policy, sensitivity, wantEvidence));
      // source '' is not in the pattern library's allowlist, so the allowlist clause
      // never suppresses a turn's own echoed text.
      results.push(evaluateDomain('secure', kernel.secure, { text, source: '' }, policy, sensitivity, wantEvidence));
    }

    const driftInput = kernel.drift.collectDriftInput(kernel.drift.createFsSnapshot(projectDir));
    results.push(evaluateDomain('drift', kernel.drift, driftInput, policy, sensitivity, wantEvidence));

    const fired = results.some((result) => result.fired);
    const evidence = fired ? selectEvidence(results, MAX_EVIDENCE) : [];
    const decision = !fired ? 'none' : (mode === 'block' ? 'block' : 'advisory');

    const domains = {};
    for (const result of results) {
      domains[result.domain] = {
        measured: true,
        metrics: result.metrics,
        signals: result.signals,
        evidenceKeys: result.evidenceKeys,
      };
    }
    for (const [domain, reason] of Object.entries(skipped)) {
      domains[domain] = { measured: false, reason };
    }

    // Scalars, signal names and evidence KEYS only. No quote, no message text.
    const logged = appendLog(projectDir, {
      ts: now.toISOString(),
      hook: HOOK_ID,
      session_id: ctx.session_id || env.CLAUDE_SESSION_ID || 'unknown',
      mode,
      sensitivity,
      fired,
      decision,
      signals: results.flatMap((result) => result.signals.map((name) => `${result.domain}/${name}`)),
      evidence_enabled: wantEvidence,
      evidence_count: evidence.length,
      domains,
    });

    if (!fired) return { exitCode: 0 };

    const message = buildMessage(mode, sensitivity, results, evidence, logged);
    if (decision === 'block') {
      return { exitCode: 0, stdout: `${JSON.stringify({ decision: 'block', reason: message })}\n` };
    }
    return { exitCode: 0, stdout: `${JSON.stringify({ continue: true, systemMessage: message })}\n` };
  } catch {
    // DELIBERATE EXCEPTION to item 4 of docs/reference/fail-closed-evaluation.md
    // ("any error or timeout denies the whole call"). Two reasons, both specific
    // to this hook and neither transferable to a gate that runs before an action:
    //
    //   1. It is a Stop hook. Its only way to "deny" is to block a turn that has
    //      already been produced, and a blocked Stop re-enters this hook — the
    //      stop_hook_active guard above exists because that loop is how a session
    //      gets wedged with no user-facing remedy. A PreToolUse gate that fails
    //      closed costs one refused tool call; this one would cost the session.
    //   2. The gate is advisory by default and has never been measured live (see
    //      the header). Failing closed would deny on an error path what the gate
    //      is not yet entitled to deny on its success path.
    //
    // Item 1 (byte cap) IS satisfied, so this is an exception to one item, not an
    // unbounded evaluator: the prose and secure domains read only the last
    // MAX_TRANSCRIPT_TAIL_BYTES of the transcript via readTail, never the whole
    // file, and the drift domain reads a fixed set of repo governance files
    // through the calibration kernel's snapshot rather than any turn text.
    //
    // What is NOT covered here is a hang: there is no wall-clock timeout around
    // adapter.measure() (items 2 and 5), so a pathologically slow SPEC stalls the
    // Stop rather than falling into this catch. Fixing that needs the domain
    // adapters restructured, and is its own story — not a licence to widen this
    // catch further.
    return {}; // fail open, and silently: a broken gate must never wedge a session
  }
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = {
  run,
  HOOK_ID,
  HOOK_EVENTS,
  // Exported for tests.
  lastAssistantText,
  selectEvidence,
  MAX_EVIDENCE,
};
