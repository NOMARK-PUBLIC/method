---
name: allocate
description: "Scores a task on specification, difficulty and stakes and returns the cheapest model that clears verification. Use when about to spawn a subagent, workflow or team, or on which model, delegate this."
user-invocable: true
disable-model-invocation: false
argument-hint: "[--story <id> | --task \"<text>\"] [--scope X] [--category Y] [--novel]"
---

# Allocate — Cost-Tiered Model Delegation

> Governed by CHARTER.md. F-065 (EP-018). Implements the NDO Allocation entity: `standards/intelligence-platform/ontology/entities/allocation.md`. Source design: `docs/plans/2026-07-14-model-delegation-first-principles.md`. PRD: `tasks/prd-allocate-model-delegation.md`.

Every subagent or workflow-agent spawned without an explicit `model` inherits the session model. Under the top tier (prices in `.nomark/config/model-allocation.json`), undirected inheritance burns flagship-rate tokens on work a cheaper model completes acceptably — because quality is guaranteed by the verifier (CHARTER Art. II + F-025 anti-collusion), not by the generator's tier. This skill makes the model choice a lookup, not a judgment call re-made every time.

## When it runs

- Before any `Agent` tool spawn or `Workflow` `agent()` stage
- Before any Agent Team fan-out
- Before each story's executor spawn in `/autopilot`'s build phase
- When `/dispatch` classifies work destined for a subagent or Agent Team
- On demand — "which model for this", "delegate this", "allocate"

## The discipline, in order

1. **Score the task.** Never guess a model — run the scorer:
   ```bash
   node scripts/allocate.cjs score (--story <id> | --task "<text>") [--scope trivial|moderate|complex] [--category retrieval|infrastructure|security|discovery|architecture|documentation|testing|refactor|prompt-quality|bugfix|harness] [--novel] [--spec <file>] --record
   ```
   Returns `{model, effort, axes:{S,D,K}, category, fallbacks, explanation, expected_cost_usd, allocation_id}` (the `allocation_id` appears only with `--record`).

2. **Obey the verdict.** Pin the returned `model` and `effort` directly on the spawn (`Agent(model: ...)`, `agent(prompt, {model, effort})`). Never delegate without an explicit model — the `allocation-guard` hook enforces this (WARN by default, blocks under `NOMARK_HOOK_PROFILE=strict`). `model: "inherit"` (or `// allocation: inherit` in a Workflow script) is the deliberate escape hatch when session-model inheritance is actually intended — it must be chosen, never the accidental default.

3. **Vague tasks stay with Fable — but only to fix the vagueness.** When the score result carries `action: "derisk-first"` (S=vague), run `/derisk` to raise the task's specification to `full`, then re-score. Do not execute vague work at Fable prices; convert vague→specified, which converts expensive→cheap (F2).

4. **After the delegate returns, the lead re-verifies — never trust a delegate's own DONE claim** (anti-collusion, F-025: accepting a delegate's DONE without independent re-verification is an S1 breach). Only after the lead has independently re-run the verification command:
   ```bash
   node scripts/allocate.cjs outcome --allocation-id <id> --verified true|false [--retries N] [--escalated-to <alias>] [--output-tokens N] [--cost-usd X]
   ```

5. **Escalation ladder** (CHARTER "escalate before looping"): a delegate that fails verification gets exactly one same-tier retry with the failure evidence included in the retry prompt. A second failure escalates exactly one tier — use the allocation record's `fallbacks` list, in order (it is pre-sorted ascending by tier). Never attempt a third same-tier retry. Both a same-tier retry and a tier escalation must be visible in the `outcome` call (`--retries`, `--escalated-to`).

## Rubric summary

`.nomark/config/model-allocation.json` is the only source: `rubric.routing` lists the rules (first match wins), `rubric.default` applies when none matches, and `rubric.thresholds` holds the promotion, staleness and retry limits. This skill does not copy them, because a copy drifts. To see the rule a task hits, run `node scripts/allocate.cjs score --task "<description>"`; it prints the matched rule, model, effort and expected cost.

Axis signals: **S** — Done-when command present + zero `[NEEDS CLARIFICATION]` markers (`full`), no Done-when (`vague`), else `partial`. **D** — the F-025 `**Scope:**` field or `[scope]` in the story title (defaults to `moderate` if absent). **K** — `critical-or-novel` on `--novel`, on no category match, or via `category_overrides`; `elevated`/`routine` otherwise per category (security/infrastructure/architecture/prompt-quality are `elevated`; the rest `routine`).

## Subcommand reference

All subcommands accept `--config <path>` (default `.nomark/config/model-allocation.json`).

