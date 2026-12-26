#!/usr/bin/env node
/**
 * SessionEnd: persist this session's exact token usage and priced cost.
 *
 * REWORK-INSTRUMENTATION.md defines the success metric as
 * `rework_output_tokens / total_output_tokens` and then records that it cannot be
 * computed — `output_tokens` and `cost_usd` are null on every allocation outcome,
 * and `.nomark/metrics/costs.jsonl` does not exist. The data was always present:
 * a session transcript carries a per-message `usage` block, and this hook already
 * receives `transcript_path`.
 *
 * This is the producer. `scripts/session-cost.cjs` does the reading and pricing;
 * this hook only supplies the transcript path and stays out of the way.
 *
 * FAIL-SOFT: a session must never fail to end because telemetry could not be
 * written. Every error path returns exit 0. The cost record is evidence, and
 * missing evidence is honest; a wedged session is not.
 *
 * Hook ID: session-cost-emit
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const HOOK_ID = "session-cost-emit";
const HOOK_EVENTS = ["SessionEnd"];

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) return { exitCode: 0 };

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const transcript = ctx.transcript_path;
  if (!transcript || !fs.existsSync(transcript)) {
    // No transcript is a normal state (e.g. a synthetic invocation), not an error.
    return { exitCode: 0 };
  }

  const root = env.CLAUDE_PROJECT_DIR || process.cwd();
  const script = path.join(root, "packages", "method", "nomark_v2", "code", "scripts", "session-cost.cjs");
  if (!fs.existsSync(script)) return { exitCode: 0 };

  try {
    const out = execFileSync(
      "node",
      [script, "--transcript", transcript, "--session-id", ctx.session_id || "", "--json"],
      { cwd: root, encoding: "utf8", timeout: 20000, stdio: ["ignore", "pipe", "ignore"] }
    );
    const rec = JSON.parse(out);
    return {
      exitCode: 0,
      stderr:
        `[SESSION-COST] ${Number(rec.total_output_tokens || 0).toLocaleString()} output tokens, ` +
        `$${rec.priced_cost_usd} priced (cache excluded — no catalog rates).\n`,
    };
  } catch {
    // Telemetry never blocks session end.
    return { exitCode: 0 };
  }
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
