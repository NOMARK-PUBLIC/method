#!/usr/bin/env node
'use strict';

/**
 * hook-dispatch.cjs — run all dispatch-compatible hooks for one event in a
 * single node process (STORY-007).
 *
 * Today each hook is its own `node` spawn, so a PreToolUse event pays the
 * ~35ms interpreter cold-start N times (benchmark: ~341ms across 9 spawns, of
 * which ~320ms is just N×startup). This dispatcher collapses the registered
 * hooks into one process: one cold-start, then each hook's run(input, env) is
 * called in-process. The (N-1) interpreter starts disappear.
 *
 * Contract for a dispatch-compatible hook (see dispatch-registry.json):
 *   - exports run(input, env) → { exitCode:number, stdout?:string, stderr?:string }
 *   - exports HOOK_EVENTS (array) and HOOK_ID (string)
 *   - guards its CLI path behind `require.main === module` so `require()`ing it
 *     has NO side effects (no stdin read, no process.exit)
 * Only hooks listed in dispatch-registry.json are required + run here; every
 * other hook stays individually wired in settings.json, untouched.
 *
 * Any explicit block wins. A mandatory PreToolUse control that cannot issue
 * a valid verdict also blocks, except for the two local diagnostic reads.
 * Advisory hook errors remain visible and do not block.
 *
 * Usage (the script lives at .claude/hooks/hook-dispatch.cjs):
 *   node .claude/hooks/hook-dispatch.cjs <event>    # payload on stdin
 *   node .claude/hooks/hook-dispatch.cjs <event> --registry <path> --hooks-dir <dir>
 */

const fs = require('node:fs');
const path = require('node:path');
// The installed CLI enforces this floor even if a registry is partially lost.
const REQUIRED_PRE = Object.freeze([
  'governance-capture.cjs',
  'allocation-guard.cjs',
  'peer-governance-proxy.cjs',
  'test-integrity.cjs',
  'shared-state-lock.cjs',
  'pre-edit-scope-integrity.cjs',
  'commit-attribution-guard.cjs',
  'method-evolution-guard.cjs',
  'pre-edit-config-protection.cjs',
  'high-agency-gate.cjs',
  'trust-dispatch-gate.cjs',
  'secure-dispatch.cjs',
]);

