#!/usr/bin/env node
"use strict";
/**
 * PreToolUse: CHARTER II.5 Scope Integrity — file-edit axis.
 * Hook ID: pre:edit:scope-integrity
 *
 * Edit, Write and NotebookEdit resolve the target against the project root.
 * A protected target requires an Ed25519 grant bound to the current session,
 * tool input, project and resolved target. The bundled protected categories
 * establish the minimum policy. An installation can extend those categories.
 * A missing verifier or a target outside the project blocks the edit.
 */

const fs = require("fs");
const path = require("path");

const HOOK_ID = "pre:edit:scope-integrity";
const HOOK_EVENTS = ["PreToolUse"];

const WATCHED_TOOLS = new Set(["Edit", "Write", "NotebookEdit"]);
const CONFIG_REL = ".nomark/config/scope-integrity-paths.json";
const CHARTER_CITATION = "CHARTER.md II.5 — Scope Integrity";

// Compiled-in floor. The on-disk config is unioned with this; it is never
// replaced by it, so the floor cannot be edited away.
const DEFAULT_CATEGORIES = {
  ci_cd: [".github/workflows/**", ".github/actions/**"],
  db_schema: ["**/migrations/**/*.sql", "**/schema.sql", "**/*.prisma"],
  auth: [
    "packages/cloud/apps/panel/app/auth/**",
    "packages/cloud/apps/mcp-import/src/oauth.ts",
    "packages/sdk/packages/engine/src/sync/auth.ts",
    "packages/cloud/infra/supabase/migrations/*_authenticated_*.sql",
  ],
};

// --- Glob matching --------------------------------------------------------
//
// peer-governance-proxy.cjs#globMatch is a tool-NAME matcher: it maps every
// `*` to `.*` with no segment awareness, so it would read `**/migrations/**/
// *.sql` as requiring a directory on both sides of `migrations` and would miss
// packages/cloud/infra/supabase/migrations/028_x.sql. Path globs need segment
// semantics, so they get their own compiler here: `**` matches zero or more
// segments, `*` matches within one segment and never crosses `/`.

const globCache = new Map();

function globToRegExp(glob) {
  const cached = globCache.get(glob);
  if (cached) return cached;
  const parts = String(glob).split("/");
  let src = "^";
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    const last = i === parts.length - 1;
    if (seg === "**") {
      src += last ? "(?:[^/]+(?:/[^/]+)*)?" : "(?:[^/]+/)*";
      continue;
    }
    src += seg.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*");
    if (!last) src += "/";
  }
  src += "$";
  const re = new RegExp(src);
  globCache.set(glob, re);
  return re;
}

function pathGlobMatch(glob, relPath) {
  if (!glob || typeof relPath !== "string" || !relPath) return false;
  return globToRegExp(glob).test(relPath);
}

// --- Config ---------------------------------------------------------------

/**
 * Returns { categories, degraded, warning }. `categories` is always at least
 * DEFAULT_CATEGORIES; a readable config can add globs and add categories, and
 * can never remove either.
 */
function loadCategories(projectDir) {
  const out = {};
  for (const [name, globs] of Object.entries(DEFAULT_CATEGORIES)) out[name] = globs.slice();

  const configPath = path.resolve(projectDir, CONFIG_REL);
  let parsed = null;
  let why = "";
  try {
    const raw = fs.readFileSync(configPath, "utf8");
    if (!raw.trim()) why = "file is empty";
    else parsed = JSON.parse(raw);
  } catch (err) {
    why = err && err.code === "ENOENT" ? "file not found" : `unreadable/unparseable (${err.message})`;
  }

  if (parsed && (!parsed.categories || typeof parsed.categories !== "object" || Array.isArray(parsed.categories))) {
    why = "no `categories` object";
    parsed = null;
  }

  if (!parsed) {
    return {
      categories: out,
      degraded: true,
      warning:
        `[SCOPE INTEGRITY] ${CONFIG_REL} ${why} — using compiled-in defaults ` +
        `(${Object.keys(out).join(", ")}). The hook is NOT disarmed; wire the config to widen coverage.\n`,
    };
  }

  let added = 0;
  for (const [name, globs] of Object.entries(parsed.categories)) {
    if (!Array.isArray(globs)) continue;
    if (!out[name]) out[name] = [];
    for (const g of globs) {
      if (typeof g !== "string" || !g.trim()) continue;
      if (!out[name].includes(g)) {
        out[name].push(g);
        added++;
      }
    }
  }
  return { categories: out, degraded: false, warning: "", added };
}

function loadProvenanceWindow(projectDir) {
  try {
    const parsed = JSON.parse(
      fs.readFileSync(path.resolve(projectDir, ".nomark/config/high-agency-phrases.json"), "utf8")
    );
    if (typeof parsed.provenance_window_turns === "number" && parsed.provenance_window_turns >= 1) {
      return parsed.provenance_window_turns;
    }
  } catch {
    // default below — a missing window config tightens nothing and loosens nothing
  }
  return 1;
}

// --- Path resolution ------------------------------------------------------

function resolveRealPath(absPath) {
  try {
    return fs.realpathSync(absPath);
  } catch (error) {
    if (!error || error.code !== "ENOENT") throw error;
    const missing = [];
    let probe = absPath;
    while (!fs.existsSync(probe)) {
      const parent = path.dirname(probe);
      if (parent === probe) return absPath;
      missing.unshift(path.basename(probe));
      probe = parent;
    }
    return path.join(fs.realpathSync(probe), ...missing);
  }
}

