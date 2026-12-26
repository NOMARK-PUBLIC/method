#!/usr/bin/env node
'use strict';
/**
 * secure-dispatch.cjs — hook-dispatch-compatible bridge into @nomark-ai/secure
 * (F-073 SEC-US-006, dogfood wiring). Wires the package's tool-call policy
 * engine (PreToolUse: allow/deny/warn) and inbound-injection classifier
 * (PostToolUse: pass/flag/quarantine) into this repo's own hook harness so
 * nomark-secure governs the sessions that build it.
 *
 * Dual-registered under both events in dispatch-registry.json; hook-dispatch's
 * run(input, env) contract does not pass the event name, so this reads
 * hook_event_name from the payload itself (same pattern as
 * wave-status-emitter.cjs / wave-trust-emitter.cjs).
 *
 * Loads the release-bound adapter from the trusted authoring checkout or an
 * approved consumer installation. An explicit operator pin is authoritative.
 * Each loaded consumer package must match an approved registry release.
 *
 * Hook ID: secure-dispatch
 */
const fs = require('node:fs');
const path = require('node:path');
const { isBuiltin } = require('node:module');
const { createHash } = require('node:crypto');
const { compileFunction } = require('node:vm');
const { isDeepStrictEqual } = require('node:util');

const HOOK_ID = 'secure-dispatch';
const HOOK_EVENTS = ['PreToolUse', 'PostToolUse'];

// Only the physical canonical hook layout can designate an authoring checkout.
// A nested shell uses its nearest explicit project authority. A separately
// governed child or nested git worktree never borrows its parent's policy.
const workspace = path.resolve(__dirname, '../../../../../..');
const canonicalHook = path.join(workspace, 'packages/method/nomark_v2/code/claude-harness/hooks') === __dirname;
function projectDir(env) {
  const root = fs.realpathSync((env && env.CLAUDE_PROJECT_DIR) || process.cwd());
  const home = require('node:os').homedir();
  for (let dir = root; dir !== path.dirname(dir) && (dir !== home || dir === root); dir = path.dirname(dir)) {
    if (canonicalHook && dir === workspace) return workspace;
    if (['.git', '.claude/settings.json', approvedSecureRuntime.relativePath,
      '.nomark/config/secure-policy.json', '.nomark/policy/secure-policy.json']
      .some(name => fs.lstatSync(path.join(dir, name), {throwIfNoEntry: false}))) return dir;
    if (dir === home) break;
  }
  return root;
}

// The release generator updates this trust anchor together with its outputs.
const WORKSPACE_MANIFEST_SHA256 = '660cb95d3f74a7809e10ea84a69a3e7e559e8374e8388fb7e8f58be0f32aa854';
const approvedSecureRuntime = Object.freeze({
  version: '0.1.0',
  relativePath: '.nomark/runtime/secure-0.1.0.json',
  sha256: 'd1a2b7e9c2067838ac5fd47c36d0b18e0834f35da33b491451be603e33f3d548',
});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const exists = file => fs.lstatSync(file, {throwIfNoEntry: false}) !== undefined;

function inside(base, file) {
  const relative = path.relative(fs.realpathSync(base), fs.realpathSync(file));
  return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function resolveSecureEntry(env) {
  const root = projectDir(env);
  const explicit = env && env.NOMARK_SECURE_ENTRY;
  if (explicit) {
    const entry = path.isAbsolute(explicit) && exists(explicit) ? explicit : null;
    return {entry, via: entry ? 'env' : null, tried: [explicit]};
  }
  if (canonicalHook && root === workspace) {
    const entry = path.join(workspace, 'packages/secure/runtime/dispatch.cjs');
    return {entry, via: 'workspace-release', tried: [entry]};
  }
  const receipt = path.join(root, approvedSecureRuntime.relativePath);
  if (exists(receipt)) {
    if (fs.realpathSync(receipt) !== path.join(fs.realpathSync(root), approvedSecureRuntime.relativePath)) {
      throw Error('secure runtime receipt must be a regular project file');
    }
    const record = JSON.parse(regularBytes(receipt));
    if (typeof record?.entry !== 'string' || !record.entry || path.isAbsolute(record.entry) ||
        record.entry.split(/[\\/]/).includes('..')) throw Error('invalid project-relative secure runtime receipt');
    const entry = fs.realpathSync(path.join(root, record.entry));
    if (!inside(root, entry)) throw Error('secure runtime receipt escapes the project');
    return {entry, via: 'approved-install', tried: [receipt, entry]};
  }
  // No NODE_PATH, global package, package.json entry point, or consumer
  // packages/secure/dist discovery. Only approved release bytes may execute.
  const tried = [];
  const spec = 'node_modules/@nomark-ai/secure/dist/index.cjs';
  const project = path.join(root, spec);
  tried.push(project);
  if (exists(project)) {
    if (!inside(root, project)) throw Error('secure npm dependency escapes the project');
    return {entry: project, via: 'project', tried};
  }
  // Check only the Method package's own npm dependency directory. Hoisted
  // project installs were checked above; global siblings are never candidates.
  const owner = path.resolve(__dirname, '../../..');
  if (path.basename(owner) === 'method' && path.basename(path.dirname(owner)) === '@nomark-ai' &&
      path.basename(path.dirname(path.dirname(owner))) === 'node_modules') {
    const entry = path.join(owner, spec);
    tried.push(entry);
    if (exists(entry)) {
      const install = path.dirname(path.dirname(owner));
      if (!inside(install, entry)) throw Error('secure dependency escapes the hook installation');
      return {entry, via: 'hook', tried};
    }
  }
  return {entry: null, via: null, tried};
}

function regularBytes(file) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    if (!fs.fstatSync(fd).isFile()) throw Error('not a regular file: ' + file);
    return fs.readFileSync(fd);
  } finally { fs.closeSync(fd); }
}