function isDiagnosticRead(input, env) {
  try {
    const ctx = JSON.parse(input);
    if (ctx.tool_name !== 'Read' || typeof ctx.tool_input?.file_path !== 'string' ||
        !path.isAbsolute(ctx.tool_input.file_path)) return false;
    const root = fs.realpathSync(env.CLAUDE_PROJECT_DIR || process.cwd());
    const file = path.resolve(root, ctx.tool_input.file_path);
    const relative = path.relative(root, file);
    if (!['.nomark/metrics/trust/score.json', '.claude/hooks/dispatch-registry.json'].includes(relative.split(path.sep).join('/'))) return false;
    return fs.realpathSync(file) === file && fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

// Resolve the registry and guard implementations beside the invoked dispatcher.
// A project's directory is used for project data and never selects hook code.
function resolveHooksDir() {
  return __dirname;
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--registry') out.registry = argv[++i];
    else if (a === '--hooks-dir') out.hooksDir = argv[++i];
    else out._.push(a);
  }
  return out;
}

// A registry that cannot be read means NO hooks run for the event. That is the
// whole governance plane going quiet, so it is never silent: the failure is
// returned alongside the empty registry and main() writes it to stderr.
function loadRegistry(registryPath) {
  let raw;
  try {
    raw = fs.readFileSync(registryPath, 'utf8');
  } catch (err) {
    return {
      registry: {},
      error: `[hook-dispatch] REGISTRY UNREADABLE at ${registryPath}: ${err.message}. ` +
        `NO hooks ran for this event — every guardrail, including the protected set, is ` +
        `inactive until this is fixed.`,
    };
  }
  try {
    const registry = JSON.parse(raw);
    if (!registry || typeof registry !== 'object' || Array.isArray(registry)) throw new Error('expected a registry object');
    return { registry, error: null };
  } catch (err) {
    return {
      registry: {},
      error: `[hook-dispatch] REGISTRY MALFORMED at ${registryPath}: ${err.message}. ` +
        `NO hooks ran for this event — every guardrail, including the protected set, is ` +
        `inactive until this is fixed.`,
    };
  }
}

/** Resolve the hook module list for an event from the registry. */
function hooksForEvent(registry, event) {
  const list = registry?.[event];
  return Array.isArray(list) ? list : [];
}

// --------------------------------------------------------- F-071 protection --
// Governance-tier hooks may not be silenced by NOMARK_DISABLED_HOOKS unless an
// active owner-signed grant (scripts/high-agency-grant.cjs) covers scope
// `hook-disable:<id>`. Enforcement lives here at the dispatcher choke point so
// no per-hook change is needed.
//
// F-096 extends the same seal to NOMARK_HOOK_PROFILE=minimal: a protected hook
// that self-silences under the minimal profile runs anyway (the profile var is
// stripped from its env) unless a grant covers scope `hook-profile:<id>`.
// Either path appends to the same hook-overrides audit ledger. Profiles other
// than `minimal` never silence hooks, so only that value is sealed.

/** Registry names hooks by filename; the id is the basename minus `.cjs`. */
function hookIdFromName(name) {
  return path.basename(String(name)).replace(/\.cjs$/, '');
}

/** The set of protected hook ids declared in the registry's `protected` array. */
function protectedIds(registry) {
  const list = registry && Array.isArray(registry.protected) ? registry.protected : [];
  return new Set(list.map(hookIdFromName));
}

/** Protected hooks that actually self-silence under NOMARK_HOOK_PROFILE=minimal
 * (registry `profile_minimal` array). Only these earn a grant check and an
 * audit line — the rest ignore the profile, so a seal record for them would be
 * asserting a silencing attempt that could not have happened. A consistency
 * test pins this list to the hooks' source. */
function profileMinimalIds(registry) {
  const list = registry && Array.isArray(registry.profile_minimal) ? registry.profile_minimal : [];
  return new Set(list.map(hookIdFromName));
}

/** True when NOMARK_DISABLED_HOOKS names this hook — mirrors each hook's own
 * `.includes(id)` self-silence check. */
function isEnvDisabled(env, hookId) {
  return String((env && env.NOMARK_DISABLED_HOOKS) || '').includes(hookId);
}

/** Remove every token that names this hook from a NOMARK_DISABLED_HOOKS value
 * so the hook, run with the sanitized env, no longer self-silences. Hooks
 * match by substring over the whole value, so any token CONTAINING the id
 * (e.g. `test-integrityX`, `foo-test-integrity`) would still silence it —
 * dropping those tokens is the only rewrite that guarantees the joined
 * remainder no longer contains the id (ids never contain commas). */
function stripDisabledToken(value, hookId) {
  return String(value || '')
    .split(',')
    .map((s) => s.trim())
    .filter((t) => t.length > 0 && !t.includes(hookId))
    .join(',');
}

function auditDirFor(env, projectDir) {
  if (env && env.NOMARK_AUDIT_DIR) return env.NOMARK_AUDIT_DIR;
  return path.join(projectDir, '.nomark', 'audit');
}

/** Best-effort append to the hook-overrides audit ledger. A write failure never
 * blocks the dispatcher. */
function appendOverrideAudit(auditDir, entry) {
  try {
    fs.mkdirSync(auditDir, { recursive: true });
    fs.appendFileSync(path.join(auditDir, 'hook-overrides.jsonl'), JSON.stringify(entry) + '\n');
  } catch {
    /* best-effort — never block the dispatcher */
  }
}

function sessionIdFrom(input, env) {
  try {
    const ctx = JSON.parse(input);
    if (ctx && ctx.session_id) return String(ctx.session_id);
  } catch {
    /* payload not JSON — fall through */
  }
  if (env && env.CLAUDE_SESSION_ID) return String(env.CLAUDE_SESSION_ID);
  return 'unknown';
}

/**
 * Run the registered hooks for `event` against `input`. Pure orchestration —
 * returns a Promise of the aggregate verdict + the per-hook results. Does not
 * exit. Async so a hook's run() may return a Promise (awaited per hook, still
 * strictly sequential); sync hooks are unaffected — awaiting a plain verdict
 * is a no-op.
 */
async function dispatch({ event, input, env, registry, hooksDir, projectDir, grantActive, auditDir, now, requiredPre = [] }) {
  const names = hooksForEvent(registry, event);
  const theEnv = env || process.env;
  const protectedSet = protectedIds(registry);
  const profileMinimalSet = profileMinimalIds(registry);
  // Audit-ledger root. Unlike hook RESOLUTION (which must never depend on cwd,
  // see resolveHooksDir), the project root for the audit trail legitimately
  // follows the invocation: the harness sets CLAUDE_PROJECT_DIR, and cwd is the
  // documented fallback for a bare CLI run.
  const pDir = projectDir || theEnv.CLAUDE_PROJECT_DIR || process.cwd();
  const aDir = auditDir || auditDirFor(theEnv, pDir);
  const atTs = new Date(now || Date.now());
  // Grant lookup is injectable for testing; the default re-validates at the
  // point of use (buzz SEC-006) rather than only re-reading the ledger.
  // Disabling a protected governance hook is a side effect like any other, so
  // it is checked against authority as it stands NOW: expiry and scope from
  // active(), plus revocation and a trust drop since issuance. A revalidate()
  // that cannot complete returns ok:false, and this returns null for it —
  // never an approval.
  const checkGrant =
    grantActive ||
    ((scope) => {
      const grantMgr = require('../../scripts/high-agency-grant.cjs');
      const verdict = grantMgr.revalidate(scope, atTs, { projectDir: pDir, env: theEnv, requirePinnedKey: true, exactScope: true });
      return verdict && verdict.ok ? verdict.grant : null;
    });

  const results = [];
  let blocked = false;
  let anyError = false;
  let stderr = '';
  const stdouts = [];

  const pre = event === 'PreToolUse';
  const diagnostic = pre && isDiagnosticRead(input, theEnv);
  if (pre && requiredPre.length) {
    let ctx;
    try { ctx = JSON.parse(input); } catch { /* invalid payload */ }
    if (typeof ctx?.tool_name !== 'string' || !ctx.tool_name.trim() ||
        (ctx.hook_event_name !== undefined && ctx.hook_event_name !== event)) {
      return { exitCode: 2, blocked: true, anyError: true, stderr: '[hook-dispatch] Invalid PreToolUse payload.\n', stdout: '', results };
    }
    // The invoked event is authoritative, including for hooks shared across events.
    if (!ctx.hook_event_name) input = JSON.stringify({ ...ctx, hook_event_name: event });
    const missing = requiredPre.filter(name => !names.includes(name) || !protectedSet.has(hookIdFromName(name)));
    if (missing.length) {
      blocked = !diagnostic;
      anyError = true;
      stderr += `[hook-dispatch] Mandatory controls missing from registry: ${missing.join(', ')}. Restore the installed harness through an operator session.\n`;
    }
    for (const name of requiredPre) protectedSet.add(hookIdFromName(name));
  }

  for (const name of names) {
    const hookId = hookIdFromName(name);
    let runEnv = theEnv;

    if (protectedSet.has(hookId) && isEnvDisabled(theEnv, hookId)) {
      const value = String(theEnv.NOMARK_DISABLED_HOOKS || '');
      let grant = null;
      let grantErr = null;
      try {
        grant = checkGrant(`hook-disable:${hookId}`);
      } catch (err) {
        // Fail toward enforcement: a grant-check error is treated as no grant.
        grantErr = (err && err.message) ? err.message : String(err);
        grant = null;
      }
      if (grant) {
        appendOverrideAudit(aDir, {
          ts: atTs.toISOString(),
          session_id: sessionIdFrom(input, theEnv),
          hook: hookId,
          mechanism: 'env-disable-granted',
          value,
          grant_id: grant.id || null,
        });
        results.push({ hook: name, exitCode: 0, skipped: true, protected: true, mechanism: 'env-disable-granted' });
        continue; // owner-authorized disable — skip the hook
      }
      const entry = {
        ts: atTs.toISOString(),
        session_id: sessionIdFrom(input, theEnv),
        hook: hookId,
        mechanism: 'env-disable-ignored',
        value,
      };
      if (grantErr) entry.error = grantErr;
      appendOverrideAudit(aDir, entry);
      // Run the hook anyway — strip its id so it does not self-silence.
      runEnv = { ...theEnv, NOMARK_DISABLED_HOOKS: stripDisabledToken(value, hookId) };
    }

    if (protectedSet.has(hookId) && runEnv.NOMARK_HOOK_PROFILE === 'minimal') {
      if (!profileMinimalSet.has(hookId)) {
        // This hook ignores the minimal profile — nothing to seal, nothing to
        // audit. Strip anyway (defense in depth: a hook that grows a minimal
        // check before the registry list catches up still cannot be silenced;
        // fail-toward-enforcement, same posture as a grant-check error).
        runEnv = { ...runEnv };
        delete runEnv.NOMARK_HOOK_PROFILE;
      } else {
        let grant = null;
        let grantErr = null;
        try {
          grant = checkGrant(`hook-profile:${hookId}`);
        } catch (err) {
          grantErr = (err && err.message) ? err.message : String(err);
          grant = null;
        }
        const entry = {
          ts: atTs.toISOString(),
          session_id: sessionIdFrom(input, theEnv),
          hook: hookId,
          value: 'minimal',
        };
        if (grant) {
          entry.mechanism = 'profile-minimal-granted';
          entry.grant_id = grant.id || null;
          appendOverrideAudit(aDir, entry);
          // Owner-authorized: leave the profile in place, the hook self-silences.
        } else {
          entry.mechanism = 'profile-minimal-ignored';
          if (grantErr) entry.error = grantErr;
          appendOverrideAudit(aDir, entry);
          runEnv = { ...runEnv };
          delete runEnv.NOMARK_HOOK_PROFILE;
        }
      }
    }

    const mandatory = pre && protectedSet.has(hookId);
    if (mandatory) {
      // Only the dispatcher accepts a signed exception. Individual modules have
      // historical environment aliases that must not independently silence them.
      runEnv = { ...runEnv };
      delete runEnv.NOMARK_DISABLED_HOOKS;
      delete runEnv.NOMARK_ALLOW_CONFIG_EDIT;
      delete runEnv.NOMARK_SHARED_LOCK_BYPASS;
    }
    let verdict;
    try {
      const mod = require(path.isAbsolute(name) ? name : path.join(hooksDir, name));
      if (typeof mod.run !== 'function') throw new Error('missing run() export');
      if (mandatory && !Array.isArray(mod.HOOK_EVENTS)) throw new Error('missing HOOK_EVENTS');
      if (Array.isArray(mod.HOOK_EVENTS) && !mod.HOOK_EVENTS.includes(event)) {
        if (mandatory) throw new Error('incompatible HOOK_EVENTS');
        results.push({ hook: name, exitCode: 0, skipped: true });
        continue;
      }
      verdict = await mod.run(input, runEnv);
      if (!verdict || ![0, 2].includes(verdict.exitCode) ||
          (verdict.stdout != null && typeof verdict.stdout !== 'string') ||
          (verdict.stderr != null && typeof verdict.stderr !== 'string')) throw new Error('invalid hook verdict');
    } catch (err) {
      anyError = true;
      verdict = { exitCode: mandatory && !diagnostic ? 2 : 1, stderr: `[hook-dispatch] ${name} threw: ${err && err.message}\n` };
    }
    if (verdict.stderr) stderr += verdict.stderr;
    if (verdict.stdout) stdouts.push(verdict.stdout);
    if (verdict.exitCode === 2) blocked = true;
    results.push({ hook: name, exitCode: verdict.exitCode || 0 });
  }

  const exitCode = blocked ? 2 : 0;
  return { exitCode, blocked, anyError, stderr, stdout: mergeStdout(stdouts), results };
}

// Restrictiveness order for PreToolUse permissionDecision. A merge keeps the
// HIGHEST rank seen, never the last one written: docs/reference/
// fail-closed-evaluation.md item 6 — an explicit grant or override may never
// lower a destructive default. Values outside this table are not decisions.
// A Map, not an object literal: the decision is hook-supplied, and a plain
// object lookup resolves 'constructor'/'toString'/'valueOf'/'hasOwnProperty'/
// '__proto__' up the prototype chain to a truthy non-number, which would have
// been dropped WITHOUT the unrecognised-decision note this file promises.
const DECISION_RANK = new Map([['allow', 1], ['ask', 2], ['deny', 3]]);

/**
 * Merge N hooks' `hookSpecificOutput` objects into one.
 *
 * Intent
 *   Two hooks in the same event each carry a piece of what the model must see.
 *   `hookSpecificOutput` is ONE key, so a shallow last-wins merge silently
 *   deletes the earlier hook's payload. This combines them instead:
 *   additionalContext concatenates in hook order (same treatment systemMessage
 *   already gets), and the permission decision resolves by restrictiveness.
 *
 * Failure Mode
 *   Fails toward enforcement and toward disclosure. The most restrictive
 *   decision survives any merge; only the reasons belonging to that winning
 *   decision are carried, so an `allow` reason can never end up explaining a
 *   `deny`. Anything dropped or overruled (a conflicting hookEventName, an
 *   unrecognised permissionDecision) is announced in `notes`, which the caller
 *   folds into systemMessage — nothing goes quiet.
 *
 * Invariants
 *   - deny beats ask beats allow beats absent, regardless of hook order.
 *   - Every hook's additionalContext appears in the output, in hook order.
 *   - hookEventName: FIRST writer wins. The dispatcher runs the hooks of ONE
 *     event, so a second, different name is a registration bug in that hook,
 *     not a second event to honour; adopting it would mislabel the whole
 *     merged verdict. The loser is reported, never silently taken.
 *   - Keys this function does not know stay shallow last-wins, as before.
 *
 * Validation
 *   node scripts/__tests__/hook-dispatch.test.cjs — the `mergeStdout:
 *   hookSpecificOutput …` cases, `anti-weakening` cases pinned one per
 *   overruled decision.
 */
function mergeHookSpecificOutput(parts, notes) {
  const merged = {};
  const contexts = [];
  let bestRank = 0;
  let reasons = [];
  for (const obj of parts) {
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'additionalContext' || k === 'permissionDecision' || k === 'permissionDecisionReason') continue;
      if (k === 'hookEventName') {
        if (merged.hookEventName === undefined) merged.hookEventName = v;
        else if (v !== merged.hookEventName) {
          notes.push(`[hook-dispatch] hookEventName conflict: kept ${JSON.stringify(merged.hookEventName)}, ignored ${JSON.stringify(v)}`);
        }
        continue;
      }
      merged[k] = v;
    }
    if (obj.additionalContext) contexts.push(String(obj.additionalContext));
    const decision = obj.permissionDecision;
    if (decision === undefined || decision === null) continue;
    const rank = DECISION_RANK.get(decision) || 0;
    if (rank === 0) {
      notes.push(`[hook-dispatch] unrecognised permissionDecision ${JSON.stringify(decision)} ignored`);
      continue;
    }
    if (rank > bestRank) {
      bestRank = rank;
      merged.permissionDecision = decision;
      reasons = [];
    }
    if (rank === bestRank && obj.permissionDecisionReason) reasons.push(String(obj.permissionDecisionReason));
  }
  if (contexts.length) merged.additionalContext = contexts.join('\n\n');
  if (reasons.length) merged.permissionDecisionReason = reasons.join('\n\n');
  return merged;
}

