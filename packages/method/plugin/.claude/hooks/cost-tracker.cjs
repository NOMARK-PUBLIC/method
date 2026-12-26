#!/usr/bin/env node
/**
 * Stop hook: cost-tracker — price a usage-bearing Stop payload from the repo's
 * verified model catalog, or say plainly that there was nothing to price.
 *
 * Intent: turn token usage that arrives on a Stop payload into a priced record in
 *   .nomark/metrics/costs.jsonl, using .nomark/config/model-allocation.json as the
 *   only source of prices.
 *
 * Failure Mode: fail-soft and audible. A missing, unreadable or malformed catalog
 *   yields no prices rather than an exception, records `catalog_fault` naming the real
 *   cause, and says so on stderr — it is an operational fault about the FILE and is
 *   never reported as "the model is not in the catalog"; an unknown model read from a
 *   healthy catalog yields estimated_cost_usd: null with that stated reason rather than
 *   a guessed tier; a write failure returns exit 0 with the error on stderr. This hook
 *   never blocks a turn.
 *
 * Validation: node .claude/hooks/__tests__/cost-tracker.test.cjs
 *
 * Trust Boundary: the Stop payload and the catalog file are both untrusted input —
 *   the payload is parsed defensively and the catalog is validated field by field
 *   before any number derived from it is written.
 *
 * Invariants:
 *   - a price is only ever an EXACT match on a catalog alias or model_id. Substring
 *     matching is what made "claude-haiku-4-5" price off a "claude-haiku-4" row, and
 *     a defaulted price made "claude-opus-5" bill at sonnet rates. There is no default.
 *   - cache tokens are counted but never priced: the catalog carries no cache rates,
 *     so a cache figure would be fabricated. Recorded spend is therefore understated,
 *     and every record says so.
 *
 * Evidence Contract: this hook has produced ZERO records to date and its silence was
 *   the reason. The canonical Stop payload carries no usage block at all — see
 *   scripts/__tests__/fixtures/hook-payloads-post.json, case "stop-plain":
 *   { hook_event_name, session_id, transcript_path, stop_hook_active }. The old code
 *   returned exit 0 silently in that case, which reads identically to "this session
 *   cost nothing". It now returns a notice naming the real producer instead. The
 *   working cost producer is session-cost-emit (SessionEnd) -> scripts/session-cost.cjs,
 *   which reads exact usage from transcript_path; this hook is deliberately NOT wired
 *   to that transcript, because two producers appending different schemas to one
 *   ledger on every turn is a worse ledger than one producer at session end.
 *
 * Hook ID: cost-tracker
 */
"use strict";

const { existsSync, appendFileSync, mkdirSync, readFileSync } = require("fs");
const path = require("path");

const HOOK_ID = "cost-tracker";
const HOOK_EVENTS = ["Stop"];

const REAL_PRODUCER = "session-cost-emit (SessionEnd) -> scripts/session-cost.cjs";

const NO_USAGE_NOTICE =
  "[cost-tracker] NO RECORD WRITTEN — this Stop payload carries no usage block. That is the " +
  "canonical Stop payload shape (scripts/__tests__/fixtures/hook-payloads-post.json, case " +
  '"stop-plain": hook_event_name, session_id, transcript_path, stop_hook_active), so this hook ' +
  `has never produced a record. Read this as "no usage was offered", NOT as "this turn was free". ` +
  `Actual session spend is produced by ${REAL_PRODUCER}, which reads exact usage from transcript_path.\n`;

const CACHE_NOTE =
  "cache tokens counted but NOT priced — the catalog carries no cache read/write rates; " +
  "pricing them would be fabricated";

const CATALOG_REL = ".nomark/config/model-allocation.json";

/**
 * Index the catalog by BOTH alias and model_id. Prices are empty for any absent,
 * unreadable, malformed or partially-typed catalog — a missing price is honest, a
 * guessed one is not — and `fault` then names WHICH of those happened, because
 * "the catalog could not be read" is a fact about the file and "the model is not
 * in the catalog" is a fact about the model. Reporting one as the other is a
 * fabricated diagnosis. `fault` is null only when a usable catalog was read.
 */
