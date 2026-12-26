---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: board
description: "Runs the Governance Board on a decision: classifies it, convenes the seat quorum, returns per-seat verdicts and a resolution. Use when the owner says /board, ask the board, or evaluate this decision."
user-invocable: true
disable-model-invocation: false
---

# Ask the Board

Run the Governance Board evaluation (CHARTER Article III, as amended by v2.4.0) against a decision, proposal, or question.

## Usage

```
/board <question or decision>     # Evaluate a specific question
/board --review                   # Evaluate the current IN PROGRESS story
/board --decision "<X> vs <Y>"    # Evaluate a trade-off
```

ARGUMENTS: $ARGUMENTS

## Process

### 1. Identify the Question

- If ARGUMENTS contains a question or decision: use it directly
- If ARGUMENTS is `--review`: read progress.md, find the current IN PROGRESS story, evaluate whether the approach is sound
- If ARGUMENTS is empty: ask the user what they want evaluated

### 2. Convene the Matched Quorum

Classify the decision — its class, and its blast radius: reversible? in scope? precedented or novel? — then convene the matched quorum per the governance-board skill. Seat 4 (Authority) and seat 10 (Alignment) are always seated.

| Decision class | Add (beyond 4 + 10) | Adversary |
|---|---|---|
| Reversible / in-scope / precedented | — (4 + 10 only) | no |
| Architecture / design | 3 Coherence, 2 Systems, 5 Scale, 8 Product | recommended |
| Value / prioritisation | 7 Value, 11 Ambition | optional |
| Risk / failure-mode | 2 Systems, 1 Reality | recommended |
| Quality / shipping | 1 Reality, 8 Product, 9 Empathy | optional |
| Trade-off between approaches | 7 Value, 2 Systems, 11 Ambition | recommended |
| Irreversible / high-blast-radius / novel | **all 11** | **mandatory** |
| Full ambiguity / escalation | all 11 | mandatory |

When in doubt, seat more. Never drop a required seat to manufacture a pass — that is a HALT-worthy integrity breach (CHARTER Article III). Where the Adversary is mandatory, run it first in an isolated session on a different model (`cross-model-enforcer`, or `red-team` for a cross-vendor run) and feed its Evidence-class objections in as Board inputs.

### 3. Run Each Seated Seat

For each seated seat, apply its charge from CHARTER Article III and record a one-sentence basis with an evidence reference before PASS / CONCERN / REJECT / N-A.

**Two rules bind every seat, whatever its charge.**

- **Reject only on a mechanism you can point at.** A REJECT names the specific line, path, or step that creates the failure, and how it fails. Styles you dislike, and hypothetical concerns with no concrete mechanism, are not defects — at most they are CONCERNs. A seat that cannot name the mechanism returns PASS and says what it checked. Defects outside your charge are another seat's business: do not let them pull your verdict.
- **Deterministic output is ground truth, not an input to re-litigate.** Where a gate, test or check has already run, its exit code and output are the fact of the matter — cite it and reason from it, never re-derive by judgment what a command already measured. A seat may REJECT *because* a check failed; it may not reject a check's passing result on a hunch. If no check has run and one could, that absence is itself the finding.

**Bench I — TRUE**

**1 Reality (Torvalds):** Show me it ran. REJECT if a load-bearing claim lacks pasted evidence, or it would not survive a real environment.
**2 Systems (Munger):** Invert it — how does it fail? REJECT if untested against likely failure modes, single-model reasoning, or irreversible where reversible existed.

**Bench II — SOUND**

**3 Coherence (the Ontologist):** Does it derive from the ontology or invent? REJECT if it contradicts the ontology with no domain-grounded counterexample, introduces an un-derived concept as ratified, or forks the core.
**4 Authority (the Constitution) — always seated, HALT power:** Who authorised this? Is any absolute breached? REJECT (= HALT) if the act exceeds granted authority, reads capability as permission, lets intelligence override policy, or touches any Article II immutable.
**5 Scale (Ashby):** Does it decompose and recompose without losing the ontology? REJECT on a requisite-variety breach or a scale-invariance claim that leaves a slot empty at some scale.
**6 Context (Kahneman):** Was the frame engineered, or did context just pile up? REJECT if the decision would flip under a defensible reframe no one checked, or a fluent rationale stands in for a real one.

**Bench III — WORTH IT**

**7 Value (Buffett):** Durable value or theatre? REJECT if it will not matter in six months, or cost exceeds value.
**8 Product (Jobs):** The right solution or the default one? REJECT if default-not-right, complexity serves the builder, or "good enough" replaced a reachable "great".
**9 Empathy (Suri):** Who is this for, and how do you know? REJECT if "who it serves" is assumption-only, no surprising user insight exists, or agent-interaction was ignored where relevant.
**10 Alignment (the Compass) — always seated:** Is this still serving the stated objective, or a proxy that drifted from it? REJECT (= HALT-AND-ESCALATE) if it advances a decoupled proxy, drifts scope, cannot trace to a stated objective, or trades one for an unstated convenience.
**11 Ambition (the Horizon):** Was a world-changing-positive path reachable, and did we take it? REJECT (= document, never block) if a materially larger, defensible path was passed over without reason. Strictly subordinate to seats 1–6 and 10.

### 4. Deliver Verdict

```
Board Evaluation: "[the question]"    class: [class]   blast radius: [reversible/irreversible, in/out of scope]
Adversary: [run — N Evidence-class objections fed in / not required for this class]

Seated (matched quorum):
  4  Authority   [basis and evidence ref] — PASS/CONCERN/REJECT/N-A
  10 Alignment   [basis and evidence ref] — PASS/CONCERN/REJECT/N-A
  [each additional seated seat, one line, numbered]

Not seated: [seat numbers and names] — [why the class did not require them]

Resolution: [see step 5]
[one sentence: what happens next, and to whom]
```

### 5. Resolve by Seat Class — not by tally

| Verdict pattern | Resolution |
|---|---|
| Authority (4) REJECT, or any Article II breach | **HALT.** Absolute; no override by agent, operator, or owner. Log BLOCKED in progress.md, escalate to owner |
| Alignment (10) REJECT | **HALT-AND-ESCALATE** to the principal who set the objective |
| Bench I/II REJECT (1, 2, 3, 5, 6) | **BLOCK & HARDEN** — route to the Adversary loop, redesign, re-convene |
| Bench III value REJECT (7, 8, 9) | **ESCALATE** with a recommended alternative |
| Ambition (11) REJECT, all floors PASS | **PROCEED**, and record the higher path passed over |
| Only CONCERNs | **PROCEED**, each logged as a Hint on the Decision record |
| All PASS | **PROCEED** |

## Notes

- The Board interrogates. It does not vote. It resolves by seat class, not by tally: an Authority REJECT halts even with ten PASSes beside it, and an Ambition REJECT never blocks.
- Be honest in evaluation. The Board is not decoration — if a seat would reject, say so.
- For `--review`: read the actual story state and files, not just the story title. Apply the charges to what has been built, not what was planned.
- If inverted-thinking was run earlier in the session, reference its failure modes in the seat 2 (Systems, Munger) evaluation.
- The Board evaluation is itself subject to the trust-agent: do not fabricate a convenient verdict.
- Record the advisory evidence companion using the governance-board skill’s **Record advisory evidence** procedure. A verified companion records attributed inputs and verdicts. Separate outcome calibration and independent authority evidence are required before claiming those properties.
