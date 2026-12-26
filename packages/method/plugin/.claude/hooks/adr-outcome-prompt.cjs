#!/usr/bin/env node
/**
 * PreToolUse: ADR Outcome Auto-Prompt
 * At session start (first Read of CLAUDE.md or SOLUTION.md), scans docs/adr/
 * for ADRs accepted 90+ days ago without an outcome recorded.
 * Reminds the agent to prompt the owner for outcome capture.
 *
 * Dismissals are tracked in .nomark/adr-prompt-state.json.
 * Dismissed ADRs re-prompt after 30 days.
 *
 * Hook ID: adr-outcome-prompt
 */
const fs = require("fs");
const path = require("path");

const PROMPT_AGE_DAYS = 90;
const DISMISS_COOLDOWN_DAYS = 30;

function parseFrontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
  const fm = {};
  for (const line of match[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx > 0) {
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
      fm[key] = val;
    }
  }
  return fm;
}

function daysBetween(dateStr, now) {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return -1;
  return Math.floor((now - d) / (1000 * 60 * 60 * 24));
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes("adr-outcome-prompt")) {
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  // Only fire on Read tool for session-start files
  if (ctx.tool_name !== "Read") return { exitCode: 0 };
  const filePath = ctx.tool_input?.file_path || "";
  if (!filePath.includes("CLAUDE.md") && !filePath.includes("SOLUTION.md")) {
    return { exitCode: 0 };
  }

  const projectDir = env.CLAUDE_PROJECT_DIR || process.cwd();
  const adrDir = path.join(projectDir, "docs", "adr");

  if (!fs.existsSync(adrDir)) return { exitCode: 0 };

  const now = new Date();
  const statePath = path.join(projectDir, ".nomark", "adr-prompt-state.json");
  let state = {};
  try {
    state = JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    // No state file yet
  }

  const overdue = [];

  for (const file of fs.readdirSync(adrDir)) {
    if (!file.endsWith(".md") || file === "ADR-TEMPLATE.md") continue;
    const content = fs.readFileSync(path.join(adrDir, file), "utf8");
    const fm = parseFrontmatter(content);
    if (!fm) continue;

    // Skip if already has outcome recorded
    if (fm.outcome && fm.outcome !== "pending" && !fm.outcome.includes("|")) continue;

    // Skip if not accepted
    if (!fm.status || !fm.status.includes("accepted")) continue;

    const age = daysBetween(fm.date, now);
    if (age < PROMPT_AGE_DAYS) continue;

    // Check dismiss state
    const dismissal = state[fm.id];
    if (dismissal) {
      const dismissAge = daysBetween(dismissal.dismissed_at, now);
      if (dismissAge < DISMISS_COOLDOWN_DAYS) continue;
    }

    overdue.push({
      id: fm.id || file.replace(".md", ""),
      title: fm.title || file,
      age,
      file,
    });
  }

  if (overdue.length === 0) return { exitCode: 0 };

  // Output reminder for the agent
  const lines = [
    "[ADR OUTCOME REMINDER] The following ADRs have been accepted for 90+ days without an outcome recorded:",
    "",
  ];
  for (const adr of overdue) {
    lines.push(`  ${adr.id}: ${adr.title} (${adr.age} days old) — docs/adr/${adr.file}`);
  }
  lines.push("");
  lines.push("Prompt the owner: \"What was the outcome? (success/partial/failure/reverted)\"");
  lines.push("On response: update ADR frontmatter, create architecture lesson (docs/arch-lessons/), update graph.");
  lines.push("Owner can dismiss — record in .nomark/adr-prompt-state.json, re-prompt after 30 days.");

  return { exitCode: 0, stderr: lines.join("\n") + "\n" };
}

const HOOK_ID = "adr-outcome-prompt";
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
