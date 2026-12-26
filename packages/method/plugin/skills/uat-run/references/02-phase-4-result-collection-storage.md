# Phase 4: Result Collection & Storage

After all layers complete, collect and store structured results.

### Run ID

Format: `YYYY-MM-DDTHH-MM-SS-<short-hash>`
Example: `2026-04-03T14-30-22-a1b2c3`

Short hash: first 6 chars of SHA-256 of timestamp + scope + env.

### Result schema

Write to `.uat/results/<run-id>.json`:

```json
{
  "runId": "<run-id>",
  "timestamp": "<ISO8601>",
  "scope": "smoke|regression|negative|visual|full",
  "environment": "<env-name>",
  "shards": 4,
  "duration": {
    "wallClock": 312000,
    "cpuTime": 1048000
  },
  "summary": {
    "total": 247,
    "passed": 238,
    "failed": 5,
    "skipped": 2,
    "flaky": 2,
    "quarantined": 3,
    "passRate": 0.9757,
    "passRateExcludingQuarantined": 0.9797
  },
  "byLayer": {
    "api-schemathesis": {
      "total": 50,
      "passed": 48,
      "failed": 2,
      "skipped": 0,
      "duration": 45000
    },
    "api-business": {
      "total": 80,
      "passed": 78,
      "failed": 1,
      "skipped": 1,
      "duration": 62000
    },
    "ui": {
      "total": 45,
      "passed": 43,
      "failed": 1,
      "skipped": 1,
      "duration": 120000
    },
    "visual": {
      "total": 22,
      "passed": 22,
      "failed": 0,
      "skipped": 0,
      "duration": 35000
    },
    "adversarial": {
      "total": 50,
      "passed": 47,
      "failed": 1,
      "skipped": 0,
      "duration": 50000
    }
  },
  "failures": [
    {
      "name": "api/auth.test.ts > should reject expired token",
      "layer": "api-business",
      "tags": ["@regression", "@p0"],
      "error": "Expected 401, received 200",
      "stackTrace": "...",
      "duration": 234,
      "evidence": {
        "request": { "method": "GET", "url": "/api/protected", "headers": {} },
        "response": { "status": 200, "body": {} }
      },
      "quarantined": false
    }
  ],
  "quarantinedFailures": [
    {
      "name": "ui/dashboard.spec.ts > should load metrics chart",
      "layer": "ui",
      "flakeCount": 5,
      "quarantinedSince": "2026-04-01"
    }
  ],
  "diff": null
}
```

### Evidence per layer

| Layer | Evidence Fields |
|-------|----------------|
| API (Schemathesis) | `request`, `response` (method, url, status, headers, body) |
| API (Business) | `request`, `response`, assertion message |
| UI | `screenshot` (path), `trace` (path), `consoleErrors` (array), `domSnapshot` (path) |
| Visual | `screenshotDiff` (path), `baseline` (path), `actual` (path), `diffPercent` |
| Adversarial | `payload`, `expectedResponse`, `actualResponse`, `category` (injection/auth/state/etc.) |

### Storage management

After writing results:
1. Count files in `.uat/results/` (excluding `archive/`)
2. If count > `config.results.retainRuns` (default 30):
   - Move oldest files to `.uat/results/archive/`
3. Archive files are retained indefinitely (operator manages disk)

---

---

Reference for the `uat-run` skill.
