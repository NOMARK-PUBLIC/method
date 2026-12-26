#!/usr/bin/env node
/**
 * Stop hook: MEE Capture
 * Captures session outcomes as MEE events and projects ledger.
 * Called as part of session-end lifecycle.
 * Failure here must NOT break other session-end hooks.
 *
 * Hook ID: mee-capture
 */
const { execSync } = require("child_process");
const path = require("path");

const HOOK_ID = "mee-capture";
const HOOK_EVENTS = ["Stop"];

function readStdin() {
  try {
    return require("fs").readFileSync(0, "utf8");
  } catch {}
  try {
    return require("fs").readFileSync("/dev/stdin", "utf8");
  } catch {}
  return "";
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) return { exitCode: 0 };

  const PROJECT_DIR = env.CLAUDE_PROJECT_DIR || process.cwd();
  const SCRIPT = path.join(PROJECT_DIR, "scripts", "mee-event.cjs");

  let stderr = "";

  function runCmd(cmd) {
    try {
      return execSync(cmd, { cwd: PROJECT_DIR, encoding: "utf8", timeout: 8000 });
    } catch (e) {
      return null;
    }
  }

  // Step 1: Adapt code trust events to MEE format
  const adaptResult = runCmd(`node "${SCRIPT}" adapt-code`);
  if (!adaptResult) {
    stderr += "[mee-capture] adapt-code failed, continuing\n";
  }

  // Step 2: Aggregate events
  const aggResult = runCmd(`node "${SCRIPT}" aggregate`);
  if (!aggResult) {
    stderr += "[mee-capture] aggregate failed, continuing\n";
  }

  // Step 3: Project to ledger
  const projResult = runCmd(`node "${SCRIPT}" project`);
  if (projResult) {
    try {
      const parsed = JSON.parse(projResult);
      stderr += `[mee-capture] ledger updated: ${parsed.entries} entries, ~${parsed.estimated_tokens} tokens\n`;
    } catch {
      stderr += "[mee-capture] ledger projected\n";
    }
  } else {
    stderr += "[mee-capture] project failed\n";
  }

  return { exitCode: 0, stderr };
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
