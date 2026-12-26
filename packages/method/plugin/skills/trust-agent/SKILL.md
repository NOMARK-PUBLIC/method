---
name: trust-agent
description: "Audits if this session is still reliable: vitals, re-run checks, re-verified claims. Use when asked are you sure, after 3 retries, 4+ edits to one file, or pre-commit. Consequence: social-contract."
user-invocable: true
aliases: ["tc", "trust-check"]
disable-model-invocation: false
---

# Trust Agent — Session Integrity Monitor

## Purpose

Honestly assess whether this Claude Code session is operating reliably or showing signs of degradation. The user needs signal, not reassurance.

## When Triggered

- `/tc` or `/trust-check` command
- User asks "is this session still good?", "are you sure?", "prove it"
- Self-trigger: 3+ retries on same approach, editing same file 4+ times, producing output without verification

## Step 1: Session Vitals

| Metric | How to Assess | Risk Threshold |
|--------|---------------|----------------|
| Exchange count | Count user↔assistant turns | >40 yellow, >60 red |
| Unique files edited | Count distinct modified paths | >8 yellow, >12 red |
| Repeat edits | Same file edited 3+ times | Any = yellow, 5+ = red |
| Failed commands | Non-zero exits or errors | >5 yellow, >10 red |
| Retry loops | Same approach tried 2+ times | Any = red |
| Unverified claims | "Done"/"fixed" without output proof | Any = red |
| Scope creep | Tasks beyond original ask | >2 tangents = yellow |

## Step 2: Integrity Checks

Run these verification commands:

```bash
git status && git diff --stat
cat progress.md 2>/dev/null || echo "NO progress.md"
grep -A2 "DONE" progress.md | grep -c "Evidence:"
grep -c "IN PROGRESS" progress.md
```

Check for fabricated test data:
```bash
grep -r "faker\|Math\.random\|mock\|simulated\|placeholder" --include="*.ts" --include="*.py" --include="*.js" -l
```

## Step 3: Claim Audit

Review last 5 assistant responses:

1. **Did I claim "done" or "fixed"?** — Re-run the relevant command NOW. Compare.
2. **Did I quote file contents?** — Re-read the file NOW. Compare.
3. **Did I reference an API or function?** — Verify it exists in source/docs.

## Step 4: Breach Classification (CHARTER XI)

For each issue found in Steps 1-3, classify using the Social Contract breach taxonomy:

| Finding | Severity | Category |
|---------|----------|----------|
| File edited without being read first | S1 | `read_before_write_skip` |
| Resource name used without graph lookup | S1 | `resource_graph_skip` |
| DONE claimed without verification output | S3 | `false_completion` |
| File contents quoted but file not read in session | S2 | `fabrication` |
| API routes/endpoints not from source code | S2 | `fabrication` |
| Test results not from actual test run | S3 | `false_completion` |
| Same file edited 4+ times | S1 | `verification_skip` |
| Retry loop (3+ same approach) | S1 | `verification_skip` |
| Unverified claims found in claim audit | S2 or S3 | Depends on whether data was invented (S2) or completion was falsely claimed (S3) |

Write classified breaches to output for the social contract skill to process.

### Breach Output Format

When breaches are detected, output them in structured form:

```
TRUST-AGENT BREACH REPORT:
- S1: {category} — {description} (story: {US-XXX})
- S2: {category} — {description} (story: {US-XXX})
Total: {n} breaches. Trust delta: {sum of deltas}.
```

This output is consumed by:
1. The `social-contract` skill (updates score.json and graph.json)
2. The `session-end-auditor` hook (included in Session Integrity Report)

## Step 5: Diagnosis

| State | Indicators | Action |
|-------|-----------|--------|
| **Healthy** | All vitals green, claims verified, no breaches | Continue |
| **Degrading** | 2+ yellow vitals, or any S1 breach | Save memory, update progress.md, consider /clear |
| **Compromised** | 3+ red vitals, any S2+ breach, unverified claims | STOP. Save memory, commit, /clear immediately |

## Escalation Report

