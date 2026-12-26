#!/usr/bin/env node
/**
 * PreCompact: Guard against compaction during active implementation.
 *
 * CLAUDE.md's Compaction Protocol says "NEVER compact mid-implementation" —
 * compaction there loses variable names, file paths and partial state. Auto-compact
 * (CLAUDE_AUTOCOMPACT_PCT_OVERRIDE) can fire regardless of that protocol. This hook
 * surfaces the protocol at the moment it matters and points at the checkpoint/relay
 * path instead.
 *
 * WARN by default. Under NOMARK_HOOK_PROFILE=strict it exits 2 for *auto* compaction
 * with an IN PROGRESS story (best-effort block; manual compaction is always allowed
 * since the operator asked for it).
 *
 * Note: PreCompact blocking is version-dependent in Claude Code; the durable value
 * here is the surfaced warning and the checkpoint reminder.
 *
 * Hook ID: pre-compact-guard
 */
const fs = require("fs");
const path = require("path");

function findInProgressStory(progressPath) {
  let text = "";
  try {
    text = fs.readFileSync(progressPath, "utf8");
  } catch {
    return null;
  }
  const lines = text.split("\n");
  let heading = null;
  for (const line of lines) {
    const h = line.match(/^#{2,4}\s+((?:STORY|US|NOM)-[\w.-]+.*)$/);
    if (h) {
      heading = h[1].trim();
      continue;
    }
    if (/\*\*Status:\*\*\s*IN[\s_-]?PROGRESS/i.test(line) || /^\s*Status:\s*IN[\s_-]?PROGRESS/i.test(line)) {
      return heading || "(unnamed story)";
    }
  }
  return null;
}

function readStdin() {
  // fd 0 is portable across shell pipes and spawned pipes; /dev/stdin can throw
  // ENXIO under some spawn configurations, so fall back to it only second.
  try {
    return fs.readFileSync(0, "utf8");
  } catch {}
  try {
    return fs.readFileSync("/dev/stdin", "utf8");
  } catch {}
  return "";
}

function main() {
  if ((process.env.NOMARK_DISABLED_HOOKS || "").includes("pre-compact-guard")) {
    process.exit(0);
  }

  let ctx;
  try {
    ctx = JSON.parse(readStdin());
  } catch {
    process.exit(0);
  }

  const trigger = ctx.trigger || "auto"; // "auto" | "manual"
  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const progressPath = path.join(projectDir, "progress.md");

  const story = findInProgressStory(progressPath);
  if (!story) {
    process.exit(0);
  }

  process.stderr.write(
    `[PRE-COMPACT] ${trigger} compaction requested while ${story} is IN PROGRESS.\n`
  );
  process.stderr.write(
    "[PRE-COMPACT] Compaction protocol: do not compact mid-implementation — it drops file paths and partial state. " +
      "Checkpoint first: /memory save, dump the story's exact state to progress.md, then prefer /relay over a blind compact.\n"
  );

  if (trigger === "auto" && process.env.NOMARK_HOOK_PROFILE === "strict") {
    process.stderr.write("[PRE-COMPACT] Blocking auto-compaction (strict profile). Checkpoint, then compact or relay deliberately.\n");
    process.exit(2);
  }
}

main();
