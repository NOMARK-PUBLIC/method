#!/usr/bin/env node
'use strict';
/**
 * knight-hook.cjs — node port of the python knight shim
 * (skills/knight/knight), driven entirely by knight.yml. One hook, six
 * events; stdin = hook input JSON, stdout = hook output JSON.
 *
 * Ported semantics (kept in lockstep with the python shim):
 *   - ENTRY (SessionStart/UserPromptSubmit): inject text/command output as
 *     additionalContext; SessionStart also injects the breadth notes and
 *     resets the session's iteration counters.
 *   - STEP (PreToolUse deny rules, PostToolUse run-and-inject rules).
 *   - EXIT (Stop/SubagentStop): the convergence gate — checks must pass or
 *     the turn is blocked, up to max_iterations, counter keyed per
 *     event + agent so SubagentStop can never consume the main Stop budget.
 *   - Gate events fail CLOSED (PreToolUse → deny, Stop/SubagentStop →
 *     block); context events fail soft.
 *
 * Failing closed must still be RECOVERABLE, or the guard becomes the outage.
 * Two properties keep it so: the PreToolUse infrastructure-error deny exempts
 * read-only tools (DIAGNOSTIC_TOOLS) so a session can diagnose itself, and the
 * exit gate's error path consumes an iteration budget so it escalates instead
 * of blocking a turn forever. Neither weakens a policy deny from knight.yml.
 * A missing YAML parser is no longer an error at all — see loadSpec().
 *
 * Dispatch contract note: run() NEVER throws. The dispatcher treats a
 * throwing hook as non-blocking (fail-open), which would silently disarm
 * the deny rules and the convergence gate — so every error is converted to
 * the per-event fail verdict inside run() itself.
 *
 * knight.yml regexes are written for python's re; the only python-ism in
 * use is leading inline flags ("(?im)..."), which JS rejects — pyRegex()
 * strips them into RegExp flags and refuses flags JS cannot honour, so a
 * pattern silently matching differently is impossible.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const HOOK_ID = 'knight-hook';
const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'SubagentStop'];
const CHECK_TIMEOUT_MS = 600000;

/** Attempts the exit gate may spend on ITS OWN failure before giving up and
 * escalating. The spec's max_iterations governs failing checks; it is
 * unreadable by definition when the shim itself is the thing that broke. */
const ERROR_MAX_ITERATIONS = 2;

/** Tools that cannot mutate the repo, run a command, or reach the network.
 * On an infrastructure error — the spec could not be loaded at all, as opposed
 * to a policy rule matching — the gate abstains for these, so a session can
 * still read the code that explains its own failure. This concedes nothing:
 * every deny rule in knight.yml's `step` targets Bash, Write or Edit, all of
 * which stay denied. See the catch in runEvent(). */
const DIAGNOSTIC_TOOLS = new Set(['Read', 'Glob', 'Grep', 'ToolSearch']);

function stateDir(env) {
  return path.join(env.TMPDIR || '/tmp', 'knight-state');
}

function rootDir(env) {
  return path.resolve(env.KNIGHT_ROOT || env.CLAUDE_PROJECT_DIR || env.CLAUDE_SKILL_DIR || '.');
}

/** Load knight.yml (ROOT first, then cwd). Returns { spec, specDir }. No spec
 * file → empty spec.
 *
 * js-yaml is preferred but NOT required. A fresh container — cloud session, CI
 * runner, clean clone — has an unpopulated node_modules, and this hook running
 * before any install is the normal case there, not an exotic one. When the
 * parser is absent we read knight.lock.json instead: the same spec, parsed by
 * js-yaml at commit time and committed beside knight.yml, so the fallback is
 * JSON.parse and no second YAML implementation exists to disagree with the
 * first about what the policy says.
 *
 * The digest is the safety property. A lock that does not match the knight.yml
 * bytes on disk is refused rather than obeyed, so editing the policy without
 * regenerating cannot quietly run the old rules. `scripts/knight-lock.cjs
 * check` enforces the same invariant in CI. */