/**
 * Combine the hooks' stdout chunks into ONE harness-parseable stream. A single
 * standalone hook emits one JSON object; N dispatched hooks would naively emit
 * N concatenated objects, which the harness can no longer JSON-parse — so the
 * structured fields (systemMessage banners, continue) silently degrade to raw
 * text. When EVERY chunk is a JSON object, merge them: systemMessages join
 * with a blank line, `continue:false` from any hook wins, hookSpecificOutput
 * merges field-wise (mergeHookSpecificOutput above — additionalContext joins,
 * the most restrictive permissionDecision wins), other keys shallow-merge
 * last-wins. Any non-JSON chunk → legacy concatenation unchanged.
 *
 * Failure Mode: fails OPEN to the previous behaviour — an unmergeable input
 * returns the plain concatenation rather than throwing. The catch below is
 * REACHABLE, not belt-and-braces: V8's JSON.parse is iterative but
 * JSON.stringify is recursive, so a chunk nested past the stringify recursion
 * limit clears the parse guard and then throws RangeError on the way out.
 * Measured on Node 22: depth 1000 merges, depth 5000 throws.
 *
 * That throw must not escape. dispatch() returns exitCode and this function's
 * result in ONE expression (`{ exitCode, ..., stdout: mergeStdout(stdouts) }`),
 * and main() does not wrap its `await dispatch(...)`, so a throw here takes the
 * exitCode with it: a hook's exit-2 block would surface as an unhandled
 * rejection — exit 1, no stdout — which the harness reads as a NON-blocking
 * error and lets the tool call proceed. Losing a deny that way is the
 * anti-weakening breach this file exists to prevent
 * (docs/reference/fail-closed-evaluation.md item 6). Pinned by
 * "a chunk too deep for JSON.stringify degrades to concatenation, deny intact".
 */
