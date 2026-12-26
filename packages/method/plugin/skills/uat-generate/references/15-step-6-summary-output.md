# Step 6: Summary output

```
## UAT Generate Complete

**Scope:** {scope}
**Target:** {path}
**Stack:** {language} / {test framework}

### Generated Tests
| Layer | Files | Tests | Valid | Excluded |
|-------|-------|-------|-------|----------|
| Schemathesis | 2 | - | 2 | 0 |
| Business Logic | 6 | 48 | 47 | 1 |
| UI (Playwright POM) | 13 | 32 | 32 | 0 |
| Visual/Copy | 2 | 24 | 24 | 0 |
| Adversarial | 4 | 120 | 118 | 2 |
| **Total** | **27** | **224** | **221** | **3** |

**Pass rate:** 98.7%
**Generation log:** .uat/generation-log.json

### Excluded files (fix manually):
- tests/uat/.excluded/billing.test.excluded.ts — Import error
- tests/uat/.excluded/data.adversarial.excluded.ts — Syntax error line 42

### Next steps:
1. Review excluded files and fix manually
2. Run `/uat run --smoke` to execute smoke tests
3. Commit generated tests: `git add tests/uat/ .uat/`
```

---

---

Reference for the `uat-generate` skill.