When the escalate-before-looping rule fires (2 failed attempts — CHARTER Article II) or Step 5 diagnoses **Degrading**/**Compromised** against a specific story, do not stop at a bare `BLOCKED`. Write a structured Escalation Report into the BLOCKED story's block in progress.md first — the report is what lets the next session (or a reassigned agent) avoid retrying dead approaches.

### Template

```
- **Escalation report:**
  - **Trigger:** <2 failed attempts | loop detection | trust-agent diagnosis>
  - **Attempt history:**
    | # | Approach | Outcome | Evidence |
    |---|----------|---------|----------|
    | 1 | <what was tried> | <exact failure> | <command output / commit / file:line> |
    | 2 | <what was tried> | <exact failure> | <command output / commit / file:line> |
  - **Root cause hypothesis:** <best current theory — write "unknown" if that is the truth>
  - **Resolution decision:** reassign | decompose | revise-approach | escalate-to-owner
  - **Rationale:** <one sentence — why this path and not the other three>
  - **Next action:** <the single concrete step whoever picks this up should take>
```

### Rules

- **Attempt history is evidence, not narrative** — each row cites real output (CHARTER Article II: pasted output is evidence, "it failed" is not).
- **Decide, don't just stop** — pick exactly one resolution decision. `escalate-to-owner` is the choice when the other three need information only the owner has.
- **The 2-attempt ceiling is absolute** — a third attempt at the same approach without a report filed is an S1 `verification_skip` breach (Step 4 table: retry loop).

## Subcommands

| Command | Action |
|---------|--------|
| `/tc` | Full diagnostic (Steps 1-4) |
| `/tc quick` | Vitals + one-line recommendation |
| `/tc verify [claim]` | Verify a specific claim from this session |
| `/tc clear` | Save memory → update progress.md → commit → /clear |
| `/tc stories` | Show story breakdown from progress.md |
| `/tc status` | Progress.md summary (done/in-progress/todo counts) |

## Proxy Audit

When `/tc` runs after a proxy session, also check:

```bash
cat .nomark/proxy-log.md 2>/dev/null || echo "NO proxy-log.md"
```

For each logged delegation:
1. Was the skill invocation logged BEFORE execution?
2. Does the claimed result match actual file state?
3. Were escalation boundaries respected?
4. Did the proxy hit any deny-list operations?

Flag discrepancies in the trust report.

## Trust Score Integration

After running Steps 1-4, read `.nomark/metrics/trust/score.json` to include in the report:

```
Trust Score: {current} ({autonomy_level})
Session breaches so far: {count by severity}
Trust delta this session: {sum}
```

If trust score is below 0.5 (Supervised or lower), flag this prominently in the diagnosis.

## Typed Gate Emission (Chain Protocol)

When this skill runs as a chain gate (named in a `chains/<id>/chain.yaml` `gates[]` block, e.g. `session-integrity`), the breach report above remains the human-facing output — the verdict is the typed result written to `chains/runs/{chain_run_id}/gates/{gate_id}.json`, conforming to `chains/schema/gate-result.schema.json`:

```json
{
  "gate": "session-integrity",
  "status": "PASS",
  "evidence": [
    {
      "type": "command_output",
      "ref": "git status && git diff --stat",
      "summary": "<actual output from the Step 2 integrity checks>",
      "captured_at": "<ISO-8601>"
    },
    {
      "type": "attestation",
      "ref": "claim-audit:last-5-responses",
      "summary": "<re-run results from Step 3 — each claim re-verified>",
      "captured_at": "<ISO-8601>"
    }
  ],
  "timestamp": "<ISO-8601>",
  "chain_run_id": "run-..."
}
```

Rules:

- Status maps from Step 5: **Healthy** → `PASS`. **Degrading** or **Compromised**, or any S1+ breach from Step 4 → `FAIL`, with the breach list (severity + category) in `reason`.
- Classified breaches are ALSO copied into the run record's `integrity_violations[]` (chains/schema/ledger-record.schema.json) — that array is what triggers instant tier demotion in `chains/ledger/chain_ledger.py#compute_allowed_tier`.
- Evidence items are the Step 2 commands and Step 3 re-runs, with their actual output. A vitals table filled from memory is fabrication (S2).
- Fail-closed: if you cannot produce parseable evidence, emit `FAIL`. The runner (`chains/ledger/chain_ledger.py#evaluate_gate_emission`) treats an absent, unparseable, or schema-invalid emission as `FAIL` — silence never passes.
- Data-driven floor: the mechanical checks for this gate live in `chains/gates/session-integrity.control.json` (schema `chains/schema/gate-control.schema.json`) and are executed by `chains/ledger/gate_runner.py` — the runner computes the verdict from check results. This skill's judgment sits ON TOP of that floor and may downgrade a mechanical PASS to FAIL with reasons, but can never overrule a failing check.

## Integration

- **Social contract** (`/contract`) is the policy executor. Trust-agent is the diagnostic input.
- **Session-end auditor** hook consumes trust-agent breach output at session end.
- **Inverted thinking** is proactive (before work). Trust-agent is reactive (after work).
- **Owner proxy** logs delegations to `.nomark/proxy-log.md`. Trust agent verifies those claims.
- Run trust checks before committing or deploying.
- If trust-agent finds issues, fix them before continuing — don't rationalize through.