function loadSpec(env) {
  const specPath = [path.join(rootDir(env), 'knight.yml'), path.join(process.cwd(), 'knight.yml')].find((p) =>
    fs.existsSync(p),
  );
  if (!specPath) return { spec: {}, specDir: null };

  const raw = fs.readFileSync(specPath, 'utf8');
  const specDir = path.dirname(specPath);

  let yaml = null;
  try {
    yaml = require('js-yaml');
  } catch {
    /* fall through to the lock */
  }
  if (yaml) return { spec: yaml.load(raw) || {}, specDir };

  const lockPath = path.join(specDir, 'knight.lock.json');
  if (!fs.existsSync(lockPath)) {
    throw new Error(
      `js-yaml unavailable and no knight.lock.json beside ${path.basename(specPath)} — run 'node scripts/knight-lock.cjs write' and commit it`,
    );
  }
  let lock;
  try {
    lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  } catch (e) {
    throw new Error(`js-yaml unavailable and knight.lock.json is not valid JSON: ${e.message}`);
  }
  const actual = crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
  if (lock.sha256 !== actual) {
    throw new Error(
      `js-yaml unavailable and knight.lock.json is stale (knight.yml sha256 ${actual.slice(0, 12)}… != locked ${String(lock.sha256).slice(0, 12)}…) — run 'node scripts/knight-lock.cjs write'`,
    );
  }
  return { spec: lock.spec || {}, specDir };
}

/** Translate a python-re pattern with optional LEADING inline flags into a
 * JS RegExp. Any flag JS can't honour is an error (→ fail-closed on gates),
 * never a silently different match. */
function pyRegex(pattern, anchor) {
  let src = String(pattern);
  let flags = '';
  const m = /^\(\?([a-z]+)\)/.exec(src);
  if (m) {
    for (const f of m[1]) {
      if (f === 'i' || f === 'm' || f === 's') flags += f;
      else throw new Error(`unsupported inline regex flag "(?${m[1]})" in knight.yml pattern: ${pattern}`);
    }
    src = src.slice(m[0].length);
  }
  if (anchor) src = `^(?:${src})$`; // python re.fullmatch
  return new RegExp(src, flags);
}

function sh(cmd, cwd, timeoutMs) {
  const res = spawnSync(cmd, {
    shell: true,
    cwd: cwd || process.cwd(),
    encoding: 'utf8',
    timeout: timeoutMs || CHECK_TIMEOUT_MS,
  });
  if (res.error && res.error.code === 'ETIMEDOUT') {
    return { rc: 1, out: `check timed out after ${(timeoutMs || CHECK_TIMEOUT_MS) / 1000}s: ${cmd}` };
  }
  if (res.error) {
    return { rc: 1, out: String(res.error.message || res.error) };
  }
  return { rc: res.status === null ? 1 : res.status, out: `${res.stdout || ''}${res.stderr || ''}`.trim() };
}

function dig(obj, dotted) {
  let cur = obj;
  for (const k of String(dotted).split('.')) {
    cur = cur && typeof cur === 'object' && !Array.isArray(cur) ? cur[k] : undefined;
  }
  return cur;
}

function iterKey(env, inp, event) {
  const agent = inp.agent_id || 'main';
  return path.join(stateDir(env), `${inp.session_id || 'anon'}.${event}.${agent}.iter`);
}

function jsonVerdict(obj) {
  return { exitCode: 0, stdout: JSON.stringify(obj) };
}

/** additionalContext is how you write into the model's head without a user turn. */
function ctxVerdict(event, text, extra) {
  const out = { hookEventName: event, additionalContext: text, ...(extra || {}) };
  return jsonVerdict({ suppressOutput: true, hookSpecificOutput: out });
}

// ── ENTRY ──────────────────────────────────────────────────────────────────
function onEntry(spec, inp, event, env) {
  // Entry context is session-entry context: re-running it on every prompt
  // re-injected the same block each turn. UserPromptSubmit skips an item
  // unless it opts in with `every_prompt: true`.
  const parts = [];
  for (const item of spec.entry || []) {
    if (event === 'UserPromptSubmit' && item.every_prompt !== true) continue;
    if ('text' in item) {
      parts.push(String(item.text).replace(/\s+$/, ''));
    } else if ('run' in item) {
      const { rc, out } = sh(item.run);
      if (rc !== 0 && item.on_error === 'ignore') continue;
      const label = item.as || item.run;
      parts.push(`<${label}>\n${out}\n</${label}>`);
    }
  }

  if (event === 'SessionStart') {
    const b = spec.breadth || {};
    // Breadth is advisory-by-injection: the harness reads effort from config,
    // but the standing workflow opt-in and budget are prompt-level contracts.
    const notes = [];
    if (b.workflows) {
      notes.push(`Dynamic workflows are authorised for this session (size guideline: ${b.size || 'medium'}). Use the Workflow tool for any substantive multi-part task.`);
    }
    if (b.budget) {
      notes.push(`Turn token target: +${b.budget}. Scale depth to it.`);
    }
    if (notes.length) parts.push(`<knight-breadth>\n${notes.join('\n')}\n</knight-breadth>`);
    const sdir = stateDir(env);
    fs.mkdirSync(sdir, { recursive: true });
    // Clear every event/agent iteration counter for this session.
    const prefix = `${inp.session_id || 'anon'}.`;
    for (const f of fs.readdirSync(sdir)) {
      if (f.startsWith(prefix) && f.endsWith('.iter')) {
        try { fs.unlinkSync(path.join(sdir, f)); } catch { /* already gone */ }
      }
    }
  }

  return ctxVerdict(event, parts.length ? parts.join('\n\n') : '');
}

