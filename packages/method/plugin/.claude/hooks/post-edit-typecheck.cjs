#!/usr/bin/env node
/**
 * PostToolUse: TypeScript type-check after .ts/.tsx edits
 * Finds nearest tsconfig.json, runs tsc --noEmit, filters to edited file.
 * Hook ID: post:edit:typecheck
 */
const { execFileSync } = require("child_process");
const { existsSync, mkdirSync } = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

const HOOK_ID = "post:edit:typecheck";
const HOOK_EVENTS = ["PostToolUse"];

const TS_FILES = /\.(ts|tsx)$/;
const TIMEOUT = 15000;
const MAX_ERRORS = 10;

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
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) {
    return { exitCode: 0 };
  }
  if (env.NOMARK_HOOK_PROFILE === "minimal") {
    return { exitCode: 0 };
  }
  // Per-edit typecheck is deferred to phase boundaries during KITT/worker fan-out:
  // running a full-project tsc on every intermediate edit across dozens of workers
  // is the dominant per-edit hook cost. The orchestrator sets this on spawned
  // workers; the boundary verify step (uat/analyze) still typechecks the tree.
  if (env.NOMARK_DEFER_TYPECHECK) {
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const toolName = ctx.tool_name || "";
  if (toolName !== "Edit" && toolName !== "Write") {
    return { exitCode: 0 };
  }

  const filePath = ctx.tool_input?.file_path || "";
  if (!filePath || !TS_FILES.test(filePath)) {
    return { exitCode: 0 };
  }

  // Find nearest tsconfig.json
  const tsconfig = findUp("tsconfig.json", path.dirname(filePath));
  if (!tsconfig) {
    return { exitCode: 0 };
  }

  // Check tsc is available
  const tscPath = path.join(path.dirname(tsconfig), "node_modules", ".bin", "tsc");
  const tsc = existsSync(tscPath) ? tscPath : "tsc";

  // Incremental build info (keyed per tsconfig dir, kept out of the repo) makes
  // the repeat --noEmit checks reuse prior work instead of re-checking the whole
  // project graph cold on every edit. Same diagnostics, far less CPU.
  const tsconfigDir = path.dirname(tsconfig);
  const cacheKey = crypto.createHash("sha1").update(tsconfigDir).digest("hex").slice(0, 16);
  const buildInfo = path.join(os.tmpdir(), "nomark-tsc", `${cacheKey}.tsbuildinfo`);
  try {
    mkdirSync(path.dirname(buildInfo), { recursive: true });
  } catch {}

  let stderr = "";
  try {
    execFileSync(tsc, ["--noEmit", "--incremental", "--tsBuildInfoFile", buildInfo, "--pretty", "false"], {
      timeout: TIMEOUT,
      stdio: ["ignore", "pipe", "pipe"],
      cwd: tsconfigDir,
    });
  } catch (err) {
    const output = (err.stdout || "").toString();
    if (!output) {
      return { exitCode: 0 };
    }

    // Filter to errors in the edited file only
    const basename = path.basename(filePath);
    const relativePath = path.relative(path.dirname(tsconfig), filePath);
    const lines = output.split("\n").filter((line) => {
      return line.includes(basename) || line.includes(relativePath);
    });

    if (lines.length === 0) {
      return { exitCode: 0 };
    }

    const shown = lines.slice(0, MAX_ERRORS);
    stderr += `[TYPECHECK] Errors in ${basename}:\n`;
    stderr += shown.join("\n") + "\n";
    if (lines.length > MAX_ERRORS) {
      stderr += `... and ${lines.length - MAX_ERRORS} more errors\n`;
    }
  }

  return stderr ? { exitCode: 0, stderr } : { exitCode: 0 };
}

function findUp(filename, startDir) {
  let current = startDir;
  while (current !== path.dirname(current)) {
    const candidate = path.join(current, filename);
    if (existsSync(candidate)) return candidate;
    current = path.dirname(current);
  }
  return null;
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
