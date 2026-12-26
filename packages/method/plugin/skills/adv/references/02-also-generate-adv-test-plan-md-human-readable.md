# Also generate `.adv/test-plan.md` (human-readable):

```markdown
# ADV Test Plan — [YYYY-MM-DD]

## Summary
- **Total criteria:** [count]
- **CLI:** [count] | **API:** [count] | **UI:** [count] | **Data:** [count] | **Manual:** [count]
- **Unverifiable:** [count] (need spec rewrite)
- **Features covered:** [count]
- **Stories covered:** [count]

## Feature: F-001 — NOMARK CODE v2 Framework (DONE)
| ID | Criterion | Type | Checked |
|----|-----------|------|---------|
| F-001-AC-01 | CHARTER.md with 8 principles + Governance Board | CLI | Yes |
| F-001-AC-02 | CLAUDE.md with session protocol, auto-clear... | CLI | Yes |
| ... | ... | ... | ... |

## Feature: F-005 — Acceptance-Driven Verification (IN PROGRESS)
| ID | Criterion | Type | Checked |
|----|-----------|------|---------|
| F-005-AC-01 | Extract phase parses SOLUTION.md + PRDs... | CLI | No |
| ... | ... | ... | ... |

## Stories from PRDs

### tasks/prd-adv.md

#### US-001: Extract — Spec chain parser
| ID | Criterion | Type | Status |
|----|-----------|------|--------|
| US-001-AC-01 | Reads SOLUTION.md Feature Registry... | CLI | TODO |
| ... | ... | ... | ... |

## Unverifiable Criteria ([count])
| ID | Text | Reason | Suggested Rewrite |
|----|------|--------|-------------------|
| ... | ... | ... | ... |
```

---

Reference for the `adv` skill.
