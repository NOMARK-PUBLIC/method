#!/usr/bin/env node
/**
 * High-Agency 30-day Provenance Monitor (CHARTER Article XII.2).
 *
 * Reads .nomark/peers/archive/*.jsonl for the last 30 days, filters
 * to records produced by the external-action provenance extension
 * (tool_class === "external-action"). The archive captures decisions; it has
 * no independent inventory of executed effects. Report the observed evidence
 * and its gaps separately. A clean archive alone cannot establish FR-5.
 *
 * Run: `node scripts/high-agency-monitor.cjs [--days N]`
 * Exit 0 on success. Exit 1 only on genuine IO error.
 *
 * NOTE: this script is the canonical legitimate `--high-agency` use
 * case. When invoked from a scheduled trigger
 * (`/schedule create ... --high-agency ...`), the grant is written at
 * trigger create time and re-validated on each fire.
 */
const fs = require("node:fs");
const path = require("node:path");

const PROJECT_DIR = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const ARCHIVE_DIR = path.resolve(PROJECT_DIR, ".nomark/peers/archive");
const METRICS_DIR = path.resolve(PROJECT_DIR, ".nomark/metrics");
const OUTPUT_PATH = path.join(METRICS_DIR, "high-agency-monitor.json");
const SAMPLE_LIMIT_PER_DAY = 10;

function parseArgs(argv) {
  const out = { days: 30 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--days" || a === "-d") {
      const n = parseInt(argv[i + 1], 10);
      if (!Number.isNaN(n) && n > 0) out.days = n;
      i++;
    }
  }
  return out;
}

function dateString(d) {
  return d.toISOString().slice(0, 10);
}

function classifyEntry(entry) {
  if (entry.tool_class !== "external-action") return null;
  if (typeof entry.allowed !== "boolean") return "indeterminate";
  if (!entry.allowed) {
    // Historical flag rows recorded a failed authority check, while the actual
    // deny depended on the active profile. That profile was never recorded.
    return entry.effect_class === "block" || entry.reason === "missing-action-approval"
      ? "denied" : "indeterminate";
  }
  if (entry.reason === "advisory-policy") return "warned";
  if (typeof entry.grant_id === "string" && entry.grant_id.trim()) return "grant_active";
  if (entry.provenance_found === true) return "instruction_present";
  return "unflagged";
}

const emptyCounts = () => ({
  instruction_present: 0, grant_active: 0, denied: 0, warned: 0,
  indeterminate: 0, unflagged: 0, total: 0,
});

function redactSample(entry) {
  // Build a content-free sample for monitoring purposes. Drop everything
  // that could carry user-provided content; keep classification fields.
  return {
    tool: entry.tool || null,
    matched_pattern: entry.matched_pattern || null,
    effect_class: entry.effect_class || null,
    allowed: entry.allowed === true,
    K: entry.K || null,
    ts: entry.ts || null,
  };
}

function rollup(days, archiveDir = ARCHIVE_DIR) {
  const today = new Date();
  const daily = {};
  const total = emptyCounts();
  for (let i = 0; i < days; i++) {
    const date = dateString(new Date(today.getTime() - i * 86400000));
    daily[date] = { ...emptyCounts(), unflagged_samples: [] };
  }

  const coverage = {
    source: "peer_decision_archives",
    independent_effect_coverage: "unverified",
    files_read: 0,
    read_errors: 0,
    malformed_records: 0,
    archive_days_observed: 0,
  };
  const archiveDays = new Set();
  let entries = [];
  try {
    entries = fs.readdirSync(archiveDir);
  } catch {
    coverage.read_errors++;
  }
  for (const fn of entries) {
    const date = fn.slice(0, 10);
    if (!fn.endsWith(".jsonl") || !daily[date]) continue;
    let raw;
    try {
      raw = fs.readFileSync(path.join(archiveDir, fn), "utf8");
      coverage.files_read++;
    } catch {
      coverage.read_errors++;
      continue;
    }
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      let record;
      try {
        record = JSON.parse(line);
        if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error("invalid record");
      } catch {
        coverage.malformed_records++;
        continue;
      }
      const category = classifyEntry(record);
      if (!category) continue;
      archiveDays.add(date);
      daily[date][category]++;
      total[category]++;
      daily[date].total++;
      total.total++;
      if (category === "unflagged" && daily[date].unflagged_samples.length < SAMPLE_LIMIT_PER_DAY) {
        daily[date].unflagged_samples.push(redactSample(record));
      }
    }
  }
  coverage.archive_days_observed = archiveDays.size;
  return { daily, total, coverage };
}

function assess({ total, coverage }) {
  const incomplete = !total.total || total.indeterminate || coverage.read_errors || coverage.malformed_records;
  const status = total.unflagged || total.warned ? "review_required" :
    incomplete ? "insufficient_evidence" : "clean_observed_records";
  return {
    threshold: 0,
    metric: "permitted_without_recorded_authority_in_observed_decisions",
    measured_value: total.total ? total.unflagged + total.warned : null,
    status,
    note: "FR-5 requires reconciliation against an independent inventory of effects for the full measurement window.",
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const result = rollup(args.days);
  const acceptance = assess(result);

  const report = {
    version: "2.0.0",
    feature: "high-agency",
    story: "monitor",
    ts: new Date().toISOString(),
    window_days: args.days,
    daily: result.daily,
    total: result.total,
    coverage: result.coverage,
    acceptance,
    sample_limit_per_day: SAMPLE_LIMIT_PER_DAY,
  };

  fs.mkdirSync(METRICS_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(report, null, 2) + "\n");

  console.log(`window: last ${args.days} days`);
  console.log(`external-action calls: ${result.total.total}`);
  console.log(`  instruction_present: ${result.total.instruction_present}`);
  console.log(`  grant_active:        ${result.total.grant_active}`);
  console.log(`  unflagged:           ${result.total.unflagged}`);
  console.log(`acceptance (FR-5): ${acceptance.status}`);
  console.log(`written: ${OUTPUT_PATH}`);
  process.exit(0);
}

module.exports = { rollup, classifyEntry, dateString, assess };

if (require.main === module) {
  main();
}
