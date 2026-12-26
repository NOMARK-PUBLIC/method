---
name: amplify
description: "Rewrites an under-specified prompt with resolved MEE context and provenance for approval. Use when a prompt is vague, on amplify, rewrite or upgrade this prompt, or when MEE scores input unstable."
user-invocable: true
aliases: ["rewrite"]
disable-model-invocation: false
argument-hint: "[prompt to amplify — omit to amplify your previous message; --dry to preview only]"
---

# Amplify — MEE-Powered Prompt Rewrite Assistant

> Governed by CHARTER.md. F-076 (EP-019 — Method 10x, Close the Loops).
> The visible counterpart of MEE's silent Tier-2 extraction. MEE infers invisibly; amplify shows the inference, takes a verdict, and feeds the verdict back. The actuator's output is itself a new high-precision sensor.

Distinct from its neighbours:
- `prompt-engineer` (`/refine`) — governance **gate** at the five handoffs. Amplify is the **assistant** anywhere. See Boundary section below.
- `derisk` — surgical scan of an already-written spec. Amplify upgrades a live prompt before execution.

## Invocation

| Trigger | Behaviour |
|---------|-----------|
| `/amplify <prompt>` | Run the pipeline on the given prompt. Present the three-block upgrade. Execute only on approval. |
| `/amplify` (no args) | Amplify the previous user message. If no previous user message exists, respond "nothing to amplify" and write no event. |
| `/amplify --dry <prompt?>` | Show the three-block upgrade only. Never execute, even if the owner approves the wording — `--dry` is preview-only by contract. Outcome events still written. |
| Auto-suggest | Offer amplify unprompted when MEE already scores the input unstable: resolution winner score < 0.4, OR >= 2 critical_ask fields unfilled after source resolution. No new heuristic — this is the existing instability signal from the MEE behavioral block in this harness's CLAUDE.md. A declined offer writes an `amplify-autosuggest` rejection event (see Write-back), which quiets the feature in that context over time. |

## Pipeline (five steps)

1. **Parse** — extract verb, subject, qualifiers, referents from the input prompt (MEE Tier-2 parse).
2. **Gather** — pull the four context sources enumerated in the Context Sources table below (MEE ledger, active work state, memory, verified resources graph). The table is the single harness-specific section of this skill; everything else is shared core.
3. **Resolve** — apply the standard MEE resolution order: explicit input → session context → meaning maps → scoped prefs → global prefs → defaults → ask. Score preference candidates with the weighted scorer (specificity 0.30, evidence 0.25, recency 0.20, stability 0.15, portability 0.10, minus contradictions); apply effective weight (w × decay) to every candidate. `node scripts/mee-event.cjs resolve <dim>` is the reference implementation of the scorer.
4. **Compose** — build the three-block output (below). Every injected line carries its source tag and effective weight. Nothing enters the rewrite without provenance.
5. **Ask** — at most 3 questions, and only for critical_ask fields that no source could fill. Never ask what a source already answered.

<!-- context-sources:begin -->
## Context Sources

| Source | Path | Contributes |
|--------|------|-------------|
| MEE ledger | `.nomark/metrics/trust/ledger.jsonl` | preference priors (`[sig:pref]`), meaning maps (`[sig:map]`), assumption defaults (`[sig:asn]`) |
| Work state | `progress.md` active story + `SOLUTION.md` active Feature entry | story goal/done-when, feature acceptance criteria, suggested direction |
| Memory + lessons | `.nomark/memory/` via `.nomark/index.json`, `tasks/lessons.md`, instinct index in `progress.md` | decision history, correction rules, proven instincts |
| Resources graph | `.nomark/resources.json` | verified infrastructure references — never written from memory |

Outcome events carry `context: "code"`.
<!-- context-sources:end -->

## Output — three blocks

Present exactly three labelled blocks. Every line in blocks 2 and 3 is individually strikeable — a strike is a scoped correction signal, not a whole-response rejection.

