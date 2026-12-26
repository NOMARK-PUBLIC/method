#!/usr/bin/env node
/**
 * High-Agency Lint FP-Check (CHARTER Article XII).
 *
 * Walks .claude/skills/, .claude/commands/, .claude/agents/ and runs
 * the high-agency-gate logic in dry-run mode against each file's
 * current content. Reports flagged phrases per file, plus aggregate
 * counts. Output: .nomark/metrics/high-agency-lint-fp.json with
 * timestamp + git SHA.
 *
 * The owner subsequently classifies each flag as TP (true positive)
 * or FP (false positive); marks go to
 * .nomark/metrics/high-agency-lint-fp-review.json. Acceptance metric:
 * FP / (FP + TP) < 0.05.
 *
 * For the initial run on the audited zero-match corpus, expected
 * output is TP = 0, FP = 0 → "vacuously pass" (0/0).
 *
 * Run: `node scripts/high-agency-lint-fp-check.cjs`
 * Exit 0 on success regardless of findings (this is a measurement,
 * not an enforcement). Use exit 1 only for genuine errors (missing
 * gate module, IO failure).
 */
const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");

const PROJECT_DIR = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const GATE_PATH = path.resolve(PROJECT_DIR, ".claude/hooks/high-agency-gate.cjs");
const METRICS_DIR = path.resolve(PROJECT_DIR, ".nomark/metrics");
const OUTPUT_PATH = path.join(METRICS_DIR, "high-agency-lint-fp.json");

const SCAN_DIRS = [
  ".claude/skills",
  ".claude/commands",
  ".claude/agents",
];

function walk(dir, acc) {
  const abs = path.resolve(PROJECT_DIR, dir);
  if (!fs.existsSync(abs)) return acc;
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const full = path.join(abs, entry.name);
    const rel = path.relative(PROJECT_DIR, full);
    if (entry.isDirectory()) {
      walk(rel, acc);
    } else if (entry.isFile()) {
      // Skip test files / tmp / node_modules artefacts
      if (rel.includes("__tests__")) continue;
      if (rel.endsWith(".lock") || rel.endsWith(".tmp")) continue;
      acc.push(rel);
    }
  }
  return acc;
}

function getGitSha() {
  try {
    return execSync("git rev-parse HEAD", { cwd: PROJECT_DIR, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

function main() {
  if (!fs.existsSync(GATE_PATH)) {
    console.error(`high-agency-gate.cjs not found at ${GATE_PATH}`);
    process.exit(1);
  }

  // Import gate internals (the high-agency phrase gate exports them).
  const gate = require(GATE_PATH);
  const cfg = gate.loadConfig(PROJECT_DIR);

  const files = [];
  for (const d of SCAN_DIRS) walk(d, files);

  const flagged = [];
  let scanned = 0;
  let phraseHits = 0;

  for (const rel of files) {
    let content;
    try {
      content = fs.readFileSync(path.resolve(PROJECT_DIR, rel), "utf8");
    } catch {
      continue;
    }
    scanned++;

    // Allowlist check (mirrors gate behaviour)
    if (gate.isAllowlisted(rel, cfg.allowlist)) {
      continue;
    }

    const hits = gate.findPhraseMatches(content, cfg.phrases, cfg.caseInsensitive);
    if (hits.length === 0) continue;

    // Check for an active marker — same as the gate
    const marker = gate.parseMarker(content);
    const now = new Date().toISOString();
    const markerActive = gate.markerIsActive(marker, now);

    for (const h of hits) {
      phraseHits++;
      // Find line number for the hit
      const before = content.slice(0, h.index);
      const line = before.split("\n").length;
      const lineStart = before.lastIndexOf("\n") + 1;
      const lineEnd = content.indexOf("\n", h.index);
      const lineText = content.slice(lineStart, lineEnd === -1 ? content.length : lineEnd);

      flagged.push({
        file: rel,
        phrase: h.phrase,
        line,
        line_text: lineText.trim().slice(0, 200),
        marker_active: markerActive,
        marker: marker || null,
        // initial classification: unknown until owner reviews
        review: "unreviewed",
      });
    }
  }

  const fpRate = phraseHits === 0 ? null : 0; // vacuously zero until owner reviews
  const report = {
    version: "1.0.0",
    feature: "high-agency",
    story: "lint-fp-check",
    ts: new Date().toISOString(),
    git_sha: getGitSha(),
    scanned_dirs: SCAN_DIRS,
    scanned_files: scanned,
    phrase_hits: phraseHits,
    flagged,
    fp_rate: fpRate,
    fp_rate_note:
      phraseHits === 0
        ? "Vacuously zero — corpus contains zero matches against the gated phrase set. FP rate cannot be computed until at least one phrase appears."
        : "Run owner FP review to classify each hit as TP or FP; rate = FP / (FP+TP).",
    acceptance_threshold: 0.05,
    acceptance_status: phraseHits === 0 ? "vacuous_pass" : "review_required",
  };

  fs.mkdirSync(METRICS_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(report, null, 2) + "\n");

  console.log(`scanned ${scanned} files across ${SCAN_DIRS.length} directories`);
  console.log(`phrase hits: ${phraseHits}`);
  if (phraseHits === 0) {
    console.log(`acceptance: VACUOUS PASS (zero matches; nothing to review)`);
  } else {
    console.log(`acceptance: REVIEW REQUIRED — see ${OUTPUT_PATH}`);
  }
  console.log(`written: ${OUTPUT_PATH}`);
  process.exit(0);
}

module.exports = { walk, main };

if (require.main === module) {
  main();
}