// ── STEP ───────────────────────────────────────────────────────────────────
function onPretool(spec, inp) {
  const name = inp.tool_name || '';
  for (const rule of spec.step || []) {
    if (rule.event !== 'PreToolUse') continue;
    if (!pyRegex(rule.match || '.*', true).test(name)) continue;
    const field = rule.field;
    const hay = field ? dig(inp, field) : JSON.stringify(inp.tool_input || {});
    if (hay && pyRegex(rule.deny_when).test(String(hay))) {
      return jsonVerdict({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: rule.reason || 'Blocked by knight.yml.',
        },
      });
    }
  }
  return jsonVerdict({});
}

function onPosttool(spec, inp) {
  const name = inp.tool_name || '';
  const fp = dig(inp, 'tool_input.file_path') || '';
  const parts = [];
  for (const rule of spec.step || []) {
    if (rule.event !== 'PostToolUse' || !('run' in rule)) continue;
    if (!pyRegex(rule.match || '.*', true).test(name)) continue;
    const { rc, out } = sh(String(rule.run).replaceAll('{file}', fp));
    if (rc !== 0 && rule.on_error !== 'inject') continue;
    if (out) {
      const label = rule.as || rule.run;
      parts.push(`<${label}>\n${out}\n</${label}>`);
    }
  }
  return ctxVerdict('PostToolUse', parts.join('\n\n'));
}

// ── EXIT — the convergence gate ────────────────────────────────────────────
function onStop(spec, inp, event, env, specDir) {
  const ex = spec.exit || {};
  const checks = ex.checks || [];
  if (!checks.length) return jsonVerdict({});

  // Own iteration counter, keyed per event + agent (see iterKey). The
  // harness's stop_hook_active flag only says "a Stop hook already blocked
  // once"; the counter is what enforces max_iterations.
  fs.mkdirSync(stateDir(env), { recursive: true });
  const kf = iterKey(env, inp, event);
  const n = fs.existsSync(kf) ? parseInt(fs.readFileSync(kf, 'utf8'), 10) || 0 : 0;
  const maxIter = parseInt(ex.max_iterations, 10) || 6;

  if (n >= maxIter) {
    // Give-up ends this turn's budget, not the gate: a counter left at max
    // skipped the checks for the rest of the session and re-sent this
    // escalation on every Stop. Clearing it re-arms the gate next turn.
    try { fs.unlinkSync(kf); } catch { /* already gone */ }
    return jsonVerdict({
      systemMessage: `knight: exit gate gave up after ${n} iterations — checks still failing. Write a BLOCKED entry to progress.md (failing check + last output) and escalate to the owner (CHARTER Art. II).`,
    });
  }

  const failed = [];
  for (const c of checks) {
    const { rc, out } = sh(c.run, specDir, CHECK_TIMEOUT_MS);
    if (rc !== 0) failed.push([c, out]);
  }

  if (!failed.length) {
    try { fs.unlinkSync(kf); } catch { /* already gone */ }
    return jsonVerdict({ systemMessage: `knight: all ${checks.length} exit checks green.` });
  }

  fs.writeFileSync(kf, String(n + 1));
  const body = [
    `knight exit gate — ${failed.length} of ${checks.length} checks failing (attempt ${n + 1}/${maxIter}). You may not finish until these pass.\n`,
  ];
  for (const [c, out] of failed) {
    body.push(`── ${c.id} ──\n$ ${c.run}\n${out.slice(0, 4000)}\n\nRequired: ${c.remedy || 'Make this check pass.'}\n`);
  }
  return jsonVerdict({ decision: 'block', reason: body.join('\n') });
}

