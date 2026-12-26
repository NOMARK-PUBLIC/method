#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 NOMARK
// SPDX-License-Identifier: Apache-2.0
/**
 * Intent: reject unsigned direct policy edits and known indirect mutation commands.
 * Failure mode: unverifiable mutation input denies (exit 2), including under minimal profile.
 * Trust boundary: defence in depth; not an arbitrary-shell parser or OS sandbox.
 * Validation: node --test scripts/__tests__/method-evolution-writes.test.cjs
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const S = require("../../scripts/lib/method-evolution-store.cjs");
const HOOK_ID = "method-evolution-guard";
const HOOK_EVENTS = ["PreToolUse"];
function run(raw, env = process.env) {
  try {
    const ctx = JSON.parse(raw);
    const tool = ctx.tool_name;
    if (tool === "Bash") {
      const command = ctx.tool_input?.command;
      if (typeof command !== "string") throw new Error("missing Bash command");
      if ((/\b(?:convert-packs|skill-body-split)\.cjs\b/.test(command) && !/--(?:check|dry-run)\b/.test(command)) ||
          (/\bregistry-check\.cjs\b/.test(command) && !/--check\b/.test(command)) ||
          (/\ballocate\.cjs\b/.test(command) && /--(?:apply|write)\b/.test(command)) ||
          (/\bskill-(?:patch|eval-gate)\.cjs\b/.test(command) && /--(?:keep|in-place)\b/.test(command)))
        throw new Error("legacy mutation gateway requires a signed Method amendment; use method-evolution.cjs");
      return { exitCode: 0 };
    }
    if (!["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(tool)) return { exitCode: 0 };
    const input = ctx.tool_input || {};
    const name = input.file_path || input.notebook_path;
    if (typeof name !== "string" || !name) throw new Error("missing mutation path");
    const cwd = ctx.cwd || env.CLAUDE_PROJECT_DIR || process.cwd();
    const root = S.rootAt(cwd);
    const rel = path.relative(root, path.resolve(cwd, name)).split(path.sep).join("/");
    const target = S.safePath(root, rel, true);
    const canonical = S.canonicalTarget(root, rel, true);
    if (!S.isProtected(canonical)) return { exitCode: 0 };
    if (tool === "NotebookEdit") throw new Error("notebook policy edits require an exact-byte amendment");
    const before = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
    let after = before;
    if (tool === "Write") {
      if (typeof input.content !== "string") throw new Error("missing write contents");
      after = input.content;
    } else {
      const edits = tool === "MultiEdit" ? input.edits : [input];
      if (!Array.isArray(edits) || !edits.length || edits.length > 50) throw new Error("invalid edit list");
      for (const e of edits) {
        if (typeof e.old_string !== "string" || !e.old_string || typeof e.new_string !== "string") throw new Error("invalid edit");
        const parts = after.split(e.old_string);
        if (parts.length < 2 || (!e.replace_all && parts.length !== 2)) throw new Error("ambiguous or missing edit anchor");
        after = parts.join(e.new_string);
      }
    }
    S.requireAmendment(root, canonical, before, after, env);
    return { exitCode: 0 };
  } catch (e) { return { exitCode: 2, stderr: `[${HOOK_ID}] BLOCKED: ${e.message}\n` }; }
}
if (require.main === module) {
  const v = run(fs.readFileSync(0, "utf8")); if (v.stderr) process.stderr.write(v.stderr); process.exitCode = v.exitCode;
}
module.exports = { run, HOOK_ID, HOOK_EVENTS };
