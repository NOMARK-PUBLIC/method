#!/usr/bin/env node
"use strict";

/**
 * PostToolUse: Typed-Link On Commit (F-057, US-255).
 * Hook ID: typed-link-on-commit
 *
 * Intent: after a `git commit` that touched .nomark/memory/*.md, run
 *   scripts/typed-link-extractor.cjs and, if it changed graph.json, commit that
 *   change as a follow-up.
 * Failure Mode: fail-open and silent. Any git/extractor error returns exit 0;
 *   a missing graph.json (no traceability graph in this project) is a skip.
 * Validation: scripts/__tests__/typed-link-on-commit.test.cjs.
 * Invariants: never loops. The follow-up commit touches only graph.json, so it
 *   can never match the memory-file trigger. Gated by NOMARK_DISABLED_HOOKS.
 */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const HOOK_ID = "typed-link-on-commit";
const HOOK_EVENTS = ["PostToolUse"];
const MEMORY_RE = /(^|\/)\.nomark\/memory\/[^/]+\.md$/;
const MESSAGE = [
  "chore(graph): extract typed links from memory",
  "",
  "Memory files changed in the previous commit, so typed-link-extractor re-derived typed_links in graph.json.",
  "",
  "Not verified: nothing beyond the extractor run itself.",
].join("\n");

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function git(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").split(/[,\s]+/).includes(HOOK_ID)) return { exitCode: 0 };

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }
  if (ctx.tool_name !== "Bash") return { exitCode: 0 };
  if (!String(ctx.tool_input?.command || "").includes("git commit")) return { exitCode: 0 };

  const projectDir = env.CLAUDE_PROJECT_DIR || process.cwd();
  const graphRel = path.join(".nomark", "graph.json");
  if (!fs.existsSync(path.join(projectDir, graphRel))) return { exitCode: 0 };

  try {
    const changed = git(projectDir, ["diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD"])
      .split("\n")
      .filter(Boolean);
    if (!changed.some((f) => MEMORY_RE.test(f))) return { exitCode: 0 };

    const extractor = path.join(projectDir, "scripts", "typed-link-extractor.cjs");
    if (!fs.existsSync(extractor)) return { exitCode: 0 };
    execFileSync("node", [extractor, "--root", projectDir], { stdio: "ignore" });

    if (!git(projectDir, ["status", "--porcelain", "--", graphRel]).trim()) return { exitCode: 0 };
    git(projectDir, ["add", "--", graphRel]);
    git(projectDir, ["commit", "--only", "-m", MESSAGE, "--", graphRel]);
  } catch {
    return { exitCode: 0 };
  }
  return { exitCode: 0 };
}

if (require.main === module) {
  const verdict = run(readStdin());
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
