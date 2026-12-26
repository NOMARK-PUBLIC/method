#!/usr/bin/env node
/**
 * PostToolUse: Auto-format after file edits
 * Detects Biome or Prettier, formats the edited file.
 * Hook ID: post:edit:format
 */
const { execFileSync } = require("child_process");
const { existsSync } = require("fs");
const path = require("path");

const FORMATTABLE = /\.(js|jsx|ts|tsx|json|css|scss|md|html|vue|svelte)$/;
const TIMEOUT = 5000;

const HOOK_ID = "post:edit:format";
const HOOK_EVENTS = ["PostToolUse"];

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) {
    return { exitCode: 0 };
  }
  if (env.NOMARK_HOOK_PROFILE === "minimal") {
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
  if (!filePath || !FORMATTABLE.test(filePath)) {
    return { exitCode: 0 };
  }

  if (!existsSync(filePath)) {
    return { exitCode: 0 };
  }

  const dir = path.dirname(filePath);

  // Detect formatter: Biome first, then Prettier
  const formatter = detectFormatter(dir);
  if (!formatter) {
    return { exitCode: 0 };
  }

  let stderr = "";
  try {
    execFileSync(formatter.bin, [...formatter.args, filePath], {
      timeout: TIMEOUT,
      stdio: ["ignore", "ignore", "pipe"],
      cwd: dir,
    });
  } catch (err) {
    if (err.stderr && err.stderr.length > 0) {
      stderr += `[FORMAT] Failed to format ${path.basename(filePath)}: ${err.stderr.toString().trim().slice(0, 200)}\n`;
    }
  }
  return stderr ? { exitCode: 0, stderr } : { exitCode: 0 };
}

function detectFormatter(dir) {
  let current = dir;
  while (current !== path.dirname(current)) {
    // Check Biome
    if (
      existsSync(path.join(current, "biome.json")) ||
      existsSync(path.join(current, "biome.jsonc"))
    ) {
      const local = path.join(current, "node_modules", ".bin", "biome");
      if (existsSync(local)) return { bin: local, args: ["format", "--write"] };
      return null;
    }
    // Check Prettier
    const prettierConfigs = [
      ".prettierrc",
      ".prettierrc.json",
      ".prettierrc.js",
      ".prettierrc.yml",
      "prettier.config.js",
      "prettier.config.mjs",
    ];
    for (const cfg of prettierConfigs) {
      if (existsSync(path.join(current, cfg))) {
        const local = path.join(current, "node_modules", ".bin", "prettier");
        if (existsSync(local)) return { bin: local, args: ["--write"] };
        return null;
      }
    }
    // Check package.json for prettier key
    const pkgPath = path.join(current, "package.json");
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(require("fs").readFileSync(pkgPath, "utf8"));
        if (pkg.prettier) {
          const local = path.join(current, "node_modules", ".bin", "prettier");
          if (existsSync(local)) return { bin: local, args: ["--write"] };
          return null;
        }
      } catch {}
    }
    current = path.dirname(current);
  }
  return null;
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
