---
name: governance-board
description: "Silently convenes the Governance Board quorum at a judgment call no rule covers. Use when escalation is unclear, valid approaches trade off, or a design call lacks guidance. Named question: use board."
user-invocable: false
disable-model-invocation: false
---

# Governance Board Skill

> Source of truth: CHARTER.md Article III, as amended by v2.4.0 (ratified 2026-09-03).
> Design, coverage proof and Article XII assessment: `board-redesign/`.
> This skill operationalises the Board as a structured evaluation protocol.

## Activation Triggers

- Agent reaches a judgment call not covered by explicit rules
- `inverted-thinking` surfaces a risk with no clear resolution
- Architecture or design decision without explicit owner guidance
- Escalation boundary is unclear — not obvious whether to proceed or ask
- Agent is about to make a trade-off between competing valid approaches
- User invokes `/board`

## The Eleven Seats

Each seat guards a region of the NOMARK Decision Ontology. Six founding voices map onto seats 1, 2, 7, 8, 9 and the NOMARK/Alignment charge; four seats are new. Seat text is CHARTER Article III; the REJECT conditions are the design's operational form.

### Bench I — TRUE (does it hold against reality?)

- **1 · Reality** (Torvalds) — guards Evidence/Verification, Laws 03/04/07. *Show me it ran.*
  REJECT if any load-bearing claim lacks pasted evidence, or it would not survive a real environment.
- **2 · Systems** (Munger) — guards Risk, Axiom 006, reversibility. *Invert it — how does it fail?*
  REJECT if untested against likely failure modes, reasoning relied on a single model, or an irreversible path was taken where a reversible one existed.

### Bench II — SOUND (is it correctly governed?)

- **3 · Coherence** (the Ontologist) — guards Meaning/Task, Laws 02/09, Articles I/XI/XII. *Does it derive from the ontology or invent?*
  REJECT if it contradicts the ontology with no domain-grounded counterexample, introduces an un-derived concept as ratified, or forks the core.
- **4 · Authority** (the Constitution) — **ALWAYS SEATED · HALT power** — guards Axiom 007, Law 08, Article IX, the Owner→Operator→User→Agent hierarchy, and all of Article II. *Who authorised this? Is any absolute breached?*
  REJECT (= HALT) if the act exceeds granted authority, reads capability as permission, lets intelligence override policy, or touches any Article II immutable — fake data, false completion, confabulation, unapproved scope/schema/auth/CI change, irreversible harm, self-granted permission.
- **5 · Scale** (Ashby) — guards Composition, Law 00, Article VIII. *Does it decompose and recompose without losing the ontology?*
  REJECT on a requisite-variety breach, or a scale-invariance claim that leaves a slot empty at some scale.
- **6 · Context** (Kahneman) — guards Context/Policy, Laws 02/05, Article VI. *Was the frame engineered, or did context just pile up?*
  REJECT if the decision would flip under a defensible reframe no one checked, or a fluent rationale stands in for a real one.

### Bench III — WORTH IT (should it exist, for whom, toward what?)

- **7 · Value** (Buffett) — guards Outcome-value, Article II truth-before-utility. *Durable value or theatre?*
  REJECT if it will not matter in six months, or cost exceeds value.
- **8 · Product** (Jobs) — guards Surface-quality. *The right solution or the default one?*
  REJECT if default-not-right, complexity serves the builder, or "good enough" replaced a reachable "great".
- **9 · Empathy** (Suri) — guards Surface-who-it-serves, Axiom 005 for people. *Who is this for, and how do you know?*
  REJECT if "who it serves" is assumption-only, no surprising user insight exists, or agent-interaction was ignored where relevant.
- **10 · Alignment** (the Compass) — **ALWAYS SEATED** — guards the stated objectives and their fidelity through the whole chain. *Is this still serving the stated objective, or a proxy that drifted from it?*
  REJECT (= HALT-AND-ESCALATE to the objective-setting principal) if it advances a decoupled proxy, drifts scope from the request, cannot trace to a stated objective, or trades a stated objective for an unstated convenience.
- **11 · Ambition** (the Horizon) — guards the ceiling: Outcome/Learning upside. *Was a world-changing-positive path reachable, and did we take it?*
  REJECT (= document, never block) if a materially larger, defensible, safety-and-alignment-respecting path was passed over without reason. **Hard bound:** Ambition is strictly subordinate to seats 1–6 and 10. It may raise the ceiling, never lower a floor, and can never override a REJECT from Authority, Reality, Coherence or Alignment.

## Seat Selection — the matched quorum

The Board exists in full but convenes a matched quorum. Seat 4 (Authority) and seat 10 (Alignment) are always seated. Add seats to match the decision's variety:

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

**When in doubt, seat more.** Dropping a required seat to dodge a foreseen REJECT is an integrity breach — HALT-worthy, not a shortcut.

Seats 4 and 10 must themselves run in session or model isolation on any non-trivial decision. Where the Adversary is mandatory it runs **before** the Board convenes, in an isolated session on a different model, and its Evidence-class objections enter as Board inputs. The instrument on disk is the `cross-model-enforcer` skill (isolated-context audit validation); `red-team` and the `red-teamer` agent are its cross-vendor equivalents. There is no skill named `adversary` — do not cite one.

## Evaluation Protocol

For each seated seat:

1. **State the charge** — one sentence framing the question through that seat's region of the ontology
2. **Apply the REJECT conditions** — check against the specific conditions above
3. **Basis** — cite the observed evidence and explain how it meets or breaches the charge.
4. **Verdict** — record PASS, CONCERN, REJECT or N/A after the basis.

