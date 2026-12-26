#!/usr/bin/env node
/**
 * PreToolUse: Block modifications to linter/formatter config files
 * Returns exit code 2 to prevent the tool from executing.
 * Hook ID: pre:edit:config-protection
 *
 * Dispatch-compatible (STORY-007): logic lives in run(input, env) which returns
 * a verdict instead of calling process.exit, so hook-dispatch.cjs can run it
 * in-process alongside other PreToolUse hooks in a single node process. The
 * standalone CLI path below is preserved byte-for-byte in behaviour.
 */
const path = require("path");

const PROTECTED_PATTERNS = [
  /^\.eslintrc/,
  /^eslint\.config\./,
  /^\.prettierrc/,
  /^prettier\.config\./,
  /^biome\.json/,
  /^biome\.jsonc/,
  /^\.stylelintrc/,
  /^stylelint\.config\./,
  /^tsconfig\.json$/,
  /^tsconfig\..+\.json$/,
  /^\.editorconfig$/,
  /^deno\.json$/,
  /^deno\.jsonc$/,
  /^ruff\.toml$/,
  /^\.ruff\.toml$/,
  /^\.flake8$/,
  /^\.pylintrc$/,
  /^setup\.cfg$/,
  /^\.golangci\.yml$/,
  /^\.golangci\.yaml$/,
  /^rustfmt\.toml$/,
  /^clippy\.toml$/,
  /^\.clang-format$/,
  /^\.clang-tidy$/,
];

/**
 * Pure verdict function. Returns { exitCode, stderr? }. exitCode 2 blocks the
 * tool; 0 allows it. No process.exit, no stdin read — those belong to the
 * caller (CLI path or dispatcher), so this is safe to run in a shared process.
 */
function run(input, env = process.env) {
  if (env.NOMARK_ALLOW_CONFIG_EDIT === "1") {
    return { exitCode: 0 };
  }
  if ((env.NOMARK_DISABLED_HOOKS || "").includes("pre:edit:config-protection")) {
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
  if (!filePath) {
    return { exitCode: 0 };
  }

  const basename = path.basename(filePath);

  for (const pattern of PROTECTED_PATTERNS) {
    if (pattern.test(basename)) {
      return {
        exitCode: 2,
        stderr:
          `[CONFIG PROTECTION] Blocked: modifying ${basename} requires explicit approval.\n` +
          `Set NOMARK_ALLOW_CONFIG_EDIT=1 to override.\n`,
      };
    }
  }

  // Check pyproject.toml only if it contains ruff/tool sections
  if (basename === "pyproject.toml") {
    try {
      const content = require("fs").readFileSync(filePath, "utf8");
      if (content.includes("[tool.ruff]") || content.includes("[tool.pylint]") || content.includes("[tool.black]")) {
        return {
          exitCode: 2,
          stderr:
            `[CONFIG PROTECTION] Blocked: modifying ${basename} (contains linter config) requires explicit approval.\n` +
            `Set NOMARK_ALLOW_CONFIG_EDIT=1 to override.\n`,
        };
      }
    } catch {}
  }

  return { exitCode: 0 };
}

const HOOK_ID = "pre:edit:config-protection";
const HOOK_EVENTS = ["PreToolUse"];

if (require.main === module) {
  let input = "";
  try {
    input = require("fs").readFileSync(0, "utf8");
  } catch {
    process.exit(0);
  }
  const verdict = run(input);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS, PROTECTED_PATTERNS };
