#!/usr/bin/env node
/**
 * Route eligibility at use time (STORY-R23), for route-egress-guard.cjs (Hook ID:
 * route-egress-guard). Not a hook itself: it has no entry point and is not registered.
 *
 * Intent: a vendor CLI passes the egress guard only if the router would still choose its
 *   route now. ineligibility(state, catalog, row, verdict) re-runs the router's own eligible()
 *   (packages/router src/eligibility.ts, filters 1-7: registry integrity with terms_status
 *   and verified_at freshness, data class and the §7 matrix, org with ref ownership,
 *   engagement, capability, trust per CHARTER XI.3, Article XII) on the Decision's current
 *   route row, as a one-row catalog: the row object and catalog (its §7 matrix) the guard's
 *   own route checks just used, from its single read of the catalog file (allocation-guard
 *   readCatalog()), never a second read. eligible() is loaded through route.cjs loadRouter()
 *   (the router's built dist/index.cjs, refused when missing or older than src), never
 *   ported, so the filter cannot drift from the router's. Its input is the Decision's
 *   recorded routing spec and the record's inputs.runtime (validated by route-ledger
 *   validateRuntime(): engagement allowlists, ZDR-incompatible model ids, capabilities), with
 *   everything else read now by route.cjs's own loadConfig(), readTrust() and buildState():
 *   the resource graph (resource ids and ref_orgs), the owner-signature pattern, the current
 *   trust score, today's date from the wall clock (never the ledger's recorded now), and for
 *   filter 7 the grant verdict the guard just revalidated (redacted by route-ledger
 *   redactVerdicts(), so it compares hash with hash), or no verdict when the Decision names no grant (its owner-instruction ref then carries
 *   filter 7). The owner instruction's time is the record's inputs.now (STORY-R25): the router
 *   counts the ref only within 24 hours of it, so a Decision older than that needs a grant here,
 *   and a record with no readable inputs.now carries no instruction. Funding, budget, seat quota and the rest of route() are not re-run.
 *
 * Failure Mode: fails closed. Returns null only when eligible() keeps the row; otherwise a
 *   message the guard reports in its mismatch class (warn under minimal, standard and the
 *   default, block under strict), like a stale grant. Every step that cannot run is a
 *   message, never a pass: route.cjs, route-ledger.cjs or the router dist missing or stale
 *   (every generated harness ships no router), a config file or the trust score unreadable,
 *   no valid recorded runtime, or a spec eligible() throws on or answers with a result that is
 *   not its shape. It never throws.
 *
 * Trust Boundary: the Decision record, catalog, resource graph and trust score are project
 *   state any agent with Bash can write. A drop is printed only as its filter number, that
 *   filter's fixed label (FILTER_NAMES) and the drop reason's first word through
 *   allocation-guard show(); the reason itself can carry catalog text such as owner_question
 *   or model_id and is never printed. A route id is printed only through show().
 *
 * Invariants: the row passes only when the router's eligible(), from its dist, run with
 *   today's wall-clock date, the current trust score and resource graph, and the catalog row
 *   and matrix the guard checked, keeps it: no router, no pass.
 *
 * Performance Shape: called only for an invocation that passed every other guard check. It
 *   requires route.cjs, route-ledger.cjs and the router dist (once per process), reads five
 *   files (the catalog again, model allocation, resource graph, owner signature, trust score)
 *   each as a regular file of at most 8 MiB opened non-blocking (route.cjs MAX_CONFIG_BYTES;
 *   a FIFO or device fails closed, never hangs), and runs eligible() on one row. Measured about 25 ms
 *   per call on top of the guard.
 *
 * Extension Point: FILTER_NAMES labels the router's filters by number; a new router filter
 *   needs a label here.
 *
 * Known limits: the engagement allowlists, ZDR-incompatible model ids and capabilities come
 *   from the Decision's recorded runtime state, not a live source (none exists), and like the
 *   rest of decisions.jsonl an agent with Bash can append a forged record; filter 7's
 *   owner_instruction_ref is caller-asserted (the router cannot verify it either); a dev
 *   checkout whose router src is newer than its dist fails closed until
 *   `pnpm --filter @nomark-ai/router build`; today is the UTC date; loadConfig() still reads
 *   the catalog file a second time (bounded) for the rest of its config; that copy is never
 *   judged, but if it cannot be read the check fails closed.
 *
 * Validation: node --test packages/method/nomark_v2/code/claude-harness/hooks/__tests__/route-egress-guard.test.cjs \
 *   packages/method/nomark_v2/code/claude-harness/hooks/__tests__/route-egress-guard.eligibility.test.cjs
 *   (cases tagged R23; they build the router dist first when it is missing or stale)
 */
"use strict";

const path = require("path");
const { show } = require("./allocation-guard.cjs");

const SCRIPTS = path.join(__dirname, "..", "..", "scripts");
const FILTER_NAMES = { 1: "registry: refs, status, terms_status, verified_at freshness", 2: "data class and the §7 matrix", 3: "org", 4: "engagement", 5: "capability", 6: "trust, CHARTER XI.3", 7: "Article XII" };

function ineligibility(state, catalog, row, verdict) {
  const cannot = (why) => `routing Decision ${state.id} cannot be checked for eligibility now: ${why} (fails closed).`;
  let route, ledger, router;
  try {
    route = require(path.join(SCRIPTS, "route.cjs"));
    ledger = require(path.join(SCRIPTS, "lib", "route-ledger.cjs"));
    router = route.loadRouter();
  } catch {
    return cannot("the router is not installed beside this hook (route.cjs or the router's built dist is missing, or the dist is older than its src)");
  }
  let cfg;
  try {
    cfg = route.loadConfig(state.root, router);
  } catch {
    return cannot("the router config (catalog, resource graph, model allocation, owner-signature pattern) cannot be read");
  }
  let trust;
  try {
    trust = route.readTrust(state.root);
  } catch {
    return cannot("no readable trust score (autonomy is unestablished)");
  }
  let runtime;
  try {
    runtime = ledger.validateRuntime(state.record.inputs.runtime);
  } catch {
    return cannot("its record carries no valid recorded runtime state");
  }
  let drop;
  try {
    const grant_verdicts = verdict ? ledger.redactVerdicts({ [`route:${row.provider}`]: verdict }) : {};
    const eligibility = route.buildState(cfg, { now: new Date().toISOString(), owner_instruction_at: state.record.inputs.now, trust_score: trust, grant_verdicts, runtime }).eligibility;
    const result = router.eligible(state.record.spec, { ...catalog, rows: [row] }, eligibility);
    if (result.eligible.length === 1) return null;
    drop = result.dropped[0] || {};
  } catch {
    return cannot("the router's filter could not evaluate its recorded spec against the current catalog");
  }
  const word = typeof drop.reason === "string" ? drop.reason.split(/[\s:]/)[0] : undefined;
  return `routing Decision ${state.id} route ${show(row.route_id)} is no longer eligible now: the router's filter ${FILTER_NAMES[drop.filter] ? `${drop.filter} (${FILTER_NAMES[drop.filter]})` : "(unknown)"} drops it: ${show(word)} (fails closed).`;
}

module.exports = { ineligibility, FILTER_NAMES };