```markdown
## Amplified prompt

**Rewritten prompt**
> {the upgraded prompt, ready to execute}

**Added context** — strike any line to reject it
- [pref:verbosity · w_eff 0.42] {assumption injected from a ledger preference}
- [work-state:US-XXX] {constraint pulled from the active story}
- [memory:L-006] {correction rule applied from lessons}
- [resources:verified] {infrastructure reference, confirmed in the graph}
- [asn:format · acc 0.86] {default filled from assumption accuracy}

**Suggested direction** — implied by the work state, not asked for
- {next-step or framing suggestion derived from the active story/feature}

Approve, edit/strike lines, or reject. (--dry: preview only, nothing executes.)
```

Tag grammar: `[{source}:{key} · {strength}]` where source ∈ `pref | map | asn | work-state | memory | resources`, and strength is the effective weight (`w_eff`, preferences), accuracy (`acc`, assumptions), or omitted where binary (work-state, resources).

## Hard rule (CHARTER Article II)

The rewrite is always shown and approved before execution — **never silently substituted**. Amplify upgrades the prompt in the open or not at all. Executing a rewritten prompt the owner has not seen, or blending rewritten content into execution without the three-block presentation, is an integrity breach. `--dry` never executes regardless of approval wording.

## Write-back (MEE events)

Every outcome is written back through the existing event writer — no new schema, no new aggregation code. Amplify events are tagged via the existing free-string `output_type` field: `"amplify"` for invoked rewrites, `"amplify-autosuggest"` for auto-suggest outcomes (no schema change — verified against `mee-event.schema.json` 2026-06-10).

### Outcome mapping

| Owner action | `outcome` | `outcome_confidence` | Extra fields |
|--------------|-----------|---------------------|--------------|
| Approved as-is | `accepted` | 0.95 | — |
| Edited / struck lines | `edited` | 0.9 | each struck assumption recorded as an `assumptions[]` entry with `correct: false`, plus a `preference_updates[]` negative delta against the dim that produced it |
| Rejected | `rejected` | 0.9 | — |
| Auto-suggest declined | `rejected` | 0.85 | `output_type: "amplify-autosuggest"` |

Three or more strikes against the same preference in one context create a scoped override automatically — that is the existing scoped-discovery machinery in `aggregate`, not new logic.

### Write command

```bash
node scripts/mee-event.cjs write '{"id":"sig-{date}-amplify-{n}","timestamp":"{ISO-8601}","context":"{harness-context}","session_id":"{session}","input_tier":2,"outcome":"accepted","outcome_confidence":0.95,"output_type":"amplify","input_summary":"{original prompt, one line}"}'
```

An edited outcome adds, per struck line:

```json
"assumptions": [{"field": "{dim or field}", "value": "{injected value}", "source": "{tag source}", "correct": false}],
"preference_updates": [{"dim": "{dim that produced the line}", "delta": -0.1, "reason": "amplify-strike"}]
```

### Failure isolation

Event writes are fire-and-forget. If `mee-event.cjs write` fails (schema rejection, missing schema, fs error), log a one-line warning and continue — the write-back **never blocks the user's task** (same pattern as the session-end hook FR-9). Decay, aggregation, and projection run unchanged at session end.

## Boundary with prompt-engineer

`/refine` is the **gate** at handoffs H1–H5 — it produces structured briefs and AC validation reports, and it can block a handoff. `/amplify` is the **assistant** anywhere — it produces a better prompt and can never block anything. Single integration point: at H1 (Owner → Brainstorming), `/refine` MAY delegate input enrichment to `/amplify` first, then gate the enriched result. No other coupling — the H2–H5 contracts are untouched. The two never blur: gate output is a brief/report; assistant output is a prompt.

## Cold start

With an empty or missing ledger (`node scripts/mee-event.cjs cold-start` to create), amplify still runs: blocks fill from work state, memory + lessons, and the resources graph. It degrades to a structured context injector, not a no-op. Fewer auto-suggests on a cold ledger is the correct failure mode — the instability signal needs priors to fire.
