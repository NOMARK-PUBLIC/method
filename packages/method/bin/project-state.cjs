// SPDX-FileCopyrightText: 2026 NOMARK
// SPDX-License-Identifier: Apache-2.0
/**
 * Intent: the parts of a governed project the Method owns after first install:
 *   its ignore block, the version stamp, upgrade, and doctor's runtime checks.
 * Failure Mode: upgrade writes only Method-owned files (and missing
 *   configuration), saving any file that differs before replacing it, and skips
 *   a destination that resolves outside the project. Doctor checks never write.
 * Trust Boundary: writes into the caller's project.
 * Validation: node --test scripts/test-packaging.cjs
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const VERSION = require("../package.json").version;
const HARNESS_DIR = path.resolve(__dirname, "..", "harness");

const BEGIN = "# Nomark Method local state (managed by nomark; edits down to the end line are replaced)";
const END = "# End Nomark Method local state";
const IGNORE_ENTRIES = [
  ".nomark/private/",
  ".nomark/runtime/",
  ".nomark/cache/",
  ".nomark/init-backup/",
  ".nomark/locks/",
  ".nomark/kitt/",
  ".nomark/lifecycles/*/instances/",
  ".nomark/memory/",
  ".nomark/metrics/",
  ".nomark/sessions/",
  ".nomark/observations/",
  ".nomark/peers/",
  ".nomark/briefs/",
  ".nomark/mcp-health.json",
  "tasks/instincts/pending/",
  "tasks/instincts/index.json",
];

// Replaced on upgrade. Everything else in the scaffold belongs to the project
// once it exists.
const METHOD_PREFIXES = ["scripts/", "docs/reference/", ".nomark/schemas/", ".nomark/principles/"];
const METHOD_FILES = new Set([
  ".nomark/lifecycles/schema.json",
  ".nomark/lifecycles/manifests/code.yaml",
  ".nomark/lifecycles/manifests/kitt.yaml",
  ".nomark/config/model-allocation.json",
]);
const CATALOG_MAX_AGE_DAYS = 90;

const isMethodOwned = (rel) => METHOD_FILES.has(rel) || METHOD_PREFIXES.some((p) => rel.startsWith(p));

function git(cwd, args) {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  return spawnSync("git", args, { cwd, env, encoding: "utf8" });
}
const inWorkTree = (dir) => git(dir, ["rev-parse", "--is-inside-work-tree"]).stdout?.trim() === "true";

function reconcileIgnore(target) {
  const file = path.join(target, ".gitignore");
  const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const block = [BEGIN, ...IGNORE_ENTRIES, END].join("\n");
  const start = existing.indexOf(BEGIN);
  const stop = start === -1 ? -1 : existing.indexOf(END, start);
  let next;
  if (stop !== -1) next = existing.slice(0, start) + block + existing.slice(stop + END.length);
  else next = `${existing}${existing && !existing.endsWith("\n") ? "\n" : ""}${existing ? "\n" : ""}${block}\n`;
  if (next === existing) return "unchanged";
  fs.writeFileSync(file, next);
  return existing ? "updated" : "created";
}

// The package's own copy runs, never the project's: doctor and upgrade must not
// execute code they found in the target.
function runTelemetryScript(target, args) {
  const script = path.join(HARNESS_DIR, "scripts", "ensure-telemetry-ignored.cjs");
  if (!inWorkTree(target)) return null;
  return spawnSync(process.execPath, [script, ...args], {
    cwd: target, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: target },
  });
}

function ownIgnoreRules(target) {
  console.log(`  .gitignore ${reconcileIgnore(target)}`);
  const result = runTelemetryScript(target, []);
  if (!result) return;
  console.log(result.stdout.replace(/^/gm, "  ").trimEnd());
  if (result.status !== 0) throw new Error(`telemetry ignore step failed: ${result.stderr.trim()}`);
}

