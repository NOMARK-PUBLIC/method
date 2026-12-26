# Phase 9: Display Commands

### `/uat defects` (alias: `/uat-defects --list`)

```
## Open Defects (12 total)

| # | ID | Linear | Priority | Test | Layer | Occurrences | Age | Status |
|---|------|--------|----------|------|-------|-------------|-----|--------|
| 1 | DEF-001 | NOM-358 | Urgent | auth > expired token | api | 5 | 3d | OPEN |
| 2 | DEF-002 | NOM-359 | High | login > invalid password | ui | 3 | 2d | OPEN |
| 3 | DEF-003 | NOM-360 | High | search > SQL injection | adversarial | 2 | 1d | OPEN |
| 4 | DEF-004 | NOM-361 | Normal | metrics > 30-day range | api | 1 | 1d | IN PROGRESS |
...

Regressions: 3 | Stale (>30d): 0 | Pending confirmation: 5
```

### `/uat-defects --pending`

```
## Pending Confirmation (5 suspected failures)

| Test | Layer | Status | Runs | First Seen |
|------|-------|--------|------|-----------|
| api/metrics.test.ts > timeout | api | suspected (1/3) | 1 | 2026-04-04 |
| ui/chart.spec.ts > render | ui | candidate (2/3) | 2 | 2026-04-03 |
...

These failures need {n} more occurrences before defect creation.
```

### `/uat-defects --stale`

```
## Stale Defects (OPEN > 30 days)

| ID | Linear | Priority | Test | Age | Last Activity |
|----|--------|----------|------|-----|---------------|
| DEF-007 | NOM-365 | Normal | api/legacy.test.ts | 45d | 2026-02-18 |

Action: review and close, reprioritise, or assign.
```

---

---

Reference for the `uat-defects` skill.
