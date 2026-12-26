#!/usr/bin/env node
/**
 * verify-brief.cjs — LES-002 gate for FILE-BORNE briefs.
 *
 * allocation-guard.cjs gates briefs that pass through the Agent/Workflow tool.
 * Briefs that arrive as files never touch that path:
 *   - /intake        → .nomark/briefs/*.json | *.md
 *   - relay          → relay-brief-writer.cjs output
 *   - portfolio      → work-queue/{repo}/*
 * Those are exactly the autonomous, unattended pickups — the case where nobody
 * is watching the brief get authored. This is their gate.
 *
 * Shares its checks with the hook via claude-harness/hooks/brief-assertions.cjs,
 * so the two enforcement points can never drift apart.
 *
 * Usage:
 *   node scripts/verify-brief.cjs <file> [<file>...]
 *   node scripts/verify-brief.cjs --dir .nomark/briefs
 *   node scripts/verify-brief.cjs --pending          # all default brief sources
 *   node scripts/verify-brief.cjs --text "<brief>"   # check a literal string
 *   [--json]                                          # machine-readable report
 *
 * Exit: 0 = clean · 1 = violations found · 2 = usage / IO error.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const REPO_ROOT = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const { resolveHarnessHook, layoutsTried } = require("./lib/harness-hook.cjs");

function resolveBriefAssertions() {
  const hit = resolveHarnessHook(__dirname, "brief-assertions.cjs");
  if (hit) return hit;
  fail(2, `cannot locate brief-assertions.cjs from ${__dirname} — looked under ${layoutsTried()}`);
}

const { scanBriefAssertions } = require(resolveBriefAssertions());

const DEFAULT_SOURCES = [".nomark/briefs"];
const BRIEF_EXT = new Set([".md", ".json", ".txt"]);

function fail(code, message) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

function parseArgs(argv) {
  const args = { files: [], dirs: [], json: false, pending: false, text: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--json") args.json = true;
    else if (a === "--pending") args.pending = true;
    else if (a === "--dir") args.dirs.push(argv[++i]);
    else if (a === "--text") args.text = argv[++i];
    else if (a.startsWith("--")) fail(2, `unknown flag: ${a}`);
    else args.files.push(a);
  }
  return args;
}

function collectFromDir(dir) {
  const abs = path.resolve(REPO_ROOT, dir);
  if (!fs.existsSync(abs)) return [];
  let entries;
  try {
    entries = fs.readdirSync(abs, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isFile() && BRIEF_EXT.has(path.extname(e.name)))
    .map((e) => path.join(abs, e.name));
}

// A brief's prose is what asserts repo facts. For JSON briefs, concatenate the
// string leaves rather than scanning the raw source, so structural punctuation
// cannot produce spurious path tokens.
function briefText(file) {
  const raw = fs.readFileSync(file, "utf8");
  if (path.extname(file) !== ".json") return raw;
  try {
    const strings = [];
    const walk = (v) => {
      if (typeof v === "string") strings.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(JSON.parse(raw));
    return strings.join("\n");
  } catch {
    return raw; // unparseable JSON — scan it as prose rather than skip it
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  const targets = [];
  if (args.pending) for (const d of DEFAULT_SOURCES) targets.push(...collectFromDir(d));
  for (const d of args.dirs) targets.push(...collectFromDir(d));
  for (const f of args.files) targets.push(path.resolve(REPO_ROOT, f));

  const report = { checked: 0, clean: 0, violations: [] };

  if (args.text !== null) {
    report.checked += 1;
    const v = scanBriefAssertions(args.text, REPO_ROOT);
    if (v.length) report.violations.push({ source: "--text", findings: v });
    else report.clean += 1;
  }

  for (const file of targets) {
    if (!fs.existsSync(file)) fail(2, `no such brief: ${file}`);
    report.checked += 1;
    let v;
    try {
      v = scanBriefAssertions(briefText(file), REPO_ROOT);
    } catch (err) {
      fail(2, `cannot read ${file}: ${err.message}`);
    }
    if (v.length) report.violations.push({ source: path.relative(REPO_ROOT, file), findings: v });
    else report.clean += 1;
  }

  if (report.checked === 0) {
    // No pending briefs is a normal, clean state — not an error.
    if (args.pending) {
      if (args.json) process.stdout.write(`${JSON.stringify({ ...report, verdict: "PASS" })}\n`);
      else process.stdout.write("verify-brief: no pending briefs\n");
      process.exit(0);
    }
    fail(2, "usage: verify-brief.cjs <file>... | --dir <dir> | --pending | --text <brief> [--json]");
  }

  const verdict = report.violations.length > 0 ? "BLOCK" : "PASS";

  if (args.json) {
    process.stdout.write(`${JSON.stringify({ ...report, verdict })}\n`);
  } else if (verdict === "PASS") {
    process.stdout.write(`verify-brief: PASS — ${report.clean}/${report.checked} brief(s) clean\n`);
  } else {
    for (const entry of report.violations) {
      process.stderr.write(`\n${entry.source}\n`);
      for (const f of entry.findings) process.stderr.write(`  ${f.rule}: ${f.message}\n`);
    }
    process.stderr.write(
      "\nverify-brief: BLOCK — resolve every asserted repo fact by command and paste the " +
        "output into the brief before handing off (LES-002).\n"
    );
  }
  process.exit(verdict === "BLOCK" ? 1 : 0);
}

if (require.main === module) main();

module.exports = { briefText, collectFromDir };