function run(input, env = process.env) {
  let inp = {};
  try {
    if (input && String(input).trim()) inp = JSON.parse(input);
  } catch {
    inp = {};
  }
  // The harness always stamps hook_event_name; without it the safe verdict
  // is a no-op — defaulting to Stop would run the exit gate off a
  // mis-shaped payload. The CLI path keeps the python shim's argv default.
  const event = inp.hook_event_name;
  if (!event) return jsonVerdict({});
  return runEvent(event, inp, env);
}

/** Event comes from the payload in dispatch, from argv in CLI. */
function runEvent(event, inp, env) {
  try {
    const { spec, specDir } = loadSpec(env);
    switch (event) {
      case 'SessionStart':
      case 'UserPromptSubmit':
        return onEntry(spec, inp, event, env);
      case 'PreToolUse':
        return onPretool(spec, inp);
      case 'PostToolUse':
        return onPosttool(spec, inp);
      case 'Stop':
      case 'SubagentStop':
        return onStop(spec, inp, event, env, specDir);
      default:
        return jsonVerdict({});
    }
  } catch (e) {
    // Gate events fail CLOSED: a broken spec or crashing shim must not
    // silently disarm the deny rules or the convergence gate (CHARTER
    // Art. II — a guard that fails open is no guard). Context-injection
    // events fail soft; blocking SessionStart would wedge every session.
    const msg = e && e.message ? e.message : String(e);
    if (event === 'PreToolUse') {
      // Read-only tools are exempt from the INFRASTRUCTURE deny (not from
      // policy denies — those return above, from onPretool). Denying them here
      // protected nothing and cost everything: a session could not read the
      // file that would explain why the hook was broken.
      if (DIAGNOSTIC_TOOLS.has(inp.tool_name)) {
        return jsonVerdict({
          systemMessage: `knight hook error (${inp.tool_name} allowed to diagnose): ${msg}. Bash/Write/Edit stay denied until this is fixed.`,
        });
      }
      return jsonVerdict({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `knight hook error — failing closed: ${msg}`,
        },
      });
    }
    if (event === 'Stop' || event === 'SubagentStop') {
      // Bounded. This path used to return `block` without touching the
      // iteration counter, so a hook that could not load blocked the turn
      // forever — the session could neither act nor report why. It still fails
      // closed; it just gives up and escalates rather than looping (CHARTER
      // Art. II, escalate-before-looping). If the counter cannot be persisted
      // we escalate immediately, since an un-incrementable counter is exactly
      // the unbounded loop this fix exists to remove.
      let attempt = null;
      try {
        fs.mkdirSync(stateDir(env), { recursive: true });
        const kf = iterKey(env, inp, event);
        const n = fs.existsSync(kf) ? parseInt(fs.readFileSync(kf, 'utf8'), 10) || 0 : 0;
        fs.writeFileSync(kf, String(n + 1));
        attempt = n + 1;
      } catch {
        attempt = null;
      }
      if (attempt === null || attempt >= ERROR_MAX_ITERATIONS) {
        return jsonVerdict({
          systemMessage: `knight exit gate errored (${event}) and gave up after ${attempt || 0} attempt(s): ${msg}. Turn is NOT gated — report this to the owner and write a BLOCKED entry to progress.md.`,
        });
      }
      return jsonVerdict({
        decision: 'block',
        reason: `knight exit gate errored (${event}), attempt ${attempt}/${ERROR_MAX_ITERATIONS}: ${msg}. The gate fails closed — fix knight.yml / the shim (or regenerate knight.lock.json) before ending the turn. If genuinely stuck, write a BLOCKED entry to progress.md and escalate.`,
      });
    }
    return jsonVerdict({ systemMessage: `knight hook error (${event}): ${msg}` });
  }
}

if (require.main === module) {
  const event = process.argv[2] || 'Stop';
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    raw = '';
  }
  let inp = {};
  try {
    if (raw.trim()) inp = JSON.parse(raw);
  } catch {
    inp = {};
  }
  const verdict = runEvent(event, inp, process.env);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
} else {
  module.exports = { run, runEvent, pyRegex, HOOK_ID, HOOK_EVENTS };
}
