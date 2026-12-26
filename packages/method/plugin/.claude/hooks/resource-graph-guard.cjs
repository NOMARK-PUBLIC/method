#!/usr/bin/env node
/**
 * PreToolUse: Resource Graph Guard
 * Fires on Edit, Write, and Bash commands that contain infrastructure references.
 * Emits a reminder to check .nomark/resources.json before writing infra values.
 * Blocks writes to infra config files if resource graph hasn't been read this session.
 * Hook ID: resource-graph-guard
 */
const path = require("path");
const fs = require("fs");

// Infrastructure file patterns — these ALWAYS trigger the guard
const INFRA_FILE_PATTERNS = [
  /\.env$/,
  /\.env\..+$/,
  /appsettings\.json$/,
  /appsettings\..+\.json$/,
  /docker-compose\.ya?ml$/,
  /Dockerfile$/,
  /\.tf$/,
  /\.tfvars$/,
  /\.bicep$/,
  /serverless\.ya?ml$/,
  /vercel\.json$/,
  /supabase\/config\.toml$/,
  /cloudformation.*\.ya?ml$/,
  /k8s\/.*\.ya?ml$/,
  /kubernetes\/.*\.ya?ml$/,
  /\.github\/workflows\/.*\.ya?ml$/,
  /Pulumi\.ya?ml$/,
];

