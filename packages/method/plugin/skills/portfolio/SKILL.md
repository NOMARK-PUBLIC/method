---
name: portfolio
description: "The commitment layer above /kitt — which goal gets funded, in what order, against what budget, on what claim, and when to stop. Runs the NDO commitment lifecycle (proposed → framed → evidenced → authorised → executing → adjudicated) with concurrency limits, falsifiable outcome claims, delay-cost ranking, funding envelopes and reserve floors, and the sustain/redirect/halt adjudication. Invoke with /portfolio [board|commit|claim|rank|advance|budget|adjudicate]."
user-invocable: true
disable-model-invocation: true
allowed-tools:
  - Bash
  - Read
  - Write
  - Edit
  - Glob
  - Grep
  - Skill
---

<!-- @anti-hack-prompt:begin -->
Write a high quality, general-purpose portfolio evaluation. Never fabricate a rank component, a measure, a cost figure, or a claim field to get a commitment through a gate — a commitment that was ranked by guessing is worse than an unranked one, because it looks decided. If a number is not known, say it is not known and leave the gate closed. Gates here refuse work; that is their function (CHARTER Article II). The adjudication belongs to the owner, made against evidence of what the claim's own measure actually did.
<!-- @anti-hack-prompt:end -->

# /portfolio — the commitment layer

> Governed by CHARTER (Articles II, III, XI, XII). Feature **F-067**, Epic **EP-020**.
> Design: `docs/plans/2026-08-30-kitt-upscale-commitment-layer-design.md` (§3.3 build, §8 audit).
> Engine: `scripts/portfolio-flow.cjs` (tested — `scripts/__tests__/portfolio-flow.test.cjs`).
> Manifest: `.nomark/lifecycles/manifests/portfolio.yaml`.

`/kitt` orchestrates one goal. Nothing above it decided **which** goal was funded,
**in what order**, **against what budget**, **on what claim**, or **when to
stop**. That is this layer.

## It is the ontology, at funding altitude

This is not a portfolio framework bolted onto NOMARK. Every object here is an
entity the NOMARK Decision Ontology already defines, used at the altitude where
money is committed rather than where a line is changed:

| This layer | NDO entity | Why it is the same thing |
|---|---|---|
| a **commitment** | Composite Decision | `child_decision_ids` are its KITT runs; the ontology's own words are "scale-invariant reasoning … local work to system-level governance" |
| the **claim** | Decision contract | `purpose`, `verification_path`, `reversibility` are contract elements 1, 7 and 6; `expected_outcome` is the Outcome property |
| **authorising** | Authorization | funding *is* a scoped, revocable grant — Axiom 007, "capability does not create authority" |
| **adjudicating** | Outcome | `expected_outcome` against `observed_outcome`, verbatim |
| **reserve floors** | Risk | "Risk determines how much policy, evidence, review, and verification are required" |

A Decision is defined as a governed selection of "action, **allocation**,
interpretation, or judgement … under purpose, context, authority, policy,
constraints, evidence boundary, risk, reversibility, verification path, and
expected outcome." That definition already *is* a funding gate. This layer runs
it as one.

## What it does not do

No fixed iterations, no synchronised planning event, no standing coordination
body, no cross-team sync ceremony. Those buy alignment between humans who cannot
hold each other's context. Agents share context through files and `depends_on`
edges. Every gate here fires on a state transition, never on a date.

No separate coordination layer either. Where a commitment decomposes into
several parallel goals, `/wave` already does goal-acceptance → decompose → gate →
fan-out → merge → goal-gate behind the F-058 context firewall. Building a second
one would duplicate it.

## Setup

```bash
node scripts/portfolio-flow.cjs init [--limits '{"evidenced":2,"executing":3}']
node scripts/portfolio-flow.cjs envelope --name <envelope> --budget-usd N \
  [--reserves '{"outcome":0.6,"capability":0.3,"maintenance":0.1}']
```

An envelope's **reserve floors** are the guardrail. They stop an estate spending
its whole budget on outcome work and nothing on the capability runway that makes
the next outcome cheap. They must sum to 1.0.

## The lifecycle

```
proposed → framed → evidenced → authorised → executing → adjudicated
```

One state at a time forward. Any state may go straight to `adjudicated` —
stopping is always legal, and it is usually the decision that was hardest to make.

