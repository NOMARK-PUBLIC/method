# Output: `.adv/report.md`

```markdown
# ADV Report — [Project Name]
## Date: [YYYY-MM-DD] | Git: [short SHA] | Stack: [detected]

## Overall: [X]/[Y] PASS | [N] FAIL | [N] DEGRADED | [N] UNVERIFIABLE | [N] SKIPPED
**Score: [percent]%**

---

### Feature: F-001 — NOMARK CODE v2 Framework (DONE)
| ID | Criterion | Type | Verdict | Evidence |
|----|-----------|------|---------|----------|
| F-001-AC-01 | CHARTER.md with 8 principles... | CLI | PASS | [evidence](evidence/F-001-AC-01.txt) |
| F-001-AC-02 | CLAUDE.md with session protocol... | CLI | PASS | [evidence](evidence/F-001-AC-02.txt) |

### Feature: F-005 — ADV (IN PROGRESS)
| ID | Criterion | Type | Verdict | Evidence |
|----|-----------|------|---------|----------|
| F-005-AC-01 | Extract phase parses... | CLI | FAIL | [evidence](evidence/F-005-AC-01.txt) |

---

## Failures (Require Remediation)
| ID | Feature | Criterion | Verdict | Details |
|----|---------|-----------|---------|---------|
| F-005-AC-01 | F-005 | Extract phase parses... | FAIL | [details] |

## Degraded (Partial Pass)
| ID | Feature | Criterion | Verdict | Details |
|----|---------|-----------|---------|---------|

## Unverifiable (Need Spec Rewrite)
| ID | Feature | Criterion | Reason | Suggested Rewrite |
|----|---------|-----------|--------|-------------------|

## Skipped (Manual Review Needed)
| ID | Feature | Criterion | Reason |
|----|---------|-----------|--------|

---

## Delta (vs previous run [date])
### Regressions
[criteria that were PASS, now FAIL/DEGRADED]

### Improvements
[criteria that were FAIL/DEGRADED, now PASS]

### New Criteria
[criteria not in previous run]
```

---

Reference for the `adv` skill.
