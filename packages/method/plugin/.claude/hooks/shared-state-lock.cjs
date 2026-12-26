#!/usr/bin/env node
/**
 * PreToolUse: Serialize concurrent sessions writing shared session-state files.
 *
 * Two Claude Code sessions sharing this working tree can interleave writes to
 * progress.md / SOLUTION.md / the graph files, and a `git add`/`git commit` in
 * one session can swallow the other session's uncommitted edits (observed in
 * a real project: a commit bundled a concurrent session's registry
 * edits; imported from there).
 *
 * Mechanism: a turn-scoped lock at .nomark/locks/shared-state.lock.json.
 * Acquire, refresh, TTL takeover and release use one atomic mutation guard.
 * - First guarded tool call in a turn acquires (or refreshes) the lock for this
 *   session_id and proceeds.
 * - A guarded call while ANOTHER session holds a fresh lock exits 2 (blocks the
 *   tool call) with who/age/expiry, so the model waits or coordinates instead
 *   of clobbering.
 * - The companion Stop hook (shared-state-lock-release.cjs) releases the lock
 *   at end of turn; the TTL (default 600s, NOMARK_SHARED_LOCK_TTL_SECONDS) is
 *   the session-lease crash-safety net — takeover holds the mutation guard.
 *
 * Guarded surfaces:
 *   1. Edit/Write/NotebookEdit targeting shared state: progress.md, SOLUTION.md,
 *      tasks/lessons.md, tasks/prd-*.md, .nomark/graph.json, .nomark/index.json.
 *   2. Bash commands that mutate the git index/tree state: git add / commit /
 *      stash / reset / checkout / restore --staged. (Read-only git is untouched.)
 *
 * Limits (documented, accepted): only sessions started AFTER this hook was
 * registered enforce it (hooks snapshot at session start); it is advisory
 * serialization for cooperating agents, not OS-level mandatory locking.
 * An interrupted mutation guard blocks until owner inspection; it is never
 * deleted merely because a timeout elapsed. Storage errors block guarded writes.
 *
 * Overrides: NOMARK_SHARED_LOCK_BYPASS=1, or NOMARK_DISABLED_HOOKS containing
 * "shared-state-lock".
 *
 * Hook ID: shared-state-lock
 */
const fs = require("fs");
const path = require("path");

const HOOK_ID = "shared-state-lock";
const HOOK_EVENTS = ["PreToolUse"];

const SHARED_FILE_PATTERNS = [
  /(^|\/)progress\.md$/,
  /(^|\/)SOLUTION\.md$/,
  /(^|\/)tasks\/lessons\.md$/,
  /(^|\/)tasks\/prd-[^/]+\.md$/,
  /(^|\/)\.nomark\/graph\.json$/,
  /(^|\/)\.nomark\/index\.json$/,
  /(^|\/)\.nomark\/canvas\//,
  /(^|\/)\.nomark\/refs\//,
];

const GIT_MUTATING = /\bgit\b[^|;&]*\b(add|commit|stash|reset|restore\s+--staged|checkout)\b/;

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {}
  try {
    return fs.readFileSync("/dev/stdin", "utf8");
  } catch {}
  return "";
}

function ensureDirectory(directory) {
  try { fs.mkdirSync(directory); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  const stat = fs.lstatSync(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("lock directory must be a real directory");
}

function withLockMutation(env, action) {
  const root = fs.realpathSync(env.CLAUDE_PROJECT_DIR || process.cwd());
  const state = path.join(root, ".nomark"), directory = path.join(state, "locks");
  ensureDirectory(state); ensureDirectory(directory);
  const guard = path.join(directory, "shared-state.mutation.lock");
  fs.mkdirSync(guard);
  try { return action(path.join(directory, "shared-state.lock.json")); }
  finally { fs.rmdirSync(guard); }
}

function readLock(file) {
  let stat;
  try { stat = fs.lstatSync(file); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("lock record must be a regular file");
  const lock = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!lock || typeof lock.session_id !== "string" || !lock.session_id.trim() ||
      typeof lock.acquired_at !== "string" || typeof lock.refreshed_at !== "string" ||
      !Number.isFinite(Date.parse(lock.acquired_at)) || !Number.isFinite(Date.parse(lock.refreshed_at))) {
    throw new Error("lock record is malformed");
  }
  return lock;
}

function writeLock(file, sessionId, existing) {
  const now = new Date().toISOString();
  const lock = {
    session_id: sessionId,
    acquired_at: existing && existing.session_id === sessionId ? existing.acquired_at : now,
    refreshed_at: now,
    pid: process.ppid,
  };
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(lock, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  fs.renameSync(tmp, file);
}

function ageSeconds(iso) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return Infinity;
  return (Date.now() - t) / 1000;
}

function isGuarded(ctx) {
  const toolName = ctx.tool_name || "";
  if (toolName === "Edit" || toolName === "Write" || toolName === "NotebookEdit") {
    const filePath = (ctx.tool_input && (ctx.tool_input.file_path || ctx.tool_input.notebook_path)) || "";
    if (!filePath) return null;
    const normalized = filePath.replace(/\\/g, "/");
    for (const p of SHARED_FILE_PATTERNS) {
      if (p.test(normalized)) return `shared file ${path.basename(filePath)}`;
    }
    return null;
  }
  if (toolName === "Bash") {
    const cmd = (ctx.tool_input && ctx.tool_input.command) || "";
    if (GIT_MUTATING.test(cmd)) return "git index/tree mutation";
    return null;
  }
  return null;
}

function run(input, env = process.env) {
  if (env.NOMARK_SHARED_LOCK_BYPASS === "1") return { exitCode: 0 };
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) return { exitCode: 0 };

  let ctx;
  try {
    ctx = JSON.parse(input);
    if (!ctx || typeof ctx !== "object" || Array.isArray(ctx)) throw new Error("invalid context");
  } catch {
    return { exitCode: 2, stderr: "[SHARED-STATE LOCK] Blocked: malformed hook context.\n" };
  }
  const surface = isGuarded(ctx);
  if (!surface) return { exitCode: 0 };
  const ttlSeconds = Number(env.NOMARK_SHARED_LOCK_TTL_SECONDS || 600);
  if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
    return { exitCode: 2, stderr: "[SHARED-STATE LOCK] Blocked: lease duration must be finite and positive.\n" };
  }
  const sessionId = ctx.session_id || String(process.ppid);
  if (typeof sessionId !== "string") {
    return { exitCode: 2, stderr: "[SHARED-STATE LOCK] Blocked: invalid session identity.\n" };
  }
  try {
    return withLockMutation(env, (file) => {
      const lock = readLock(file);
      if (!lock || lock.session_id === sessionId || ageSeconds(lock.refreshed_at) > ttlSeconds) {
        writeLock(file, sessionId, lock);
        return { exitCode: 0 };
      }
      const age = Math.round(ageSeconds(lock.refreshed_at));
      const remaining = Math.max(0, ttlSeconds - age);
      const stderr =
        `[SHARED-STATE LOCK] Blocked (${surface}): session ${lock.session_id.slice(0, 12)}… holds the shared-state lock ` +
        `(refreshed ${age}s ago; expires in ~${remaining}s if that session stalls).\n` +
        `Another session owns the shared-state lease. Wait for its Stop or coordinate before retrying.\n`;
      return { exitCode: 2, stderr };
    });
  } catch {
    return { exitCode: 2, stderr: "[SHARED-STATE LOCK] Blocked: lock storage is unavailable, malformed or busy. Retry; if persistent, inspect the mutation guard before clearing it.\n" };
  }
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS, SHARED_FILE_PATTERNS, withLockMutation, readLock };