// Content patterns that indicate infrastructure references
const INFRA_CONTENT_PATTERNS = [
  // Cloud provider URLs
  /https?:\/\/[a-z0-9-]+\.azurewebsites\.net/i,
  /https?:\/\/[a-z0-9-]+\.database\.windows\.net/i,
  /https?:\/\/[a-z0-9-]+\.blob\.core\.windows\.net/i,
  /https?:\/\/[a-z0-9-]+\.vault\.azure\.net/i,
  /https?:\/\/[a-z0-9-]+\.table\.core\.windows\.net/i,
  /https?:\/\/[a-z0-9]+\.supabase\.co/i,
  /https?:\/\/[a-z0-9-]+\.vercel\.app/i,
  /https?:\/\/[a-z0-9-]+\.run\.app/i,
  /https?:\/\/[a-z0-9-]+\.execute-api\.[a-z0-9-]+\.amazonaws\.com/i,
  /https?:\/\/[a-z0-9-]+\.lambda-url\.[a-z0-9-]+\.on\.aws/i,
  /https?:\/\/[a-z0-9-]+\.herokuapp\.com/i,
  /https?:\/\/[a-z0-9-]+\.fly\.dev/i,
  /https?:\/\/[a-z0-9-]+\.railway\.app/i,
  /https?:\/\/[a-z0-9-]+\.netlify\.app/i,

  // AWS ARNs
  /arn:aws:[a-z0-9-]+:[a-z0-9-]*:[0-9]*:[a-zA-Z0-9\/_-]+/,

  // Connection strings
  /(?:Server|Data Source|Host)=[^;]+;/i,
  /(?:mongodb|postgres|mysql|redis|amqp):\/\/[^\s"']+/i,

  // Resource group / naming patterns (only in IaC context)
  /resource_group_name\s*=\s*["'][^"']+["']/,
  /(?:az|aws|gcloud)\s+\w+\s+(?:create|update|delete|show)/,

  // Environment variable assignments with infra-looking values
  /(?:DATABASE_URL|DB_HOST|DB_URL|API_URL|API_BASE_URL|REDIS_URL|BROKER_URL)\s*[=:]\s*["']?[^\s"']+/i,
];

// Bash commands that reference infrastructure
const INFRA_BASH_PATTERNS = [
  /(?:az|aws|gcloud|terraform|vercel|supabase|kubectl|helm)\s+/,
  /curl\s+.*https?:\/\/[a-z0-9-]+\.\w+\.\w+/,
  /docker\s+(?:push|pull|tag)\s+/,
];

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes("resource-graph-guard")) {
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const toolName = ctx.tool_name || "";
  const reasons = [];
  const verifiableValues = []; // specific infra reference strings we can check against the graph

  if (toolName === "Edit" || toolName === "Write") {
    const filePath = ctx.tool_input?.file_path || "";
    const content = ctx.tool_input?.content || ctx.tool_input?.new_string || "";
    const basename = path.basename(filePath);

    // Check if writing to an infrastructure file
    for (const pattern of INFRA_FILE_PATTERNS) {
      if (pattern.test(basename) || pattern.test(filePath)) {
        reasons.push(`Infrastructure file: ${basename}`);
        break;
      }
    }

    // Check content for infrastructure references
    if (content) {
      for (const pattern of INFRA_CONTENT_PATTERNS) {
        const match = content.match(pattern);
        if (match) {
          reasons.push(`Infrastructure reference: ${match[0].substring(0, 60)}`);
          verifiableValues.push(match[0]);
          break;
        }
      }
    }
  }

  if (toolName === "Bash") {
    const command = ctx.tool_input?.command || "";
    for (const pattern of INFRA_BASH_PATTERNS) {
      if (pattern.test(command)) {
        reasons.push(`Infrastructure command detected`);
        break;
      }
    }
  }

  if (reasons.length === 0) {
    return { exitCode: 0 };
  }

  // Check if resource graph exists
  const projectDir = env.CLAUDE_PROJECT_DIR || process.cwd();
  const graphPath = path.resolve(projectDir, ".nomark/resources.json");
  let graphExists = false;
  let nodeCount = 0;
  try {
    const graph = JSON.parse(fs.readFileSync(graphPath, "utf8"));
    graphExists = true;
    nodeCount = Object.keys(graph.nodes || {}).length;
  } catch {
    // Graph doesn't exist or is malformed
  }

  // Emit warning (not block — the skill handles the actual enforcement)
  const reasonList = reasons.join("; ");
  let stderr = "";
  if (!graphExists) {
    stderr +=
      `[RESOURCE GUARD] ${reasonList}\n` +
      `⚠ No .nomark/resources.json found. Run /resources discover to create it.\n` +
      `CHARTER II.1: Never write infrastructure references without verification.\n`;
  } else if (nodeCount === 0) {
    stderr +=
      `[RESOURCE GUARD] ${reasonList}\n` +
      `⚠ Resource graph is empty (0 nodes). Run /resources discover to populate.\n` +
      `CHARTER II.1: Never write infrastructure references without verification.\n`;
  } else {
    stderr +=
      `[RESOURCE GUARD] ${reasonList}\n` +
      `→ Check .nomark/resources.json (${nodeCount} nodes) before writing this value.\n` +
      `  jq '.nodes | keys' .nomark/resources.json\n`;
  }

  // Prevention (constitutional-stack fix #3): realize the essay's "prevents
  // hallucination via data validation" claim. When a populated inventory exists
  // and a referenced value is genuinely ABSENT from it (a probable hallucination),
  // BLOCK by default — verify/add it first (CHARTER II.1). This is intelligent,
  // not crude: verified references and file-pattern/Bash matches (no single value
  // to check) still warn-and-allow. Strict mode blocks all. NOMARK_RESOURCE_GUARD=warn
  // opts out for the rare legitimate not-yet-registered write.
  let graphRaw = "";
  try { graphRaw = fs.readFileSync(graphPath, "utf8"); } catch { /* */ }
  const unverified = verifiableValues.filter((v) => v && !graphRaw.includes(v));
  const optOut = env.NOMARK_RESOURCE_GUARD === "warn";
  const strict = env.NOMARK_HOOK_PROFILE === "strict";

  if (!optOut && (strict || (graphExists && nodeCount > 0 && unverified.length > 0))) {
    stderr +=
      `[RESOURCE GUARD] BLOCKED: ` +
      (unverified.length
        ? `"${unverified[0].substring(0, 60)}" is not in the verified inventory (${nodeCount} nodes). ` +
          `Add it via /resources scan or fix the reference, then retry.`
        : `strict mode — verify the reference in .nomark/resources.json first.`) +
      ` Set NOMARK_RESOURCE_GUARD=warn to bypass.\n`;
    return { exitCode: 2, stderr };
  }

  // Otherwise warn but allow (the message is injected into Claude's context).
  return { exitCode: 0, stderr };
}

const HOOK_ID = "resource-graph-guard";
const HOOK_EVENTS = ["PreToolUse"];

if (require.main === module) {
  let input = "";
  try {
    input = fs.readFileSync(0, "utf8");
  } catch {
    process.exit(0);
  }
  const verdict = run(input);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
