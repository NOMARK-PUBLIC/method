# Phase 7: `/uat status`

Display the latest run summary and overall health.

### Command

```
/uat-run --status             # Show latest run summary
/uat-run --status --json      # JSON output
```

### Output format

```
## UAT Status

**Last run:** 2026-04-03 14:30 (smoke, local)
**Result:** PASS (97.6% pass rate)
**Duration:** 5m 12s

### By Layer
| Layer | Total | Pass | Fail | Skip | Rate |
|-------|-------|------|------|------|------|
| API (Schemathesis) | 50 | 48 | 2 | 0 | 96.0% |
| API (Business) | 80 | 78 | 1 | 1 | 97.5% |
| UI | 45 | 43 | 1 | 1 | 95.6% |
| Visual | 22 | 22 | 0 | 0 | 100% |
| Adversarial | 50 | 47 | 1 | 0 | 94.0% |

### Changes from Previous Run
| Type | Count | Details |
|------|-------|---------|
| New failures | 1 | api/auth.test.ts > expired token |
| Fixed | 1 | ui/login.spec.ts > invalid password |
| Still failing | 1 | adversarial/injection.test.ts |

### Health
- Quarantined tests: 2
- Coverage gaps: 3 surfaces with no tests (run /uat generate to fill)
- Regression flag: YES — 1 new failure detected
```

### Coverage gaps

Read `.uat/manifest.json` surfaces and cross-reference with `tests/uat/`:
- Surfaces with no test files → report as gap
- Surfaces with tests but no adversarial coverage → report as partial gap

---

---

Reference for the `uat-run` skill.
