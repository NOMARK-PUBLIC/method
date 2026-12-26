#!/usr/bin/env node
/**
 * PostToolUse: Relay Notifier
 * Fires after Write tool calls that create continuation briefs
 * (.nomark/briefs/relay-*.json). Reads relay metadata, applies
 * notification tier rules, writes relay log entries.
 *
 * Tier 1 (Slack DM) and Tier 2 (Linear comment) notifications
 * are emitted as stderr instructions for the agent to act on —
 * hooks cannot call MCP tools directly, so the agent picks up
 * the notification request on next exchange.
 *
 * Hook ID: relay-notifier
 * Part of F-026 — Session Relay
 */
const fs = require("fs");
const path = require("path");

const ROOT = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const CONFIG_PATH = path.join(ROOT, ".nomark", "config.json");
const RELAY_LOG_PATH = path.join(ROOT, ".nomark", "metrics", "relay-log.jsonl");
const ADOPTION_LOG_PATH = path.join(ROOT, ".nomark", "metrics", "canvas-adoption.jsonl");

const HOOK_ID = "relay-notifier";
const HOOK_EVENTS = ["PostToolUse"];

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) {
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const toolName = ctx.tool_name || "";
  if (toolName !== "Write" && toolName !== "write") {
    return { exitCode: 0 };
  }

  const toolInput = ctx.tool_input || {};
  const filePath = toolInput.file_path || toolInput.path || "";

  if (!filePath.includes(".nomark/briefs/relay-") || !filePath.endsWith(".json")) {
    return { exitCode: 0 };
  }

  let stderr = "";

  let brief;
  try {
    brief = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    stderr += `[RELAY] Could not read continuation brief: ${filePath}\n`;
    return { exitCode: 0, stderr };
  }

  if (!brief.relay || brief.version !== "2.0") {
    return { exitCode: 0 };
  }

  const relay = brief.relay;
  const resume = brief.resume || {};
  const remainingCount = (resume.remaining_stories || []).length;
  const inProgressStory = resume.in_progress_story
    ? resume.in_progress_story.id
    : "between stories";

  // F-072 US-006 — adoption telemetry: a brief carrying a non-null canvas_ref
  // was "offered" a canvas. Paired at read time with canvas_read (canvas-emit.cjs
  // --read) to make dead-weight offer/read ratio computable (obj-10).
  if (resume.canvas_ref) {
    try {
      const dir = path.dirname(ADOPTION_LOG_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(
        ADOPTION_LOG_PATH,
        JSON.stringify({
          event: "canvas_offered",
          brief: brief.id || "unknown",
          ref: resume.canvas_ref,
          ts: new Date().toISOString(),
        }) + "\n",
      );
    } catch (e) {
      process.stderr.write(`[RELAY] Could not write canvas adoption log: ${e.message}\n`);
    }
  }

  let config;
  try {
    config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  } catch {
    config = { notifications: { rules: { tier_1: [], tier_2: [], tier_3: [] } } };
  }

  const tier1Rules = config.notifications?.rules?.tier_1 || [];
  const notifications = [];

  if (relay.depth >= (relay.max_depth || 5)) {
    if (tier1Rules.includes("relay_depth_cap_hit")) {
      notifications.push({
        tier: 1,
        event: "relay_depth_cap_hit",
        message: `Relay depth ${relay.depth} hit max ${relay.max_depth}. ${remainingCount} stories remaining. Manual resume needed.`
      });
    }
  }

  if (relay.enforcer_verdict === "rejected") {
    if (tier1Rules.includes("enforcer_rejection")) {
      notifications.push({
        tier: 1,
        event: "enforcer_rejection",
        message: `Enforcer rejected relay at depth ${relay.depth}. Reason: ${relay.enforcer_notes || "not specified"}. Successor will NOT start.`
      });
    }
  }

  const logEntry = {
    ts: new Date().toISOString(),
    brief_id: brief.id || "unknown",
    relay_depth: relay.depth,
    max_depth: relay.max_depth,
    trust_at_relay: relay.trust_at_relay,
    mechanism: relay.preferred_mechanism,
    remaining_stories: remainingCount,
    in_progress: inProgressStory,
    enforcer_verdict: relay.enforcer_verdict || "pending",
    feature: brief.context?.feature_ref || "unknown",
    notifications_emitted: notifications.length
  };

  try {
    const dir = path.dirname(RELAY_LOG_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.appendFileSync(RELAY_LOG_PATH, JSON.stringify(logEntry) + "\n");
  } catch (e) {
    stderr += `[RELAY] Could not write relay log: ${e.message}\n`;
  }

  const depth = relay.depth;
  const mechanism = relay.preferred_mechanism || "unknown";
  const trust = relay.trust_at_relay != null ? relay.trust_at_relay.toFixed(2) : "?";

  stderr +=
    `[RELAY] Continuation brief written: depth=${depth}, mechanism=${mechanism}, ` +
    `trust=${trust}, remaining=${remainingCount}, story=${inProgressStory}\n`;

  for (const n of notifications) {
    stderr += `[RELAY] TIER ${n.tier} NOTIFICATION: ${n.event} — ${n.message}\n`;
  }

  if (notifications.length === 0) {
    stderr += `[RELAY] Tier 3 (dashboard only) — relay logged to relay-log.jsonl\n`;
  }

  return { exitCode: 0, stderr };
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