function loadCatalogPricing(projectDir) {
  const byKey = {};
  const catalogPath = path.join(projectDir, ".nomark", "config", "model-allocation.json");
  const fault = (reason) => ({ byKey: {}, fault: reason });

  if (!existsSync(catalogPath)) return fault(`no catalog at ${CATALOG_REL}`);
  let raw;
  try {
    raw = readFileSync(catalogPath, "utf8");
  } catch (err) {
    return fault(`${CATALOG_REL} could not be read: ${err.message}`);
  }
  // Parse and property access are separated on purpose: `null` and `[1,2]` are both
  // VALID JSON, so reading .models inside the try labelled the resulting TypeError
  // "is not valid JSON" — a false diagnosis about a file that parsed fine.
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return fault(`${CATALOG_REL} is not valid JSON: ${err.message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return fault(`${CATALOG_REL} parsed as ${Array.isArray(parsed) ? "an array" : String(parsed)}, not a JSON object`);
  }
  const models = parsed.models;
  if (!models || typeof models !== "object") return fault(`${CATALOG_REL} carries no "models" object`);

  for (const [alias, m] of Object.entries(models)) {
    if (!m || typeof m !== "object") continue;
    if (typeof m.input_per_mtok !== "number" || typeof m.output_per_mtok !== "number") continue;
    const entry = { alias, input: m.input_per_mtok, output: m.output_per_mtok };
    byKey[alias] = entry;
    if (typeof m.model_id === "string" && m.model_id) byKey[m.model_id] = entry;
  }
  if (Object.keys(byKey).length === 0) {
    return fault(`no entry in ${CATALOG_REL} carries both input_per_mtok and output_per_mtok`);
  }
  return { byKey, fault: null };
}

/** Exact match only, on alias or model_id. Null means "not in the catalog", never "use the default". */
function getModelPricing(model, catalog) {
  if (!model || !catalog) return null;
  return Object.prototype.hasOwnProperty.call(catalog, model) ? catalog[model] : null;
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) {
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }
  if (!ctx || typeof ctx !== "object") return { exitCode: 0 };

  const usage = ctx.usage || (ctx.message && ctx.message.usage) || null;
  const inputTokens = (usage && usage.input_tokens) || 0;
  const outputTokens = (usage && usage.output_tokens) || 0;
  const cacheReadTokens = (usage && usage.cache_read_input_tokens) || 0;

  if (inputTokens === 0 && outputTokens === 0) {
    // Only a Stop payload gets the notice. A payload that names another event, or
    // carries a tool_name, is a tool-use payload this hook was handed by a battery
    // or a misconfiguration — announcing "this Stop payload has no usage" about it
    // would be false, and a false notice is worse than none.
    const isStopPayload = ctx.hook_event_name === "Stop" || (!ctx.hook_event_name && !ctx.tool_name);
    return isStopPayload ? { exitCode: 0, stderr: NO_USAGE_NOTICE } : { exitCode: 0 };
  }

  const model = ctx.model || (ctx.message && ctx.message.model) || null;
  const PROJECT_DIR = env.CLAUDE_PROJECT_DIR || process.cwd();
  const catalog = loadCatalogPricing(PROJECT_DIR);
  const pricing = getModelPricing(model, catalog.byKey);

  const cost = pricing
    ? Math.round(
        ((inputTokens / 1_000_000) * pricing.input + (outputTokens / 1_000_000) * pricing.output) *
          1_000_000
      ) / 1_000_000
    : null;

  const entry = {
    timestamp: new Date().toISOString(),
    type: "turn_cost",
    session_id: ctx.session_id || env.CLAUDE_CODE_SESSION_ID || "unknown",
    model: model || "unknown",
    model_alias: pricing ? pricing.alias : null,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    cache_read_tokens: cacheReadTokens,
    estimated_cost_usd: cost,
    catalog_fault: catalog.fault,
    unpriced_reason: pricing
      ? CACHE_NOTE
      : catalog.fault
        ? `NO PRICE AVAILABLE — ${catalog.fault}. This is an operational fault about the catalog FILE, not a ` +
          `statement about model "${model || "unknown"}": whether that model is priced is UNKNOWN until the ` +
          `catalog is readable. A price is never guessed.`
        : `model "${model || "unknown"}" is not in ${CATALOG_REL} — a price is never guessed`,
  };

  const METRICS_DIR = path.join(PROJECT_DIR, ".nomark", "metrics");
  const COSTS_FILE = path.join(METRICS_DIR, "costs.jsonl");

  try {
    if (!existsSync(METRICS_DIR)) {
      mkdirSync(METRICS_DIR, { recursive: true });
    }
    appendFileSync(COSTS_FILE, JSON.stringify(entry) + "\n");
  } catch (err) {
    return { exitCode: 0, stderr: `[cost-tracker] failed to write metrics: ${err.message}\n` };
  }

  if (catalog.fault) {
    return {
      exitCode: 0,
      stderr:
        `[cost-tracker] CATALOG FAULT — ${catalog.fault}. The record just written carries ` +
        `estimated_cost_usd: null for EVERY model until this is fixed; read that as "spend unknown", NOT ` +
        `as "the model is unpriceable" and NOT as "this turn was free".\n`,
    };
  }

  return { exitCode: 0 };
}

function readStdin() {
  try {
    return require("fs").readFileSync(0, "utf8");
  } catch {}
  try {
    return require("fs").readFileSync("/dev/stdin", "utf8");
  } catch {}
  return "";
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, loadCatalogPricing, getModelPricing, HOOK_ID, HOOK_EVENTS };