function checkedBytes(file, expected) {
  const bytes = regularBytes(file);
  if (hash(bytes) !== expected) throw Error('integrity mismatch: ' + file);
  return bytes;
}

// Compile the checked buffer directly so a path replacement cannot change
// what executes between digest verification and loading.
function loadCheckedRelease(entry, expected) {
  const code = checkedBytes(entry, expected);
  const instance = {exports: {}};
  const builtin = name => {
    if (!isBuiltin(name)) throw Error('external dependency in secure release: ' + name);
    return require('node:' + name.replace(/^node:/, ''));
  };
  compileFunction(code.toString('utf8'), ['module', 'exports', 'require'], {filename: entry})(instance, instance.exports, builtin);
  return instance.exports;
}

function loadApprovedPackage(entry) {
  return loadCheckedRelease(entry, approvedSecureRuntime.sha256);
}

function loadSecureRuntime(env, event = 'PreToolUse') {
  const {entry, via, tried} = resolveSecureEntry(env);
  if (!entry) throw Error('unresolved; tried: ' + tried.join(', '));
  let secure;
  if (via === 'env') secure = require(entry);
  else if (via === 'workspace-release') {
    const dir = path.dirname(entry);
    const manifest = JSON.parse(checkedBytes(path.join(dir, 'dispatch-manifest.json'), WORKSPACE_MANIFEST_SHA256));
    for (const [name, digest] of Object.entries(manifest.inputs)) checkedBytes(path.join(dir, '..', name), digest);
    secure = loadCheckedRelease(entry, manifest.artifact_sha256);
  } else {
    secure = loadApprovedPackage(entry);
  }
  const required = event === 'PostToolUse' ? ['evaluatePostToolUse'] : ['runPreToolUse', 'parseSecurePolicy'];
  if (required.some(name => typeof secure[name] !== 'function')) throw Error('missing ' + event + ' security adapter API');
  return {secure, via};
}