| Transition | Gate | What it demands |
|---|---|---|
| → framed | — | nothing; intake captures, it does not judge |
| → evidenced | **falsifiable claim** | purpose, beneficiary, verification path, and an `expected_outcome` carrying a **number** |
| → authorised | **strict claim + rank** | the above + reversibility + the unwanted state (+ a stop condition if irreversible) + a delay-cost rank + a named envelope |
| → executing | **rank order, budget, reserves** | highest-ranked authorised commitment, a committed amount, headroom, and no starved reserve bucket |
| → adjudicated | **sustain / redirect / halt** | a recorded verdict with what the claim's measure actually did |

Concurrency limits are enforced on the destination state, not advised. `0` means
unlimited. This is the layer's sharpest instrument: a stop-starting limit an
agent cannot argue its way past. (Limiting work in progress to expose flow is
Toyota's result, generalised to knowledge work by David Anderson's *Kanban*,
2010 — prior art, stated here in NOMARK's own terms.)

## Commitments

```bash
node scripts/portfolio-flow.cjs commit --id CM-0XX --title "<title>" --envelope <envelope> \
  [--kind outcome|capability|maintenance] \
  [--capability-type exploration|architecture|infrastructure|compliance]
```

**Capability** work must declare its type — that is precisely what the reserve
floor governs. It is how architectural runway, spikes, infrastructure and
compliance work get funded rather than perpetually deferred behind outcome work.

## The claim gate

```bash
node scripts/portfolio-flow.cjs claim --id CM-0XX --json-file <path>
```

```json
{
  "purpose": "<what this commitment is for>",
  "beneficiary": "<who bears the outcome>",
  "expected_outcome": "<measurable, with a threshold and a horizon>",
  "verification_path": "<how it will be checked, by whom, against what>",
  "reversibility": "reversible | costly-to-reverse | irreversible",
  "unwanted_state_if_wrong": "<the state this commitment risks producing>",
  "stop_condition": "<required when irreversible — what would make you stop>"
}
```

**`expected_outcome` must contain a number.** "Adoption improves" cannot fail.
"Weekly active teams ≥ 12 within 60 days" can. Only the second is a claim, and
only a falsifiable claim earns funding — CHARTER Article II applied to money.
The engine refuses the transition and names the offending field.

Draft freely in `framed`; the gate fires on the way into `evidenced`. A claim you
cannot draft loosely is a claim you will fabricate. The strict half —
reversibility, the unwanted state, and the stop condition for anything
irreversible — is held back to the authorisation, because that is the moment
authority is actually exercised.

## Delay-cost ranking

```bash
node scripts/portfolio-flow.cjs rank --id CM-0XX --value 8 --urgency 5 --risk-reduction 3 --effort 5
node scripts/portfolio-flow.cjs rank --queue
```

`score = (value + urgency + risk_reduction) ÷ effort`, on the bounded scale
1, 2, 3, 5, 8, 13, 20. A free integer invites invented precision; relative
sizing is the entire point.

Dividing cost of delay by job duration to sequence a queue is Donald Reinertsen's
result (*The Principles of Product Development Flow*, 2009) — cited because it is
prior art, and used here in NOMARK's own terms.

**An unranked commitment is reported as unranked, never ranked as zero.** Ranking
a guess is fabrication that looks like a decision. Score components against
evidence (comparable work, measured cost, a stated deadline), and say so.

Rank order is the only sanctioned start order. `advance --to executing` refuses a
lower-ranked commitment and names the one that should go first. If the rank is
wrong, re-rank with evidence — do not route around it.

## Budgets and reserve floors

```bash
node scripts/portfolio-flow.cjs fund --id CM-0XX --usd N     # this commitment's share
node scripts/portfolio-flow.cjs budget [--envelope <envelope>]
node scripts/portfolio-flow.cjs spend --id CM-0XX --spent-usd N --run <kitt_run_id>
```

The reserve is a **reachability** test, not a running-mix test: after this start,
could the remaining headroom still take each reserved bucket to its floor? If
yes, the start is fine — the capability work can still be funded later. If no,
the floor has become unreachable and the start is refused.

```
reachable(b) = committed[b] + (budget − committed_total_after)
required(b)  = floor[b] × budget
refuse       ⟺ reachable(b) < required(b)
```

The naive mix formulation deadlocks and was rejected for it: into an empty
envelope, whichever bucket goes first leaves every other at 0%, so nothing can
ever start. The check runs at the authorisation, not after the spend — a reserve
enforced retrospectively is a report.

An undefined envelope is **UNKNOWN funding, never unlimited** — the engine exits
1 rather than reporting $0.

**Override, when the owner says so:**

```bash
node scripts/portfolio-flow.cjs advance --id CM-0XX --to executing \
  --override --owner-reason "<why the floor does not apply here>"
```

`--override` reaches the **reserve only**, never a gate, and never without a
reason. Overrides are recorded on the commitment and surfaced on the board — the
point is that they stay visible, not that they are forbidden. An agent must not
invent one; it is an owner instrument.

## Adjudication

```bash
node scripts/portfolio-flow.cjs adjudicate --id CM-0XX --verdict sustain|redirect|halt \
  --observed "<what the claim's measure actually did>"
```

Made from `executing`, before a commitment may close. It writes an NDO Outcome:
`expected_outcome` from the claim, against `observed_outcome` from reality. A
commitment that closes without judging its own claim teaches nothing — and
stating a falsifiable claim was worth doing precisely so that being wrong is
legible.

`--observed` is required and must describe **measured** results. "It feels right"
is a preference. So is silence.

## Feeding /kitt

A commitment entering `executing` hands off to `kitt.brainstorm`
(`portfolio.yaml: handoff_to`). Each run:

- cites the commitment id in its manifest and checkpoint briefs;
- is right-sized by `kitt-scale.cjs` — the commitment's level does not dictate
  the run's;
- pushes cost up with `portfolio-flow.cjs spend` after each `kitt-run.cjs cost`
  snapshot, which also records the run id as a `child_decision_id`.

`/kitt` never advances this board and never records the adjudication. The run
reports what happened; it does not judge its own funding.

## The Composite Decision roll-up

A commitment is a Composite Decision, and its children are the KITT runs
recorded by `spend --run`. Six fields carry the roll-up on every commitment
record. They are derived on every write, never hand-written, because the one
invariant that matters is that a parent may not claim more than its children
support:

- `composition_rule` and `aggregation_method` — constants. The method is
  `weakest-child`: bounded by the least-evidenced child, never averaged up,
  because averaging is how child uncertainty becomes false parent confidence.
- `rollup_status` — `none` (no child ran, nothing claimed) → `pending`
  (children exist, claim unjudged) → `claimed_unverified` (owner judged
  sustain or redirect) or `rejected` (owner judged halt). It can never read
  `claimed_verified`: this CLI records a judgement, it does not run the claim's
  `verification_path`.
- `rollup_evidence_ids` — the unresolved children, exposed rather than
  summarised away, plus the outcome id once adjudicated.
- `rollup_risk_level` — `low` / `medium` / `high`, following the claim's
  reversibility. Null when reversibility is unstated.
- `rollup_confidence` — null unless the adjudication states one. An unknown
  confidence is never 0, for the same reason an unranked commitment is never
  rank-zero.

Two gates ride on it. A commitment with child runs already recorded is refused
entry to `executing` — capability does not create authority (Axiom 007), and a
run that happened before the start must be explained, not started over. And a
corrupt `rollup_status` refuses the close.

## Reading the board

```bash
node scripts/portfolio-flow.cjs board
```

Columns with occupancy and limits, the ranked queue, the unranked list,
per-envelope budgets with realised mix, and every reserve override. Report what
the board says, including the uncomfortable parts: an over-limit column, an
unranked queue, a starved capability bucket, an override nobody has revisited.

## Anti-patterns

| Anti-pattern | Why it fails |
|---|---|
| Inventing a rank component to get a commitment ranked | A guessed score looks like a decision. Leave it unranked and say why |
| An `expected_outcome` with no number | It cannot fail, so it is not a claim — it is a wish with a budget |
| Raising a concurrency limit because the board is full | The full board IS the signal. Finish something |
| Starting a lower-ranked commitment "because it's ready" | Rank order is the start order. Re-rank with evidence or wait |
| Treating an undefined envelope as unfunded-but-fine | UNKNOWN funding is not $0 funding; the engine exits 1 for a reason |
| An agent using `--override` | The reserve override is an owner instrument. An agent overriding its own guardrail has no guardrail |
| Closing a commitment without adjudicating it | The claim went unjudged, so the estate learned nothing from the spend |
| Marking something irreversible and deferring the stop condition | After the fact there is nothing left to decide; that is what irreversible means |
| Importing cadence "for completeness" | Ceremony that buys human synchronisation buys agents nothing but cost |
| Funding outcomes until the capability floor is unreachable | That is the reserve's whole purpose; you are spending the runway |
