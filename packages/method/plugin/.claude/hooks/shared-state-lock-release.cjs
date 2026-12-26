#!/usr/bin/env node
/**
 * Stop/SessionEnd: release the shared-state lock if this session owns it.
 * Companion to shared-state-lock.cjs — turn-scoped serialization: the lock is
 * held while a session is mid-turn and freed the moment its turn ends, so a
 * concurrent session can retry after release. TTL takeover covers expired
 * session leases; interrupted mutation guards require owner inspection.
 *
 * Hook ID: shared-state-lock-release
 */
const fs = require("fs");
const { withLockMutation, readLock } = require("./shared-state-lock.cjs");

const HOOK_ID = "shared-state-lock-release";
const HOOK_EVENTS = ["Stop", "SessionEnd"];

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {}
  try {
    return fs.readFileSync("/dev/stdin", "utf8");
  } catch {}
  return "";
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) return { exitCode: 0 };
  let ctx;
  try {
    ctx = JSON.parse(input);
    if (!ctx || typeof ctx !== "object" || Array.isArray(ctx)) throw new Error("invalid context");
  } catch {
    return { exitCode: 2, stderr: "[SHARED-STATE LOCK] Release refused: malformed hook context.\n" };
  }
  const sessionId = ctx.session_id || String(process.ppid);
  if (typeof sessionId !== "string") {
    return { exitCode: 2, stderr: "[SHARED-STATE LOCK] Release refused: invalid session identity.\n" };
  }
  try {
    return withLockMutation(env, (file) => {
      const lock = readLock(file);
      if (lock && lock.session_id === sessionId) fs.unlinkSync(file);
      return { exitCode: 0 };
    });
  } catch {
    return { exitCode: 2, stderr: "[SHARED-STATE LOCK] Release refused: lock storage is unavailable, malformed or busy.\n" };
  }
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
