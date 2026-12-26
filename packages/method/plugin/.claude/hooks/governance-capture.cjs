#!/usr/bin/env node
/**
 * PreToolUse + PostToolUse: Passive governance capture
 * Detects hardcoded secrets, policy violations, destructive commands.
 * Hook ID: governance-capture
 */
const path = require("path");

// Secret patterns (high confidence — low false positive)
const SECRET_PATTERNS = [
  { name: "AWS Access Key", pattern: /AKIA[0-9A-Z]{16}/ },
  { name: "AWS Secret Key", pattern: /(?:aws_secret|secret_key|secretkey)\s*[=:]\s*["']?[A-Za-z0-9/+=]{40}/i },
  { name: "GitHub Token", pattern: /(?:ghp|gho|ghs|ghr)_[A-Za-z0-9_]{36,}/ },
  { name: "Private Key", pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
  { name: "JWT", pattern: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { name: "Generic Secret Assignment", pattern: /(?:password|secret|token|api_key|apikey|auth_token)\s*[=:]\s*["'][^"']{8,}["']/i },
  { name: "Slack Token", pattern: /xox[bprs]-[0-9]{10,}-[A-Za-z0-9-]+/ },
  { name: "Stripe Key", pattern: /(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{20,}/ },
];

// Policy-sensitive files
const POLICY_FILES = [
  /\.env$/,
  /\.env\..+$/,
  /credentials\.json$/,
  /credentials\.yml$/,
  /\.pem$/,
  /\.key$/,
  /id_rsa/,
  /id_ed25519/,
  /\.p12$/,
  /\.pfx$/,
  /keystore/,
  /\.secrets$/,
];

// Destructive bash patterns
const DESTRUCTIVE_COMMANDS = [
  { name: "Force push", pattern: /git\s+push\s+.*--force/ },
  { name: "Hard reset", pattern: /git\s+reset\s+--hard/ },
  { name: "Bypass git hooks (--no-verify)", pattern: /\bgit\b[^;&|]*?--no-verify\b/ },
  { name: "Bypass commit signing (--no-gpg-sign)", pattern: /\bgit\b[^;&|]*?--no-gpg-sign\b/ },
  { name: "Disable commit signing inline", pattern: /commit\.gpgsign\s*=\s*false/i },
  { name: "Direct push to protected branch", pattern: /\bgit\b[^;&|]*?\bpush\b[^;&|]*?(?:\s|origin\s+|HEAD:|refs\/heads\/)(?:main|master)(?![\w/-])/ },
  { name: "Drop table", pattern: /drop\s+table/i },
  { name: "Delete from (no where)", pattern: /delete\s+from\s+\w+\s*;/i },
  { name: "Recursive delete", pattern: /rm\s+-rf?\s+(?:\/|\~|\$HOME|\.\.)/i },
  { name: "Chmod 777", pattern: /chmod\s+777/ },
  { name: "Truncate table", pattern: /truncate\s+table/i },
];

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes("governance-capture")) {
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const toolName = ctx.tool_name || "";
  const violations = [];

  // Check file edits for secrets and policy violations
  if (toolName === "Edit" || toolName === "Write") {
    const filePath = ctx.tool_input?.file_path || "";
    const content = ctx.tool_input?.content || ctx.tool_input?.new_string || "";
    const basename = path.basename(filePath);

    // Check for policy-sensitive file writes
    for (const pattern of POLICY_FILES) {
      if (pattern.test(basename) || pattern.test(filePath)) {
        violations.push({
          severity: "BLOCK",
          message: `Writing to policy-sensitive file: ${basename}`,
        });
      }
    }

    // Check content for hardcoded secrets
    if (content) {
      for (const { name, pattern } of SECRET_PATTERNS) {
        if (pattern.test(content)) {
          violations.push({
            severity: "BLOCK",
            message: `Hardcoded ${name} detected in ${basename}`,
          });
        }
      }
    }
  }

  // Check bash commands for destructive operations
  if (toolName === "Bash") {
    const command = ctx.tool_input?.command || "";
    for (const { name, pattern } of DESTRUCTIVE_COMMANDS) {
      if (pattern.test(command)) {
        violations.push({
          severity: "WARN",
          message: `Destructive command: ${name}`,
        });
      }
    }
  }

  if (violations.length === 0) {
    return { exitCode: 0 };
  }

  // Emit violations
  let stderr = "";
  let shouldBlock = false;
  for (const v of violations) {
    stderr += `[GOVERNANCE] ${v.severity}: ${v.message}\n`;
    if (v.severity === "BLOCK") shouldBlock = true;
  }

  // In strict mode, WARN also blocks
  if (env.NOMARK_HOOK_PROFILE === "strict") {
    shouldBlock = violations.length > 0;
  }

  if (shouldBlock) {
    stderr += "[GOVERNANCE] Action blocked. Address the violation or get explicit approval.\n";
    return { exitCode: 2, stderr };
  }

  return { exitCode: 0, stderr };
}

const HOOK_ID = "governance-capture";
const HOOK_EVENTS = ["PreToolUse", "PostToolUse"];

if (require.main === module) {
  let input = "";
  try {
    input = require("fs").readFileSync(0, "utf8");
  } catch {
    process.exit(0);
  }
  const verdict = run(input);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS, SECRET_PATTERNS, POLICY_FILES, DESTRUCTIVE_COMMANDS };
