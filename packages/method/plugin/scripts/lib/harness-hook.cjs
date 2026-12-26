"use strict";

/**
 * Resolve a claude-harness hook from a script, across every tree the script ships into.
 *
 * Intent
 *   A script under scripts/ that reuses a hook's exported matcher must find it in
 *   the monorepo (claude-harness/hooks/) AND in the built plugin, which flattens
 *   that directory to .claude/hooks/. One hard-coded relative path works in one
 *   tree and dies with MODULE_NOT_FOUND in the other.
 *
 * Failure Mode
 *   Returns null when no layout carries the hook, so the caller can fail in its
 *   own idiom rather than leaking a stack trace. It never throws and never exits.
 *
 * Validation
 *   scripts/__tests__/harness-hook.test.cjs pins both layouts and the miss.
 *   check-install-parity's load probe is the end-to-end guard: it loads every
 *   shipped script in each built bundle, which is what caught verify-brief.cjs
 *   and check-pr-attribution.cjs shipping with an unresolvable require.
 *
 * Invariants
 *   LAYOUTS is ordered monorepo-first so a developer checkout never accidentally
 *   resolves against a stale built bundle sitting in the same tree.
 */

const fs = require("fs");
const path = require("path");

const LAYOUTS = [
  ["claude-harness", "hooks"],
  [".claude", "hooks"],
];

/** Absolute path to `name` under the first layout that has it, or null. */
function resolveHarnessHook(scriptDir, name) {
  for (const segments of LAYOUTS) {
    const candidate = path.resolve(scriptDir, "..", ...segments, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/** Human-readable list of the layouts tried, for a caller's error message. */
function layoutsTried() {
  return LAYOUTS.map((segments) => segments.join("/")).join(" and ");
}

module.exports = { resolveHarnessHook, layoutsTried, LAYOUTS };
