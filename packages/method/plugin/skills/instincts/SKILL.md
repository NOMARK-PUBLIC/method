---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: instincts
description: "Read-only dashboard of captured instincts by status, with TTL and confidence flags. Use when asked view my instincts, what have you learned, instinct stats. Capture: instinct-learning. Remove: prune."
user-invocable: true
disable-model-invocation: false
---

# Instincts — View Learned Patterns

Display all instincts the system has captured, grouped by status.

## Process

1. Read `tasks/instincts/index.json`
2. If empty, report "No instincts captured yet. Run `/learn` after your next session."
3. Display grouped by status:

### Display Order

**Proven** (confidence >= 0.7) — reliable patterns loaded into lessons.md
**Pending** (confidence 0.3 - 0.69) — hypotheses awaiting reinforcement
**Promoted** (evolved into skills via `/evolve`)

### Display Format

```
## Proven (N instincts)

| ID | Domain | Confidence | Obs | Last Updated | Tags |
|----|--------|-----------|-----|-------------|------|
| inst-20260328-001 | debugging | 0.8 | 4 | 2026-03-28 | react, useEffect |

## Pending (N instincts)

| ID | Domain | Confidence | Obs | Last Updated | Tags | TTL |
|----|--------|-----------|-----|-------------|------|-----|
| inst-20260329-002 | testing | 0.3 | 1 | 2026-03-29 | mocks, boundaries | 28d |

## Promoted (N instincts)

| ID | Domain | Promoted To | Tags |
|----|--------|------------|------|
| inst-20260301-005 | debugging | skill: systematic-render-debugging | react, render |
```

4. **Flag at-risk instincts:** any pending instinct within 7 days of TTL expiry (created > 23 days ago with confidence < 0.7)
5. **Show promotion candidates:** any proven instinct with confidence >= 0.9

## Subcommands

### (no args) — Full Overview
Show all instincts grouped by status as above.

### domain [name] — Filter by Domain
Show only instincts matching the specified domain (debugging, architecture, testing, performance, security, patterns).

### search [query] — Search Tags and Titles
Search instinct titles and tags for the query. Show matching instincts regardless of status.

### stats — Summary Statistics
Show: total count, per-status count, top 3 domains, average confidence, oldest pending instinct, newest capture.

ARGUMENTS: $ARGUMENTS
