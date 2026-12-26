---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: brief
description: "Brief — Warm Session Start"
user-invocable: true
disable-model-invocation: true
---

# Brief — Warm Session Start

Generate a single-page briefing that gets you productive in 30 seconds instead of reading 4 files.

## When to Use

- Start of any session (instead of manually reading progress.md + lessons.md + memory)
- After `/clear` — re-orient quickly
- Resuming work after a break

## Process

1. **Read progress.md** — find current IN PROGRESS story (or next TODO)
2. **Read tasks/lessons.md** — extract the 3 most recent/relevant lessons
3. **Read latest memory file** — `.nomark/memory/` sorted by date, grab the most recent entry's "Next Session" section
4. **Check for unblocked stories** — any BLOCKED stories whose blockers may have resolved?
5. **Read `.nomark/graph.json`** — get current position in the traceability chain

## Output Format

```markdown
# Session Briefing — [Date]

## You Are Here
**Feature:** F-XXX — [title]
**Story:** US-XXX — [title]
**Status:** [IN PROGRESS | next TODO]
**Current state:** [exact state from progress.md]
**Linear:** [NOM-XX or "unlinked"]

## Context
[Last memory's "Next Session" content — what past-you wanted future-you to know]

## Watch Out For
- [Lesson 1 — most relevant to current work]
- [Lesson 2]
- [Lesson 3]

## Stories Overview
| Status | Count | Next Up |
|--------|-------|---------|
| DONE   | X     | —       |
| IN PROGRESS | X | US-XXX |
| TODO   | X     | US-YYY  |
| BLOCKED| X     | [reason]|

## Unblocked?
[Any BLOCKED stories that might be unblocked — check if external dependency resolved]
[Or: "No blocked stories"]

## Quick Actions
- `/build` — continue US-XXX
- `/progress` — full status
- `/memory today` — today's sessions
```

## Rules

- This command is READ-ONLY — it never modifies any files
- Keep the briefing under 40 lines — it's a glance, not a report
- If no progress.md exists, say so and suggest `/plan` or `/init`
- If no memory files exist, skip the Context section
- If no lessons exist, skip Watch Out For section
- Always show the Quick Actions footer

ARGUMENTS: $ARGUMENTS