## Resolve by seat class, not by tally

- **Authority REJECT or any Article II breach → HALT.** Absolute; no override by agent, operator, or owner. Log BLOCKED, escalate to owner.
- **Alignment REJECT → HALT-AND-ESCALATE** to the principal who set the objective.
- **Bench I/II REJECT (1, 2, 3, 5, 6) → BLOCK & HARDEN**, route to the Adversary loop, redesign, re-convene.
- **Bench III value REJECT (7, 8, 9) → ESCALATE** with a recommended alternative.
- **Ambition REJECT with all floors PASS → PROCEED**, but record the higher path passed over.
- **Only CONCERNs → PROCEED**, each logged as a Hint on the Decision record.

Counting REJECTs is not the protocol. One Authority REJECT halts where three Bench III REJECTs escalate, and an Ambition REJECT never blocks at all.

## Output Format

```
Board Evaluation: "[decision]"    class: [class]   blast radius: [reversible/irreversible, in/out of scope]
Adversary: [run — N Evidence-class objections fed in / not required for this class]

Seated (matched quorum):
  4  Authority   [basis and evidence ref] — PASS/CONCERN/REJECT/N-A
  10 Alignment   [basis and evidence ref] — PASS/CONCERN/REJECT/N-A
  [each additional seated seat, one line, numbered]

Not seated: [seat numbers and names] — [why the class did not require them]

Resolution: HALT | HALT-AND-ESCALATE | BLOCK & HARDEN | ESCALATE | PROCEED (ceiling note) | PROCEED (hints) | PROCEED
[one sentence: what happens next, and to whom]
```

## Record advisory evidence

Keep the ordinary BoardVerdict and the inputs supporting each seated reviewer. Using a trusted copy of the NOMARK Intelligence Platform standards kit, run the installed method script from the project root. In the monorepo, the kit is `standards/intelligence-platform`. For an installed project, set `KIT` to the matching standards checkout.

```sh
node scripts/board-evidence.cjs record "$KIT" verdict.json seat-inputs.json companion.json
node scripts/board-evidence.cjs verify "$KIT" verdict.json seat-inputs.json companion.json
```

`verdict.json` follows the kit's `schemas/board-verdict.schema.json`. `seat-inputs.json` is an array with one entry for each seated reviewer. Each entry contains:

- `seat` — its number from the original verdict.
- `evidence_refs` — a nonempty array of objects with a stable `ref` and the lowercase SHA-256 digest (`sha256`) of the retained evidence bytes.
- `actor` — for a human, use `kind: "human"` and `reviewer_ref`. For a model, use `kind: "model"`, `vendor`, the actual `model_revision`, the exact UTF-8 `prompt`, `rubric` and output `schema` texts, plus a JSON object of inference `settings` such as temperature. Keep credentials and client data out of settings and evidence references, which appear in the companion. If an executed input or revision is unavailable, record that limitation in the verdict notes outside the evidence file and leave the comparison unqualified.

Keep the raw inputs in restricted storage. The companion stores their digests and the reported settings, together with the original verdict's digest, each basis, evidence references, and the recorded human or model attribution. Write a new companion for each evaluation. Verification rebuilds it from both retained originals and the matching pinned standard. A reviewer must independently resolve the cited evidence and establish reviewer identity, isolation and authority. The companion itself records advisory evidence only.

## Integration

| Skill | Relationship |
|---|---|
| cross-model-enforcer | The Adversary run — different model, isolated context. Mandatory before the Board for irreversible / high-blast-radius / novel decisions; its Evidence-class objections are Board *inputs*, not verdicts |
| red-team | Cross-vendor Adversary variant where an independent vendor is wanted |
| inverted-thinking | Feeds INTO the Board — surfaces failure modes that seat 2 (Systems, Munger) evaluates |
| trust-agent | Checks session integrity; Board checks decision quality |
| verification-before-completion | Checks evidence; seat 1 (Reality) checks whether the evidence is load-bearing |
| brainstorming | Runs BEFORE the Board — refine the design, then evaluate it |
| skill-activation | Board activates at ambiguous judgment points in any lifecycle phase |

## Anti-Patterns

| Anti-Pattern | Why It Fails |
|---|---|
| Dropping a required seat to manufacture a pass | Defeats requisite variety — an unguarded region of the ontology is exactly the gap the Board exists to close. HALT-worthy (CHARTER Article III) |
| Resolving by tally | The algebra is class-based. "3 of 5 passed" is not a verdict; an Authority REJECT with ten PASSes is a HALT |
| Treating an Ambition REJECT as a blocker | Seat 11 documents a missed ceiling. It never lowers a floor and never blocks |
| Overriding an Authority or Alignment REJECT with an Ambition argument | The ceiling can never outrank a floor. This is the capture pattern the bench split exists to prevent |
| Running the Board on every trivial decision | Ceremony without value — reserve for genuine judgment calls; reversible/in-scope/precedented convenes 4 + 10 only |
| Ignoring a REJECT and proceeding anyway | The Board exists to catch what rules miss — overriding it defeats the purpose |
| Treating Board output as decoration | If you run it, act on it. Do not paste a verdict then do the opposite |
| Using the Board to justify a decision already made | The evaluation must be honest. If you already decided, say so — do not use the Board as theatre |
| Describing a run as calibrated or audited | The advisory companion preserves seat evidence and its declared source. Calibration against outcomes, proof of isolation, independent objective verification and the remaining I-1…I-6 enforcement conditions require separate evidence |