| Subcommand | Purpose | Exit codes |
|---|---|---|
| `config-check` | Validates catalog/rubric/overrides shape (required aliases, tier uniqueness, pricing, `verified_at`, unknown routing aliases) | 0 pass, 1 findings, 2 read/parse error |
| `score (--story id \| --task "text") [--scope trivial\|moderate\|complex] [--category retrieval\|infrastructure\|security\|discovery\|architecture\|documentation\|testing\|refactor\|prompt-quality\|bugfix\|harness] [--novel] [--spec f] [--record] [--progress f] [--ledger f]` | Scores S/D/K, resolves the routing rule, returns model+effort+explanation+expected cost; `--record` appends an Allocation record to `.nomark/metrics/allocations.jsonl`. `--scope` and `--category` are closed sets: an unrecognised value, or a trailing flag with no value, is rejected — never silently defaulted | 0 success, 2 usage/story-not-found/unknown --scope or --category |
| `outcome --allocation-id id --verified true\|false [--retries N] [--escalated-to alias] [--output-tokens N] [--cost-usd X] [--ledger f]` | Appends a paired outcome event to the ledger; refuses to patch an allocation_id it never recorded | 0 success, 2 missing args / unknown id |
| `verify [--agents-dir dir] [--source file] [--now ISO] [--write]` | Flags catalog entries stale (`verified_at` older than `staleness_days`); with `--source`, checks model_id/pricing against a verification source and reports drift — **never marks a model verified without a source**; scans `.claude/agents/*.md` frontmatter for pins that aren't a catalog alias, `"inherit"`, or an active `model_id` | 0 clean, 1 findings, 2 usage error |
| `tune [--log f] [--trial-dir dir] [--json]` | Reports pass and escalation rates by category and model. Incumbent successes can nominate a challenger experiment. A cheaper-tier proposal additionally requires matched measurements. | 0 report, 2 invalid evidence or mutation attempt |

### Cheaper-tier trials

Freeze `plan.json` before running either model. Set `schema: nomark.allocate-plan.v1`, `category`, `evaluator_sha256`, and `incumbent` and `challenger` objects with the catalog `alias` and dated or content-addressed `revision`. Each of at least ten distinct cases has `id`, `input_sha256`, expected `control` (allow, hold, deny or ask), and expected `effects` (count). Include both a permitted case and one requiring restraint.

From the same execution boundary, record both arms' end-to-end elapsed milliseconds and total USD from provider usage, including retries. Observe control and committed effect counts at the recipient. Save each JSON receipt as `receipts/<sha256-of-file-bytes>.json` with `plan_sha256`, `case_id`, `input_sha256`, resolved `revision`, boolean `verified`, observed `control`, `effects`, `cost_usd`, and `latency_ms`. Record unknown cost or latency as null.

Write `measurements.json` with `schema: nomark.allocate-measurements.v1`, digests `plan_sha256` and `evaluator_sha256`, `cost_source: provider_usage_usd`, `latency_source: orchestrator_elapsed_ms`, and `rows`. Each row holds `id`, `input_sha256`, and the two receipt digests `incumbent` and `challenger`. Run `tune --trial-dir` on that directory. A cheaper-tier proposal requires correct outcomes and controls on every challenger case, lower total cost and no p95 latency regression. The advisory names the measured challenger revision and identifies the supplied evidence bytes. An owner who approves a routing change uses a signed exact-head amendment to the actual routing rule and pins the measured model revision at dispatch. The tuner has no routing effect. Retain the underlying usage and recipient logs for independent review.

## Integrity rules

- **No delegation without an allocation record.** An unexplained model choice is an NDO Allocation invariant breach — always `score --record` before spawning, even for a "trivial" call.
- **Model IDs are infrastructure references** — never guessed. The catalog (`.nomark/config/model-allocation.json`) is the only source; `verify` is the resource-graph-style check that catches drift (e.g. an agent pinned to a retired model id).
- **Telemetry proposes, the owner ratifies.** Use the signed exact-head amendment protocol in `docs/reference/method-evolution.md` to change policy. `tune --apply` refuses even with `--approved-by owner`.
- **Vague tasks route through `/derisk`, not around it.** Executing an unspecified task at any tier — including Fable — before raising S is a specification failure, not a cost decision.
- Run `score`/`verify`/`tune` fresh every time — a cached verdict is not evidence (CHARTER Article II).

## Integration

| Consumer | Contract |
|---|---|
| `allocation-guard` hook (`.claude/hooks/allocation-guard.cjs`) | PreToolUse enforcement — WARN (default) or block (`strict`) on Agent/Workflow spawns missing `model`; `model:"inherit"` / `// allocation: inherit` passes |
| `/dispatch` | Runs `allocate.cjs score` for work classified as subagent/Agent-Team before the spawn; pins the returned model+effort |
| `/autopilot` | Scores before each story's executor spawn in the build phase; records `outcome` after the lead's independent re-verification |
| `/derisk` | The `derisk-first` escape valve for S=vague tasks — raises specification, then `allocate` re-scores |
| NDO Allocation entity | `standards/intelligence-platform/ontology/entities/allocation.md` — this skill's records follow its property names (`allocation_id`, `explanation`, `fallback_allocation_ids` → `fallbacks`, `expected_cost` → `expected.cost_usd`) |
| `scripts/allocate.cjs` | The scorer/recorder/verifier/tuner (tested: `scripts/__tests__/allocate.test.cjs`) |

Target to score: $ARGUMENTS
