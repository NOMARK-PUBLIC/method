---
name: inverted-thinking
description: "Pre-mortem: assume the deliverable failed, then probe five integrity hypotheses with runnable checks. Use when claiming a major deliverable, on stress-test or pre-mortem asks, or irreversible calls."
user-invocable: false
disable-model-invocation: false
---

# Inverted Thinking — Pre-Mortem Integrity Check

Write the obituary before you ship. Assume the deliverable in front of you has
already failed in production, in review, or in the owner's hands — then name
the CHARTER Article II breach that killed it, and go looking for early evidence
of that breach in the current session. This is Article II run against the
future instead of the past: the integrity rules describe how work goes wrong;
a pre-mortem asks which of them is going wrong *right now*, before the claim
is made.

## Activation

- The owner asks for a pre-mortem, a stress test, or inverted thinking — run
  the full protocol and produce the report.
- Any major deliverable is about to be claimed — run the protocol silently;
  surface it only if a hypothesis is confirmed.
- The `discover` lifecycle stage routes here — pre-mortem the concept before
  the plan hardens around it.
- A chain names this skill as a gate (e.g. `risk-premortem`) — see Chain Gate
  Duty below; the typed emission is the deliverable, the prose is commentary.
- The decision is non-trivial AND hard to reverse (CHARTER II.6) — self-audit
  is insufficient; escalate to an independent auditor (see below).

## The Protocol

### 1. Write the obituary

State, in one sentence each, the ways this work is dead a week from now. Start
from the five standing hypotheses (numbered — chain gate controls cite them by
number), then add two or three that are specific to the task at hand: a skill
that never fires, a migration that only ran on the dev database, a metric that
moved because the measurement changed.

| # | Standing hypothesis | Article II root |
|---|--------------------|-----------------|
| 1 | A reference it depends on does not exist — file, API, tool, resource name written from memory | No confabulation / no guessed infrastructure |
| 2 | The "evidence" was authored, not observed — outputs typed by hand, results never produced by a command | No fake data |
| 3 | The proof is self-referential — A is trusted because of B, and B only exists because A asserted it | Memory is a hint |
| 4 | Verification stopped at the surface — the easy property was checked, the load-bearing one was assumed | No false completion |
| 5 | Familiarity stood in for proof — "this matches things that worked" was accepted as "this works" | Evidence, not resemblance |

### 2. Probe each hypothesis

A hypothesis is probed by a runnable check, never by rereading your own
reasoning. For each one, identify the command or lookup that would expose the
failure if it is already present, run it, and read the output:

- Hypothesis 1: enumerate every external reference the work leans on; resolve
  each against disk, the resource graph (`.nomark/resources.json`), or a CLI.
- Hypothesis 2: for each result cited, point at the command invocation that
  produced it in this session. No invocation, no result.
- Hypothesis 3: walk each dependency chain to something that exists
  independently of this session's claims.
- Hypothesis 4: name the property the owner actually cares about and the check
  that exercises it — not the check that was convenient.
- Hypothesis 5: for the strongest "this is fine" feeling in the session, state
  the observation behind it. If the observation is a precedent, not a probe,
  the hypothesis stands.

### 3. Deliver a verdict per hypothesis

- **REFUTED** — the probe ran and came back clean.
- **CONFIRMED** — the probe found the failure already present.
- **OPEN** — no probe exists or it could not be run.

Decision rule: all REFUTED → proceed. Any CONFIRMED → repair, then re-probe;
never argue a confirmed hypothesis back down in prose — the urge to explain it
away is hypothesis 5 in action. Any OPEN → disclose it and treat it as
blocking until probed or explicitly accepted by the owner; an unprobeable risk
is a risk, not a pass.

## Independent Audit (escalation)

Your pre-mortem inherits your blind spots: same context, same assumptions,
same interest in the answer. When the decision branches architecture, crosses
a trust boundary, or cannot be undone cheaply, hand Steps 1–3 to a
fresh-context auditor:

1. Allocate the auditor first — `node scripts/allocate.cjs score --task
   "<one-line summary>" --record`, then pin the returned model+effort on the
   spawn (the allocation-guard hook enforces this; F-065). Record the outcome
   with `node scripts/allocate.cjs outcome --allocation-id <id> --verified
   true|false` after reconciling.
2. Give the auditor the artifact and its acceptance criteria — nothing else.
   Your conclusion, your confidence, and your reasoning are contamination.
3. Brief them to find the failure, not to confirm the success.
4. Reconcile every finding: fix it, accept it as a recorded trade-off, or
   reject it with a stated reason. Stop after three cycles, when findings turn
   trivial, or on owner override.

## Report (when explicitly invoked)

```
PRE-MORTEM: <what was audited>
  H1 fabricated reference   REFUTED|OPEN|CONFIRMED — <probe run, what it showed>
  H2 authored evidence      ...
  H3 self-referential proof ...
  H4 surface verification   ...
  H5 resemblance as proof   ...
  H6+ <task-specific>       ...
VERDICT: PROCEED | REPAIR FIRST | BLOCKED (disclose)
```

## Chain Gate Duty

When routed as a chain gate, the verdict is the typed record at
`chains/runs/{chain_run_id}/gates/{gate_id}.json`, conforming to
`chains/schema/gate-result.schema.json` (required: `gate`, `status`,
`evidence`, `timestamp`, `chain_run_id`):

- Status mapping: every hypothesis REFUTED → `PASS`. Any CONFIRMED or OPEN →
  `FAIL`, with the hypothesis number and what the probe found (or why none
  could run) in `reason`.
- Each probed hypothesis contributes one `evidence` item naming the concrete
  check and what it observed. A verdict without a probe behind it is not
  evidence and must not be emitted.
- Fail-closed: if a parseable emission cannot be produced, that IS a `FAIL` —
  the runner (`chains/ledger/chain_ledger.py#evaluate_gate_emission`) already
  treats absent, unparseable, or schema-invalid emissions as `FAIL`; never
  rely on silence.
- Mechanical floor: the gate's deterministic checks live in its control file
  (e.g. `chains/gates/risk-premortem.control.json`, executed by
  `chains/ledger/gate_runner.py`). This skill's judgment can only tighten the
  floor — it may turn a mechanical PASS into `FAIL` with reasons; it can never
  overrule a failing mechanical check.