function writeStamp(target) {
  const file = path.join(target, ".nomark", "harness-version.json");
  const harness = JSON.parse(fs.readFileSync(path.join(HARNESS_DIR, "version.json"), "utf8")).version;
  let previous = null;
  try { previous = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* first stamp, or unreadable */ }
  if (previous?.package_version === VERSION && previous?.version === harness) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({
    package: "@nomark-ai/method", package_version: VERSION, version: harness, installed_at: new Date().toISOString(),
  }, null, 2)}\n`);
}

function harnessFiles(dir = HARNESS_DIR, prefix = "") {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix + entry.name;
    if (entry.isDirectory()) return harnessFiles(path.join(dir, entry.name), `${rel}/`);
    return entry.isFile() ? [rel] : [];
  });
}

// True when writing to rel would follow a link out of the project.
function escapes(target, rel) {
  const root = fs.realpathSync(target);
  let current = path.join(target, rel);
  for (;;) {
    let stat = null;
    try { stat = fs.lstatSync(current); } catch { /* not created yet */ }
    if (stat) {
      let real;
      try { real = fs.realpathSync(current); } catch { return true; }
      return real !== root && !real.startsWith(root + path.sep);
    }
    current = path.dirname(current);
  }
}

function upgrade(targetArg, jsonOutput) {
  const target = path.resolve(process.cwd(), targetArg);
  if (!fs.existsSync(path.join(target, ".nomark"))) {
    throw new Error(`${target} has no .nomark/ to upgrade. Run nomark init first.`);
  }
  const backupDir = path.join(target, ".nomark", "init-backup", new Date().toISOString().replace(/[:.]/g, "-"));
  const report = { command: "upgrade", version: VERSION, target, added: [], replaced: [], skipped: [], backup: null };
  const log = console.log;
  if (jsonOutput) console.log = () => {};
  try {
    // Ignore rules first, so the backups below are never committable.
    reconcileIgnore(target);
    for (const rel of harnessFiles()) {
      const owned = isMethodOwned(rel);
      if (!owned && !rel.startsWith(".nomark/config/")) continue;
      const src = path.join(HARNESS_DIR, rel);
      const dst = path.join(target, rel);
      const exists = fs.existsSync(dst);
      if (exists && (!owned || fs.readFileSync(src).equals(fs.readFileSync(dst)))) continue;
      if (escapes(target, rel)) { report.skipped.push(rel); continue; }
      if (exists) {
        const saved = path.join(backupDir, rel);
        fs.mkdirSync(path.dirname(saved), { recursive: true });
        fs.copyFileSync(dst, saved);
        report.backup = path.relative(target, backupDir);
      }
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      fs.chmodSync(dst, fs.statSync(src).mode);
      report[exists ? "replaced" : "added"].push(rel);
    }
    ownIgnoreRules(target);
    if (!report.skipped.length) writeStamp(target);
  } finally {
    console.log = log;
  }
  if (jsonOutput) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`\nUpgraded to Nomark Method ${VERSION}: ${report.added.length} added, ${report.replaced.length} replaced.`);
    for (const rel of report.skipped) console.log(`  skipped (resolves outside the project): ${rel}`);
    if (report.backup) console.log(`  Originals saved to ${report.backup}/`);
    console.log("  Update the Claude Code plugin separately: claude plugin update nomark-method@nomark-method-marketplace");
  }
  if (report.skipped.length) process.exitCode = 1;
}

function canRequire(target, name) {
  try { require.resolve(name, { paths: [target] }); return true; } catch { return false; }
}

// Checks beyond the Secure configuration. A project with no scaffold reports
// not_installed rather than failing.
function runtimeChecks(target) {
  const has = (rel) => fs.existsSync(path.join(target, rel));
  const git_ = inWorkTree(target);
  const scaffolded = has("scripts/lifecycle-engine.cjs") || has("scripts/kitt-run.cjs") || has(".nomark/harness-version.json");
  const checks = {};

  if (!scaffolded) checks.lifecycle = { status: "not_installed" };
  else {
    const missing = [
      "scripts/lifecycle-engine.cjs", ".nomark/lifecycles/schema.json",
      ".nomark/lifecycles/manifests/code.yaml", ".nomark/lifecycles/manifests/kitt.yaml",
    ].filter((rel) => !has(rel));
    if (!has("scripts/lib/vendor/validators.cjs")) {
      missing.push(...["ajv/dist/2020", "js-yaml"].filter((name) => !canRequire(target, name)));
    }
    checks.lifecycle = missing.length
      ? { status: "incomplete", reason: `missing: ${missing.join(", ")}` }
      : { status: "ready" };
  }

  if (!has("scripts/kitt-run.cjs")) checks.ndo_sources = { status: "not_installed" };
  else {
    const source = fs.readFileSync(path.join(target, "scripts", "kitt-run.cjs"), "utf8");
    const cited = [...new Set(source.match(/standards\/intelligence-platform\/ontology\/entities\/[a-z-]+\.md/g) || [])];
    const missing = source.includes("ndo-entities.json")
      ? ["scripts/lib/ndo-entities.json"].filter((rel) => !has(rel))
      : cited.filter((rel) => !has(rel));
    checks.ndo_sources = missing.length
      ? { status: "incomplete", reason: `kitt-run rejects its own records, missing: ${missing.join(", ")}` }
      : { status: "ready" };
  }

  if (!git_ || !scaffolded) checks.ignore_rules = { status: "not_applicable" };
  else {
    const open = IGNORE_ENTRIES.filter((entry) => {
      const probe = entry.replace("*", "probe") + (entry.endsWith("/") ? "probe" : "");
      return git(target, ["check-ignore", "-q", "--no-index", "--", probe]).status !== 0;
    });
    const telemetry = runTelemetryScript(target, ["--check"]);
    const problems = [];
    if (open.length) problems.push(`not ignored: ${open.join(", ")}`);
    if (telemetry && telemetry.status !== 0) problems.push("telemetry is tracked or its ignore block is missing");
    checks.ignore_rules = problems.length ? { status: "drift", reason: problems.join("; ") } : { status: "ready" };
  }

  if (!git_) checks.key_material = { status: "not_applicable" };
  else {
    const tracked = git(target, ["ls-files", "-z", "--", ".nomark/private", ".nomark/*.key", ".nomark/*.pem"])
      .stdout.split("\0").filter((f) => f && !f.endsWith("/.gitignore"));
    checks.key_material = tracked.length
      ? { status: "tracked", reason: `tracked by git: ${tracked.join(", ")}. Untrack them and rotate the keys; history still holds them.` }
      : { status: "ready" };
  }

  if (!scaffolded) checks.model_catalog = { status: "not_installed" };
  else {
    try {
      const catalog = JSON.parse(fs.readFileSync(path.join(target, ".nomark", "config", "model-allocation.json"), "utf8"));
      const oldest = Object.values(catalog.models).map((m) => m.verified_at).sort()[0];
      const age = Math.floor((Date.now() - Date.parse(oldest)) / 86400000);
      checks.model_catalog = age > CATALOG_MAX_AGE_DAYS || Number.isNaN(age)
        ? { status: "stale", reason: `oldest model entry verified ${oldest}` }
        : { status: "ready" };
    } catch { checks.model_catalog = { status: "unavailable", reason: ".nomark/config/model-allocation.json is missing or unreadable" }; }
  }
  return checks;
}

// A stale or absent catalog is reported but does not block readiness.
const blocksReadiness = (name, check) =>
  name !== "model_catalog" && !["ready", "not_installed", "not_applicable"].includes(check.status);

module.exports = { IGNORE_ENTRIES, isMethodOwned, reconcileIgnore, ownIgnoreRules, writeStamp, upgrade, runtimeChecks, blocksReadiness };
