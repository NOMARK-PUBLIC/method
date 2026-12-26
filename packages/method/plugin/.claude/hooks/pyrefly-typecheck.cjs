#!/usr/bin/env node
/**
 * Stop: Pyrefly type-check at the end of an agentic turn.
 *
 * Adapted from the Pyrefly "agentic loop" pattern
 * (https://pyrefly.org/blog/pyrefly-agentic-loop/) and the empirical
 * comparison in kinto0/pyrefly_hooks_demo, which found the Stop hook with a
 * session-scoped retry limit to be the only reliably-enforced approach
 * ("best for production"). Skills and CLAUDE.md rules were skipped or only
 * voluntarily honoured; an exit-2 Stop hook is enforced at the
 * infrastructure level.
 *
 * Behaviour:
 *   - Inert in non-Python repos and when `pyrefly` is not installed
 *     (NOMARK CODE drops into any project — it must never wedge a
 *     JS/TS/Go/etc. session).
 *   - On type errors: writes pyrefly output to STDERR (Claude only reads
 *     hook stderr) and exits 2 (blocking — Claude must fix and re-run).
 *   - Safety valve: after N failures in the same session it exits 0 with a
 *     warning so the agent can stop instead of looping forever. Counter is
 *     per-session and cleared the moment pyrefly passes.
 *
 * Fail-open: any unexpected internal error exits 0. A convenience
 * type-check hook must never block a session on its own bug — this mirrors
 * the posture of post-edit-typecheck.cjs.
 *
 * Hook ID: stop:pyrefly:typecheck
 * Config: NOMARK_PYREFLY_MAX_RETRIES (default 3)
 */
const { spawnSync } = require("child_process");
const { existsSync, readFileSync, writeFileSync, rmSync } = require("fs");
const os = require("os");
const path = require("path");

const HOOK_ID = "stop:pyrefly:typecheck";
const HOOK_EVENTS = ["Stop"];
const DEFAULT_MAX_RETRIES = 3;
const CHECK_TIMEOUT_MS = 25000;

function run(input, env = process.env) {
  try {
    if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) {
      return { exitCode: 0 };
    }
    if (env.NOMARK_HOOK_PROFILE === "minimal") {
      return { exitCode: 0 };
    }

    let sessionId = "global";
    try {
      const raw = input;
      if (raw) {
        const ctx = JSON.parse(raw);
        if (ctx && typeof ctx.session_id === "string" && ctx.session_id) {
          sessionId = ctx.session_id;
        }
      }
    } catch {
      /* no/!JSON stdin — fall back to a global counter */
    }

    const root = env.CLAUDE_PROJECT_DIR || process.cwd();

    if (!isPythonProject(root)) {
      return { exitCode: 0 };
    }
    if (!pyreflyAvailable()) {
      return { exitCode: 0 };
    }

    const maxRetries = parsePositiveInt(
      env.NOMARK_PYREFLY_MAX_RETRIES,
      DEFAULT_MAX_RETRIES,
    );
    const safeSession = sessionId.replace(/[^A-Za-z0-9_.-]/g, "_");
    const countFile = path.join(
      os.tmpdir(),
      `.pyrefly-hook-count-${safeSession}`,
    );

    let count = 0;
    try {
      count = parseInt(readFileSync(countFile, "utf8").trim(), 10) || 0;
    } catch {
      /* no counter yet */
    }

    if (count >= maxRetries) {
      return {
        exitCode: 0,
        stderr:
          `[PYREFLY] WARNING: type errors remain after ${maxRetries} fix ` +
          `attempts this session — not blocking further.\n`,
      };
    }

    const res = spawnSync("pyrefly", ["check"], {
      cwd: root,
      timeout: CHECK_TIMEOUT_MS,
      encoding: "utf8",
    });

    // spawn-level failure (timeout / ENOENT race) → fail open, don't wedge.
    if (res.error) {
      return { exitCode: 0 };
    }

    if (res.status !== 0) {
      try {
        writeFileSync(countFile, String(count + 1));
      } catch {
        /* tmp not writable — still block this turn */
      }
      const out = `${res.stdout || ""}${res.stderr || ""}`.trim();
      let stderr = "[PYREFLY] Type errors — fix before stopping:\n";
      stderr += (out || "pyrefly check failed") + "\n";
      return { exitCode: 2, stderr };
    }

    try {
      rmSync(countFile, { force: true });
    } catch {
      /* best-effort cleanup */
    }
    return { exitCode: 0 };
  } catch {
    return { exitCode: 0 };
  }
}

function isPythonProject(root) {
  for (const marker of ["pyproject.toml", "setup.py", "setup.cfg", "pyrefly.toml"]) {
    if (existsSync(path.join(root, marker))) return true;
  }
  // Cheap, bounded check for any tracked .py file.
  const git = spawnSync("git", ["-C", root, "ls-files", "*.py", ":!:**/node_modules/**"], {
    encoding: "utf8",
    timeout: 5000,
  });
  if (git.status === 0) {
    return git.stdout.trim().length > 0;
  }
  return false;
}

function pyreflyAvailable() {
  const which = spawnSync(process.platform === "win32" ? "where" : "which", ["pyrefly"], {
    encoding: "utf8",
    timeout: 3000,
  });
  return which.status === 0 && which.stdout.trim().length > 0;
}

function parsePositiveInt(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function readStdin() {
  try {
    return require("fs").readFileSync(0, "utf8");
  } catch {}
  try {
    return require("fs").readFileSync("/dev/stdin", "utf8");
  } catch {}
  return "";
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
