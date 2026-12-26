// SPDX-FileCopyrightText: 2026 NOMARK
// SPDX-License-Identifier: Apache-2.0
/**
 * Intent: make the directory that is about to receive key material ignored by
 *   git before the key is written.
 * Failure Mode: throws when git would still track the key (already tracked, or
 *   re-included), so the caller never writes it. Outside a git work tree there
 *   is nothing to commit to; the ignore file is still written.
 * Validation: node --test scripts/__tests__/private-dir.test.cjs
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function git(cwd, args) {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  return spawnSync("git", args, { cwd, env, encoding: "utf8" });
}

// Only a directory that exists to hold secrets gets an ignore-all file; anywhere
// else one would hide the project's own files.
function ensureKeyPathIgnored(keyPath) {
  const dir = path.dirname(path.resolve(keyPath));
  fs.mkdirSync(dir, { recursive: true });
  const inside = git(dir, ["rev-parse", "--is-inside-work-tree"]);
  if (inside.status !== 0 || inside.stdout.trim() !== "true") {
    writeIgnore(dir);
    return;
  }
  const name = path.basename(keyPath);
  if (git(dir, ["ls-files", "--error-unmatch", "--", name]).status === 0) {
    throw new Error(`refusing to use key material that git tracks: ${keyPath} (untrack it and rotate the key)`);
  }
  if (git(dir, ["check-ignore", "-q", "--", name]).status === 0) return;
  writeIgnore(dir);
  if (git(dir, ["check-ignore", "-q", "--", name]).status !== 0) {
    throw new Error(`refusing to write key material git does not ignore: ${keyPath}`);
  }
}

// A directory's own ignore file outranks every rule above it, and leaves the
// project's .gitignore untouched.
function writeIgnore(dir) {
  if (path.basename(dir) !== "private") return;
  const file = path.join(dir, ".gitignore");
  const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\r?\n/) : [];
  if (lines.at(-1) === "*" || lines.filter(Boolean).at(-1) === "*") return;
  fs.appendFileSync(file, `${lines.length && lines.at(-1) !== "" ? "\n" : ""}*\n`);
}

module.exports = { ensureKeyPathIgnored };
