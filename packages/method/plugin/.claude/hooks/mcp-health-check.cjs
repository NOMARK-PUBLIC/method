#!/usr/bin/env node
/**
 * PreToolUse + PostToolUseFailure: MCP health check + auto-reconnect
 * Tracks MCP server health, blocks calls to unhealthy servers, attempts reconnect.
 * Hook ID: mcp-health-check
 */
const { execSync } = require("child_process");
const { existsSync, readFileSync, writeFileSync, mkdirSync } = require("fs");
const path = require("path");

const PROJECT_DIR = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const HEALTH_FILE = path.join(PROJECT_DIR, ".nomark", "mcp-health.json");
const MAX_COOLDOWN = 300; // 5 minutes
const FAILURE_THRESHOLD = 3;

function loadHealth() {
  try {
    if (existsSync(HEALTH_FILE)) {
      return JSON.parse(readFileSync(HEALTH_FILE, "utf8"));
    }
  } catch {}
  return { servers: {} };
}

function saveHealth(health) {
  try {
    const dir = path.dirname(HEALTH_FILE);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(HEALTH_FILE, JSON.stringify(health, null, 2));
  } catch {}
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes("mcp-health-check")) {
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const toolName = ctx.tool_name || "";

  // Only handle MCP tool calls (prefixed with mcp__)
  if (!toolName.startsWith("mcp__")) {
    return { exitCode: 0 };
  }

  // Extract server name: mcp__servername__method → servername
  const parts = toolName.split("__");
  if (parts.length < 3) {
    return { exitCode: 0 };
  }
  const serverName = parts[1];

  const health = loadHealth();
  const server = health.servers[serverName] || {
    healthy: true,
    consecutiveFailures: 0,
    cooldownUntil: 0,
    cooldownSeconds: 5,
  };

  const now = Date.now();
  const hookType = ctx.hook_type || "PreToolUse";
  let stderr = "";

  if (hookType === "PostToolUseFailure" || (ctx.tool_error && ctx.tool_error !== "")) {
    // Record failure
    server.consecutiveFailures += 1;
    server.lastFailure = now;

    if (server.consecutiveFailures >= FAILURE_THRESHOLD) {
      server.healthy = false;
      server.cooldownSeconds = Math.min(server.cooldownSeconds * 2, MAX_COOLDOWN);
      server.cooldownUntil = now + server.cooldownSeconds * 1000;

      stderr += `[MCP] ${serverName} unhealthy (${server.consecutiveFailures} failures) — pausing calls for ${server.cooldownSeconds}s\n`;
    }

    health.servers[serverName] = server;
    saveHealth(health);
    return { exitCode: 0, stderr };
  }

  // PreToolUse: check if server is healthy
  if (!server.healthy) {
    if (now < server.cooldownUntil) {
      const remaining = Math.ceil((server.cooldownUntil - now) / 1000);
      stderr += `[MCP] ${serverName} is unhealthy — cooldown ${remaining}s remaining. Blocking call.\n`;
      return { exitCode: 2, stderr };
    }

    // Cooldown expired — allow one probe call
    server.healthy = true;
    server.consecutiveFailures = 0;
    server.cooldownSeconds = 5;
    health.servers[serverName] = server;
    saveHealth(health);

    stderr += `[MCP] ${serverName} cooldown expired — retrying.\n`;
  }

  // Record success (reset failure counter)
  if (hookType === "PostToolUse" && !ctx.tool_error) {
    server.healthy = true;
    server.consecutiveFailures = 0;
    server.cooldownSeconds = 5;
    health.servers[serverName] = server;
    saveHealth(health);
  }

  return { exitCode: 0, stderr };
}

const HOOK_ID = "mcp-health-check";
const HOOK_EVENTS = ["PreToolUse", "PostToolUse"];

if (require.main === module) {
  let input = "";
  try {
    input = readFileSync(0, "utf8");
  } catch {
    process.exit(0);
  }
  const verdict = run(input);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
