---
name: improve
description: "Improve — Manual Instinct Improvement Workflow with Outcome Evidence"
user-invocable: true
disable-model-invocation: true
---

# Improve — Manual Instinct Improvement Workflow

Identify the lowest-performing instinct by outcome correlation, suggest a typed action (FIX/PRUNE/DERIVE), and require operator approval. The operator IS the improvement loop — zero autonomous behaviour.

## Usage

`/improve` — identify and suggest improvement for worst performer
`/improve {id}` — suggest improvement for a specific instinct

## Preconditions

1. `## instinct-health` must exist in `.nomark/sessions/projection.md` with at least 5 sessions of data
2. If no health data: report "Insufficient data. Run `/observe` for at least 5 sessions before using `/improve`."

## Process

### Step 1: Identify Target

**If no argument:**
1. Read `## instinct-health` from `.nomark/sessions/projection.md`
2. Filter to instincts with >= 5 sessions of injection data (sufficient evidence)
3. Sort by **Outcome Rate** ascending (worst performers first)
4. Select the lowest outcome rate instinct
5. If all instincts have outcome rate >= 0.7: report "All instincts performing well. No improvement needed."

**If argument provided:**
1. Read health data for the specified instinct ID
2. If not found: report error and stop

### Step 2: Gather Evidence

1. Read the instinct file from `tasks/instincts/`
2. Read recent observations mentioning this instinct from `.nomark/observations/`
3. Read lineage from `.nomark/instinct-lineage.md` for this ID
4. Compile evidence package:
   - Current trigger and action text
   - Outcome rate with session count
   - Applied rate
   - Last 5 sessions where applied, with outcomes
   - Lineage history (any prior FIX/DERIVE operations)

### Step 3: Suggest Action

Based on the evidence, suggest ONE of:

**FIX** — when the pattern is valid but trigger or action is wrong:
- Outcome rate < 0.4 but applied rate >= 0.3 (fires often, sessions fail)
- Evidence shows the instinct fires in wrong contexts OR the action is incomplete
- Suggest: "The trigger fires too broadly / the action misses step X"

**PRUNE** — when the instinct is irrelevant or counterproductive:
- Outcome rate < 0.3 AND applied rate < 0.2 (rarely fires, fails when it does)
- OR: outcome rate consistently < 0.3 across 10+ sessions
- Evidence shows the pattern is no longer relevant to current work
- Suggest: "This instinct hasn't contributed to session success in {n} sessions"

**DERIVE** — when the instinct is too broad and needs specialisation:
- Outcome rate is mixed (0.3–0.6) with clear pattern of success in specific contexts
- Evidence shows it works for domain X but fails for domain Y
- Suggest: "Derive a specialised variant for {specific context}"

### Step 4: Present to Operator

```
## Improvement Suggestion

**Target:** {id} — {pattern title}
**Current performance:**
- Outcome rate: {rate} ({completions}/{applied} sessions)
- Applied rate: {rate} ({applied}/{injections} sessions)
- Data from: {n} sessions

**Evidence:**
{last 5 applied sessions with outcomes}

**Lineage:** {prior operations or "first version"}

**Suggested action:** {FIX / PRUNE / DERIVE}
**Reasoning:** {why this action, traced to outcome data}
**Proposed change:** {specific — what to fix, why to prune, what to derive}

**Approve?** (y/n/alternative)
- `y` — execute the suggested action via `/fix`, `/prune`, or `/derive`
- `n` — skip, no action taken (logged)
- Or suggest a different action
```

### Step 5: Execute (only if approved)

1. If approved, run the appropriate command:
   - FIX: execute `/fix {id}` with the proposed change
   - PRUNE: execute `/prune {id}` (manual prune with reason)
   - DERIVE: execute `/derive {id}` with the proposed specialisation
2. The typed operation handles its own lineage entry, confidence update, etc.

### Step 6: Log

Append to `.nomark/improvement-log.md`:

```markdown
## {ISO date} — {id}

**Action:** {FIX/PRUNE/DERIVE}
**Decision:** {approved/rejected/alternative}
**Outcome rate at time:** {rate}
**Applied rate at time:** {rate}
**Reasoning:** {one line}
**Operator response:** {what they said}
```

If the log file doesn't exist, create it with a header:

```markdown
# Improvement Log

> Append-only log of `/improve` iterations. Every suggestion and decision recorded.
> Operator is the improvement loop. No autonomous evolution.
```

Always log — approved AND rejected. The rejection pattern is as valuable as the acceptance.

## Rules

- **Zero autonomous behaviour.** Never execute FIX/PRUNE/DERIVE without operator approval.
- **Outcome-first.** Every suggestion must trace to outcome rate data. "Low confidence" alone is not sufficient — confidence is a component metric.
- **Handoff-first compliance.** Never suggest optimising a component metric (injection rate, applied rate) without showing the outcome rate impact.
- **One suggestion at a time.** Don't overwhelm with a list. Identify the single worst performer and focus.
- **Log everything.** Approved and rejected. The log is the audit trail of the improvement loop.
- **Insufficient data = no action.** Never suggest actions on instincts with < 5 sessions of data.

## Bounded code maintenance

For `/improve maintenance`, read `references/bounded-maintenance.md`. Use `node scripts/bounded-improvement.cjs` for the local sensor, one-target plan and before/after review. This explicit mode is separate from instinct health; the existing wave actuator and current task authority still govern execution. One open loop PR blocks another; feedback remains pending owner review and cannot promote itself into policy.

ARGUMENTS: $ARGUMENTS
