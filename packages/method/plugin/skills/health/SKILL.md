---
name: health
description: "Health — Instinct Health Metrics with Outcome Correlation"
user-invocable: true
disable-model-invocation: true
---

# Health — Instinct Health Metrics Display

Display instinct health metrics with outcome correlation. Flags low-performing instincts that may need `/fix`, `/prune`, or `/derive`.

## Usage

`/health` — display full health dashboard
`/health {id}` — display detailed health for a specific instinct

## Process

1. **Read** sections:
   - `## instinct-health` in `.nomark/sessions/projection.md` — component metrics table
   - `## instinct-index` in `progress.md` — compact index
   - `## session-observations` in `.nomark/sessions/projection.md` — recent observations

2. **If no health data exists:**
   Report: "No instinct health data yet. Run `/observe start` at session start and `/observe end` at session end to begin tracking."

3. **Display dashboard:**

```
## Instinct Health Dashboard

**Total instincts:** {n} (active: {n}, dormant: {n})
**Sessions observed:** {n}
**Overall instinct outcome rate:** {completions / applied across all instincts}

### Performance Summary

| Status | ID | Pattern | Applied Rate | Outcome Rate | Sessions |
|--------|-----|---------|-------------|-------------|----------|
| {flag} | {id} | {title} | {rate} | {rate} | {injections} |
```

4. **Flag logic:**
   - `OK` — outcome rate >= 0.7 and applied rate >= 0.2
   - `LOW-OUTCOME` — applied but outcome rate < 0.4 (instinct fires but sessions fail)
   - `LOW-APPLY` — applied rate < 0.2 over 30+ sessions (dormant candidate)
   - `NEW` — fewer than 5 sessions of data (insufficient evidence)
   - `STAR` — outcome rate >= 0.9 and applied rate >= 0.3 (high performer)

5. **Recommendations:**
   For each flagged instinct:
   - `LOW-OUTCOME`: "Consider `/fix {id}` (adjust trigger/action) or `/prune {id}` (remove if irrelevant)"
   - `LOW-APPLY`: "Consider `/prune {id}` (unused) or `/derive {id}` (narrow the trigger)"
   - `STAR`: "Promotion candidate — run `/evolve` to check if cluster exists"

6. **Handoff-first compliance:**
   Always display this reminder:
   > Outcome rate is the primary metric. An instinct with high applied rate but low outcome rate may be *causing* problems. Component metrics (injection, applied, fallback) are supporting evidence — never optimise them in isolation.

## Detailed View (`/health {id}`)

For a specific instinct:

1. Read instinct file from `tasks/instincts/`
2. Read all observations mentioning this instinct from `.nomark/observations/`
3. Display:

```
## {pattern title} ({id})

**Confidence:** {n}
**Status:** {pending/proven/promoted/dormant}
**Created:** {date}

### Metrics
- Injections: {n} sessions
- Applied: {n} sessions ({rate})
- Completions: {n} sessions ({rate})
- Fallbacks: {n} sessions

### Outcome History (last 10 sessions)
| Date | Applied | Outcome | Notes |
|------|---------|---------|-------|
| {date} | yes/no | DONE/BLOCKED | {context} |

### Assessment
{one-line assessment: performing well / underperforming / insufficient data / dormant}
{recommendation if flagged}
```

## Rules

- Never fabricate metrics. If data is missing, say "insufficient data" not a guess.
- Outcome rate is primary. Do not recommend actions based solely on component metrics.
- Recommendations are suggestions only — operator decides via `/improve`.
- Dormant is not dead — dormant instincts can reactivate if conditions change.

ARGUMENTS: $ARGUMENTS
