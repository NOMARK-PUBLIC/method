---
name: observe
description: "Records session-start and session-end instinct observations and outcome rates in the session projection. Use when /observe start or end runs. To change confidence, use learn-confirm or learn-reject."
user-invocable: true
disable-model-invocation: false
---

# Observe — Session Instinct Observations

Record which instincts are available at session start and which were applied at session end, linked to session outcomes. Feeds the instinct health metrics system.

## Usage

`/observe start` — record session-start observation
`/observe end` — record session-end observation

If no argument, infer from context: session start if no `## session-observations` section exists yet in `.nomark/sessions/projection.md`, otherwise session end.

## Session-Start Observation

1. **Read** `tasks/instincts/index.json`
2. **Count** instincts by status: pending, proven, promoted, dormant
3. **Read** progress.md to identify current task scope (feature ID, story count, complexity)
4. **Write** to `.nomark/sessions/projection.md` under `## session-observations` (git-ignored; progress.md is read, never written, by observation):

```markdown
## session-observations

### Session {YYYY-MM-DD}

**Start:** {ISO timestamp}
**Available instincts:** {total} (proven: {n}, pending: {n}, promoted: {n}, dormant: {n})
**Task scope:** {feature ID} — {story count} stories ({trivial}/{moderate}/{complex})
**Instincts loaded:**
- {id}: {pattern title} [confidence: {n}]
- {id}: {pattern title} [confidence: {n}]
...
```

Only list instincts with confidence >= 0.3 (active instincts, not expired).

## Session-End Observation

1. **Read** the session-start observation from `.nomark/sessions/projection.md` `## session-observations`
2. **Scan** the current session for instinct application:
   - Was an instinct's trigger condition encountered?
   - Was the instinct's action followed? (applied = yes)
   - Was the instinct's action bypassed or contradicted? (fallback = yes)
   - Was the instinct available but its trigger never fired? (injection only)
3. **Determine session outcome:**
   - Read progress.md story statuses
   - Count: stories completed this session, stories BLOCKED, stories still IN PROGRESS
   - Overall outcome: `DONE` (all planned stories completed), `PARTIAL` (some done), `BLOCKED` (one or more blocked), `IN PROGRESS` (work continues)
4. **Write** end observation to the same session block:

```markdown
**End:** {ISO timestamp}
**Outcome:** {DONE|PARTIAL|BLOCKED|IN PROGRESS}
**Stories:** {completed}/{total} ({blocked} blocked)
**Instinct application:**
| ID | Pattern | Injected | Applied | Completion | Fallback |
|----|---------|----------|---------|------------|----------|
| {id} | {title} | yes | yes/no | DONE/BLOCKED | yes/no |
```

- **Injected:** instinct was loaded into context (always yes for listed instincts)
- **Applied:** instinct's action was followed during the session
- **Completion:** session outcome for stories where this instinct was relevant
- **Fallback:** instinct was available but a different approach was used

5. **Update** `## instinct-health` in `.nomark/sessions/projection.md` (see component metrics below)
6. **Update** `## instinct-index` section (see tier 1 index below)
7. **Archive** the observation to `.nomark/observations/{YYYY-MM-DD}.md`
   - If file exists for today, append. Otherwise create.
   - Archive is append-only. Never edit past entries.

## Component Metrics (## instinct-health)

Maintained in `.nomark/sessions/projection.md` (git-ignored, per checkout). Updated at session end.

```markdown
## instinct-health

| ID | Pattern | Injections | Applied | Completions | Fallbacks | Applied Rate | Outcome Rate | Status |
|----|---------|------------|---------|-------------|-----------|-------------|-------------|--------|
| {id} | {title} | {n} | {n} | {n} | {n} | {applied/injections} | {completions/applied} | active/dormant |
```

**Metric definitions:**
- **Injections:** total sessions where this instinct was loaded (available)
- **Applied:** total sessions where this instinct's action was followed
- **Completions:** total sessions where applied AND session outcome was DONE/PARTIAL
- **Fallbacks:** total sessions where instinct was available but bypassed
- **Applied Rate:** applied / injections — how often the instinct fires
- **Outcome Rate:** completions / applied — when it fires, does the session succeed?
- **Status:** `active` if applied rate >= 0.2 over last 30 sessions, `dormant` otherwise

On each session end:
1. Read existing `## instinct-health` table (or create if missing)
2. For each instinct in the session-end observation:
   - Increment `Injections` by 1
   - If Applied=yes, increment `Applied` by 1
   - If Applied=yes AND session outcome is DONE or PARTIAL, increment `Completions` by 1
   - If Fallback=yes, increment `Fallbacks` by 1
3. Recalculate rates
4. Rewrite table

## Outcome Correlation

The key metric is **Outcome Rate** — when an instinct is applied, how often does the session succeed?

- **High outcome rate (>= 0.7):** instinct contributes to success
- **Medium outcome rate (0.4–0.69):** unclear contribution
- **Low outcome rate (< 0.4):** instinct may be counterproductive or irrelevant

This feeds `/health` and `/improve` — they read outcome rate to identify which instincts to fix, prune, or derive.

## Tier 1 Instinct Index (## instinct-index)

Compact index for context-efficient loading (~15 tokens per instinct).

```markdown
## instinct-index

| ID | Pattern | Conf | Outcome | Status |
|----|---------|------|---------|--------|
| {id} | {short title} | {0.0-1.0} | {rate} | P/V/M/D |
```

Status codes: P=pending, V=proven, M=promoted, D=dormant

**Dormant exclusion:** instincts with `dormant` status are excluded from this index. They remain in `## instinct-health` for history but are not loaded into session context.

## Dormant Tagging

At session end, after updating metrics:

1. For each instinct in `## instinct-health`:
   - Count sessions where injected (from Injections column)
   - If Injections >= 30 AND Applied Rate < 0.2: tag as `dormant`
   - If previously dormant AND Applied Rate >= 0.2 in recent sessions: reactivate to `active`
2. Dormant instincts:
   - Remain in `## instinct-health` (metrics preserved)
   - Excluded from `## instinct-index` (not loaded into context)
   - Still available for `/health` and `/improve` analysis
   - Can be reactivated if applied rate recovers

## Rules

- Never fabricate observation data. If unsure whether an instinct was applied, mark as "no" with a note.
- Session-start observation is informational. Session-end observation is analytical.
- Archive is append-only — never edit past observations.
- Metrics are cumulative — never reset counters (unless instinct is pruned).
- Dormant tagging requires 30+ sessions of data before activating.
- Handoff-first: outcome rate is the primary metric. Component metrics (injection, applied, fallback) are supporting data only.

ARGUMENTS: $ARGUMENTS
