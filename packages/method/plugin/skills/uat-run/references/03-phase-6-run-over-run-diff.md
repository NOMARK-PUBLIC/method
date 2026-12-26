# Phase 6: Run-Over-Run Diff

After result collection, compare with the most recent previous run.

### Diff algorithm

1. Load current run results and previous run results
2. Build test name → status maps for both
3. Classify each test:

   | Previous | Current | Classification |
   |----------|---------|---------------|
   | pass | fail | **NEW FAILURE** (regression) |
   | fail | pass | **FIXED** |
   | fail | fail | **STILL FAILING** |
   | pass | pass | stable |
   | (none) | pass/fail | **NEW TEST** |
   | pass/fail | (none) | **REMOVED TEST** |

4. Set regression flag: if NEW FAILURE count > 0 → `"regression": true`

### Diff output

Written to the results JSON under `diff` key:

```json
{
  "diff": {
    "previousRunId": "<run-id>",
    "regression": true,
    "newFailures": [
      {
        "name": "api/auth.test.ts > should reject expired token",
        "layer": "api-business",
        "error": "Expected 401, received 200"
      }
    ],
    "fixed": [
      {
        "name": "ui/login.spec.ts > should show error on invalid password",
        "layer": "ui"
      }
    ],
    "stillFailing": [
      {
        "name": "adversarial/injection.test.ts > SQL in search field",
        "layer": "adversarial",
        "failingSince": "2026-04-01"
      }
    ],
    "newTests": [
      {
        "name": "api/metrics.test.ts > should return 30-day range",
        "layer": "api-business",
        "status": "pass"
      }
    ],
    "removedTests": [],
    "summary": {
      "newFailures": 1,
      "fixed": 1,
      "stillFailing": 1,
      "newTests": 1,
      "removedTests": 0
    }
  }
}
```

---

---

Reference for the `uat-run` skill.