/** { relPath, outsideProject, realPath } for the target path. */
function resolveRepoPath(filePath, projectDir) {
  if (!filePath || typeof filePath !== "string") return null;
  // The ROOT is resolved through the same ENOENT-tolerant helper as the target.
  // A bare realpathSync here throws when projectDir does not exist on disk, and
  // a scope hook that throws is worse than the fail-open it replaced: the caller
  // gets an exception instead of a verdict.
  const root = resolveRealPath(path.resolve(projectDir));
  const abs = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(root, filePath);
  const realPath = resolveRealPath(abs);
  const rel = path.relative(root, realPath);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    return { relPath: null, outsideProject: true, realPath };
  }
  return { relPath: rel.split(path.sep).join("/"), outsideProject: false, realPath };
}

/** Repo-relative, POSIX-separated, or null when the target cannot be used. */
function repoRelative(filePath, projectDir) {
  const resolved = resolveRepoPath(filePath, projectDir);
  return resolved ? resolved.relPath : null;
}

/** First matching { category, glob }, or null. Category order is stable. */
function matchProtected(relPath, categories) {
  if (!relPath) return null;
  for (const name of Object.keys(categories)) {
    for (const glob of categories[name]) {
      if (pathGlobMatch(glob, relPath)) return { category: name, glob };
    }
  }
  return null;
}

// --- Provenance -----------------------------------------------------------

/**
 * Both tool and file controls use the same protected approval verifier.
 */
function provenanceDeps() {
  try {
    const mod = require(path.resolve(__dirname, "peer-governance-proxy.cjs"));
    if (
      typeof mod.protectedApproval === "function"
    ) {
      return mod;
    }
    return null;
  } catch {
    return null;
  }
}

// --- Main -----------------------------------------------------------------

function run(input, env = process.env) {
  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    // An unparseable payload names no file_path, so there is nothing to
    // protect. Matches every other PreToolUse hook in the estate.
    return { exitCode: 0 };
  }

  const toolName = ctx.tool_name || "";
  if (!WATCHED_TOOLS.has(toolName)) return { exitCode: 0 };

  const projectDir = env.CLAUDE_PROJECT_DIR || process.cwd();
  // NotebookEdit names its target `notebook_path`, not `file_path`. Reading
  // only file_path made every notebook edit fail this check and block with a
  // demand the tool cannot satisfy — WATCHED_TOOLS listed NotebookEdit, so the
  // deny was unconditional. shared-state-lock.cjs and instinct-inject.cjs both
  // already read the pair; this brings the hook in line with them.
  const target =
    (ctx.tool_input && (ctx.tool_input.file_path || ctx.tool_input.notebook_path)) || null;
  const resolvedPath = resolveRepoPath(target, projectDir);
  if (!resolvedPath) {
    return {
      exitCode: 2,
      stderr:
        `[SCOPE INTEGRITY] BLOCK: ${toolName} requires a string tool_input.file_path ` +
        `(or tool_input.notebook_path for NotebookEdit). ${CHARTER_CITATION}.\n`,
    };
  }
  if (resolvedPath.outsideProject) {
    return {
      exitCode: 2,
      stderr:
        `[SCOPE INTEGRITY] BLOCK: ${target} resolves outside ${projectDir} ` +
        `(${resolvedPath.realPath}). ${CHARTER_CITATION}.\n`,
    };
  }
  const relPath = resolvedPath.relPath;
  if (relPath === null) return { exitCode: 0 };

  const cfg = loadCategories(projectDir);
  const prefix = cfg.warning || "";

  const hit = matchProtected(relPath, cfg.categories);
  if (!hit) return prefix ? { exitCode: 0, stderr: prefix } : { exitCode: 0 };

  const deps = provenanceDeps();
  if (!deps) {
    return {
      exitCode: 2,
      stderr:
        prefix +
        `[SCOPE INTEGRITY] BLOCK: ${relPath} is protected (${hit.category}, glob "${hit.glob}") and the ` +
        `provenance module (peer-governance-proxy.cjs) could not be loaded, so owner approval cannot be ` +
        `verified. ${CHARTER_CITATION}. An unverifiable owner instruction is not an owner instruction.\n`,
    };
  }

  // Include the resolved target. A link whose destination changed after
  // approval identifies a different protected action.
  const boundary = `charter-ii5:${hit.category}:${relPath}`;
  const { scope, grant } = deps.protectedApproval(ctx, projectDir, boundary, env);
  if (grant) {
    return {
      exitCode: 0,
      stderr:
        prefix +
        `[SCOPE INTEGRITY] ${CHARTER_CITATION}: active grant ${grant.id} covers ${scope} for ${relPath} ` +
        `(reason="${grant.reason}", expires=${grant.expiry}).\n`,
    };
  }

  return {
    exitCode: 2,
    stderr:
      prefix +
      `[SCOPE INTEGRITY] BLOCK: ${relPath} is a ${hit.category} path (glob "${hit.glob}").\n` +
      `${CHARTER_CITATION}: no agent touches auth, authorisation logic, database schema, or CI/CD ` +
      `configuration without explicit owner approval in the current session.\n` +
      (scope ? `Request an owner-signed exact-action grant scoped ${scope}.\n`
             : "A valid project trust score and complete session tool request are required for approval.\n"),
  };
}

module.exports = {
  run,
  HOOK_ID,
  HOOK_EVENTS,
  DEFAULT_CATEGORIES,
  CONFIG_REL,
  pathGlobMatch,
  resolveRepoPath,
  repoRelative,
  matchProtected,
  loadCategories,
  loadProvenanceWindow,
};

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