function mergeStdout(stdouts) {
  const chunks = stdouts.filter((s) => s && s.trim());
  if (chunks.length <= 1) return chunks.join('');
  const parsed = [];
  for (const c of chunks) {
    try {
      const obj = JSON.parse(c);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return chunks.join('');
      parsed.push(obj);
    } catch {
      return chunks.join('');
    }
  }
  try {
    const merged = {};
    const messages = [];
    const hookOutputs = [];
    for (const obj of parsed) {
      for (const [k, v] of Object.entries(obj)) {
        if (k === 'systemMessage') {
          if (v) messages.push(String(v));
        } else if (k === 'continue') {
          merged.continue = merged.continue === false ? false : v;
        } else if (k === 'hookSpecificOutput' && v && typeof v === 'object' && !Array.isArray(v)) {
          hookOutputs.push(v);
        } else {
          merged[k] = v;
        }
      }
    }
    if (hookOutputs.length === 1) merged.hookSpecificOutput = hookOutputs[0];
    else if (hookOutputs.length > 1) merged.hookSpecificOutput = mergeHookSpecificOutput(hookOutputs, messages);
    if (messages.length) merged.systemMessage = messages.join('\n\n');
    return JSON.stringify(merged) + '\n';
  } catch {
    return chunks.join('');
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const event = args._[0];
  if (!event) {
    process.stderr.write('usage: hook-dispatch.cjs <event> [--registry p] [--hooks-dir d]\n');
    process.exit(2);
  }
  let input = '';
  try {
    input = fs.readFileSync(0, 'utf8');
  } catch {
    input = '';
  }
  const hooksDir = args.hooksDir || resolveHooksDir();
  const registryPath = args.registry || path.join(hooksDir, 'dispatch-registry.json');
  const { registry, error: registryError } = loadRegistry(registryPath);
  if (registryError) process.stderr.write(registryError + '\n');

  const result = await dispatch({ event, input, env: process.env, registry, hooksDir, requiredPre: REQUIRED_PRE });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.exitCode);
}

if (require.main === module) {
  main().catch(err => {
    process.stderr.write(`[hook-dispatch] Event failed: ${err.message}\n`);
    process.exitCode = process.argv[2] === 'PreToolUse' ? 2 : 1;
  });
}

module.exports = {
  dispatch,
  REQUIRED_PRE,
  isDiagnosticRead,
  hooksForEvent,
  loadRegistry,
  resolveHooksDir,
  hookIdFromName,
  mergeStdout,
  mergeHookSpecificOutput,
  protectedIds,
  profileMinimalIds,
  isEnvDisabled,
  stripDisabledToken,
};
