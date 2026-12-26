#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 NOMARK
// SPDX-License-Identifier: Apache-2.0
/**
 * Progress scope — the slice of progress.md that belongs to the checked-out branch.
 *
 * Intent: progress.md stacks one `# Progress — …` section per branch, newest
 * first, each carrying a `**Branch:**` line in its header. A hook that reads the
 * file for "this session's" feature, stories, or outcome must read only the
 * section whose Branch line names the branch that is checked out — otherwise it
 * signs another branch's outcome as its own (the 13/13 DONE record on PR #240).
 * Failure Mode: fails closed to an empty scope. When the file uses the Branch
 * convention and no section names the current branch, or the branch cannot be
 * read (detached HEAD, not a repository, git absent, 5 s timeout), the text is
 * empty and the caller records nothing — never a neighbour's section. A file
 * with no Branch line anywhere is returned whole (legacy single-task layout).
 * Validation: node --test claude-harness/hooks/progress-scope.test.cjs
 * Trust Boundary: progress.md is agent-written prose. Only H1 boundaries and
 * the `**Branch:**` value in a section header (before its first H2/H3) are
 * interpreted; the branch name comes from git, never from the file.
 * Invariants: `text` is whole sections, each cut at its legacy `## Previous
 * Task` marker, otherwise verbatim; `kind` names the rule that produced it.
 * Performance Shape: one `git symbolic-ref` plus one regex pass per call.
 */
const { spawnSync } = require("node:child_process");

const GIT_TIMEOUT_MS = 5000;
const BRANCH_LINE = /\*\*Branch:\*\*\s*`?([^`\s,·]+)/;
const LEGACY_PREVIOUS_TASK = /\n## Previous Task/;

function currentBranch(projectDir) {
  const result = spawnSync("git", ["symbolic-ref", "--short", "HEAD"], {
    cwd: projectDir,
    encoding: "utf8",
    timeout: GIT_TIMEOUT_MS,
  });
  if (result.status !== 0 || typeof result.stdout !== "string") return null;
  const name = result.stdout.trim();
  return name.length > 0 ? name : null;
}

function sectionsOf(progress) {
  return (progress || "").split(/^(?=# )/m).filter((section) => section.length > 0);
}

function branchOf(section) {
  const header = (section || "").split(/\n##/)[0];
  const match = header.match(BRANCH_LINE);
  return match ? match[1] : null;
}

function cutLegacy(section) {
  return section.split(LEGACY_PREVIOUS_TASK)[0];
}

function scopeToBranch(progress, branch) {
  const text = progress || "";
  const sections = sectionsOf(text);
  const branched = sections.filter((section) => branchOf(section) !== null);
  if (branched.length === 0) return { text: cutLegacy(text), kind: "whole", branch };
  if (!branch) return { text: "", kind: "empty", branch };
  const matching = sections.filter((section) => branchOf(section) === branch);
  if (matching.length === 0) return { text: "", kind: "empty", branch };
  return { text: matching.map(cutLegacy).join(""), kind: "branch", branch };
}

module.exports = { branchOf, currentBranch, scopeToBranch, sectionsOf };