function settingsDenyList(env) {
  const settingsPath = path.join(projectDir(env), '.claude', 'settings.json');
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    const deny = raw.permissions?.deny ?? [];
    if (!Array.isArray(deny) || deny.some(rule => typeof rule !== 'string')) throw new Error('invalid settings deny list');
    return deny;
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

function loadProjectPolicy(root, secure) {
  try {
    const base = fs.realpathSync(root);
    const files = ['.nomark/config/secure-policy.json', '.nomark/policy/secure-policy.json'];
    const records = [];
    for (const name of files) {
      let file = base;
      for (const segment of name.split('/')) {
        file = path.join(file, segment);
        const stat = fs.lstatSync(file, {throwIfNoEntry: false});
        if (stat?.isSymbolicLink()) throw Error('symlink in secure policy path: ' + name);
        if (!stat) break;
      }
      if (file !== path.join(base, name) || !exists(file)) continue;
      if (!fs.statSync(file).isFile()) throw Error('secure policy is not a regular file: ' + name);
      const raw = JSON.parse(regularBytes(file));
      const policy = secure.parseSecurePolicy(raw);
      if (policy.version !== 1) throw Error('unsupported secure policy version');
      records.push({name, raw, policy});
    }
    if (!records.length) return {policy: null, path: null, missing: true, err: 'missing secure policy; expected ' + files.join(' or ')};
    if (records.length === 2 && !isDeepStrictEqual(records[0].raw, records[1].raw)) throw Error('conflicting secure policies: ' + files.join(' and '));
    return {policy: records[0].policy, path: records[0].name, err: null};
  } catch (err) {
    return {policy: null, path: null, err: err.message};
  }
}

function runPre(input, env, secure) {
  const parsed = JSON.parse(input);
  if (typeof parsed?.tool_name !== 'string' || !parsed.tool_name.trim()) throw new Error('invalid tool name');
  const {policy, err} = loadProjectPolicy(projectDir(env), secure);
  if (err) throw Error(err);
  const result = secure.runPreToolUse(input, {
    policy,
    settingsDenyList: settingsDenyList(env),
  });
  if (![0, 2].includes(result?.exitCode)) throw new Error('invalid PreToolUse verdict');
  return { exitCode: result.exitCode, stderr: result.stderr };
}

function runPost(input, env, secure) {
  let parsed;
  try {
    parsed = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }
  const rawResponse = parsed.tool_response;
  const content =
    typeof rawResponse === 'string' ? rawResponse : rawResponse != null ? JSON.stringify(rawResponse) : '';
  const event = {
    tool: parsed.tool_name || '',
    content,
    filePath: parsed.tool_input && parsed.tool_input.file_path,
  };
  const decision = secure.evaluatePostToolUse(event, { root: projectDir(env) });
  if (decision.action === 'quarantine') {
    return { exitCode: 0, stderr: `[SECURE] Post-action quarantine recommendation (advisory): ${decision.reason}\n` };
  }
  if (decision.action === 'flag') {
    return { exitCode: 0, stderr: `[SECURE] FLAG: ${decision.reason}\n` };
  }
  return { exitCode: 0 };
}

/** hook_event_name is present on the real Claude Code payload; PostToolUse
 * payloads also carry tool_response — used as a fallback when the field is
 * absent (e.g. a hand-built test payload). */
function resolveEvent(input) {
  try {
    const parsed = JSON.parse(input);
    if (parsed && typeof parsed.hook_event_name === 'string') return parsed.hook_event_name;
    if (parsed && Object.prototype.hasOwnProperty.call(parsed, 'tool_response')) return 'PostToolUse';
  } catch {
    /* fall through to default */
  }
  return 'PreToolUse';
}

function run(input, env = process.env) {
  const event = resolveEvent(input);
  try {
    const {secure} = loadSecureRuntime(env, event);
    return event === 'PostToolUse' ? runPost(input, env, secure) : runPre(input, env, secure);
  } catch (err) {
    const detail = err.message;
    const diagnostic = event === 'PreToolUse' && require('./hook-dispatch.cjs').isDiagnosticRead(input, env);
    return {
      exitCode: event !== 'PostToolUse' && !diagnostic ? 2 : 0,
      stderr: `[secure-dispatch] NOT ACTIVE — @nomark-ai/secure ${detail}. Inspect with node .claude/hooks/secure-dispatch.cjs --diagnose. Restore the reviewed release and policy from a trusted checkout or installation.\n`,
    };
  }
}

function diagnose(env = process.env) {
  const result = {ok: false, pre: null, post: null, policy: {path: null, error: null}};
  for (const [key, event] of [['pre', 'PreToolUse'], ['post', 'PostToolUse']]) {
    try {
      const {secure, via} = loadSecureRuntime(env, event);
      result[key] = {ready: true, via, error: null};
      if (key === 'pre') {
        const policy = loadProjectPolicy(projectDir(env), secure);
        result.policy = {path: policy.path, error: policy.err};
        settingsDenyList(env);
      }
    } catch (err) {
      result[key] = {ready: false, via: null, error: err.message};
    }
  }
  result.ok = result.pre.ready && result.post.ready && !!result.policy.path && !result.policy.error;
  return result;
}

function main() {
  if (process.argv[2] === '--diagnose') {
    const result = diagnose();
    process.stdout.write(JSON.stringify(result) + '\n');
    process.exitCode = result.ok ? 0 : 2;
    return;
  }
  const event = process.argv[2] || 'PreToolUse';
  let input = '';
  try {
    input = fs.readFileSync(0, 'utf8');
  } catch {
    input = '';
  }
  const payload = (() => {
    try {
      const parsed = JSON.parse(input);
      if (!parsed.hook_event_name) parsed.hook_event_name = event;
      return JSON.stringify(parsed);
    } catch {
      return input;
    }
  })();
  const result = run(payload, process.env);
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.exitCode || 0);
}

if (require.main === module) {
  main();
}

module.exports = { run, HOOK_ID, HOOK_EVENTS, resolveEvent, resolveSecureEntry, loadSecureRuntime, loadProjectPolicy, approvedSecureRuntime, loadApprovedPackage, diagnose };
