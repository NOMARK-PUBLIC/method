---
name: uat-quality
description: "Manages the UAT regression suite, quality gate, dashboard, trends and coverage gaps. Use when checking gate status before /nmship, viewing the quality report, finding coverage gaps, or /uat watch."
user-invocable: true
allowed-tools:
  - CronCreate
  - CronList
  - CronDelete
  - Read
  - Write
  - Edit
  - Glob
  - Grep
  - Bash
  - Agent
---

# UAT Quality — Continuous Regression & Quality Gate

Persistent regression suite that grows with every fix and feature. Quality gate blocks shipping unverified code. Dashboard shows trends. `/uat watch` runs continuously. The gate between "deployed" and "verified."

**Use when:** Checking quality gate status, viewing the dashboard, enabling continuous testing, or before `/nmship`.

ARGUMENTS: $ARGUMENTS

---

## Command Interface

```
/uat-quality                              # Show quality gate status (alias: /uat gate)
/uat-quality --report                     # Full quality dashboard (alias: /uat report)
/uat-quality --report --trend             # Dashboard with historical trends
/uat-quality --report --json              # Machine-readable dashboard
/uat-quality --watch                      # Start continuous background testing (alias: /uat watch)
/uat-quality --watch --stop               # Stop background testing
/uat-quality --gaps                       # Show coverage gaps
/uat-quality --gate                       # Evaluate quality gate only
/uat-quality --suite                      # Show regression suite contents
```

Parse ARGUMENTS for flags. Default: show quality gate status.

---

## Phase 1: Regression Suite Management

### Automatic growth

The regression suite grows append-only through two triggers:

**Trigger 1: Defect VERIFIED**
When a defect transitions to VERIFIED (3 consecutive passes after fix):
1. Read the defect's `linkedTests` from `.uat/defects.json`
2. Add each test to `.uat/regression-suite.json` with source = "defect-fix"
3. Ensure test has `@regression` tag in the test file (if not already tagged)

**Trigger 2: Feature DONE**
When a feature is marked DONE in progress.md (detected by skill-activation):
1. Scan `tests/uat/` for tests generated for this feature
2. Add all generated tests to `.uat/regression-suite.json` with source = "feature"

### Regression suite manifest

`.uat/regression-suite.json`:
```json
{
  "version": "1.0",
  "lastUpdated": "<ISO8601>",
  "testCount": 247,
  "tests": [
    {
      "name": "api/auth.test.ts > should reject expired token",
      "file": "tests/uat/api/auth.test.ts",
      "layer": "api-business",
      "tags": ["@regression", "@p0"],
      "source": "defect-fix",
      "sourceRef": "DEF-001",
      "addedAt": "2026-04-04T02:03:00Z",
      "removable": false
    },
    {
      "name": "ui/dashboard.spec.ts > should load metrics",
      "file": "tests/uat/ui/dashboard.spec.ts",
      "layer": "ui",
      "tags": ["@regression", "@smoke"],
      "source": "feature",
      "sourceRef": "F-018",
      "addedAt": "2026-04-03T14:30:00Z",
      "removable": false
    }
  ]
}
```

### Removal protection

Tests cannot be removed from the regression suite without explicit operator approval:
- `removable: false` by default
- To remove: operator must run `/uat-quality --remove-test "test name" --reason "..."` 
- Removal logged in `.uat/history/removals.jsonl`

---

## Phase 2: Quality Gate

### Threshold configuration

Thresholds in `.uat/config.json` under `qualityGate`:

```json
{
  "qualityGate": {
    "ship": {
      "overallPassRate": 95,
      "p0Failures": 0,
      "smokePassRate": 100,
      "regressionRate": 2,
      "adversarialCoverage": 80
    },
    "warn": {
      "overallPassRate": 98,
      "p0Failures": 0,
      "smokePassRate": 100,
      "regressionRate": 1,
      "adversarialCoverage": 90
    }
  }
}
```

### Gate evaluation

After each `/uat run`, evaluate the gate:

1. Read latest `.uat/results/<run-id>.json`
2. Compute metrics:
   - **Overall pass rate:** `summary.passRateExcludingQuarantined`
   - **P0 failures:** count failures where tags include `@p0`
   - **Smoke pass rate:** pass rate of `@smoke` tagged tests only
   - **Regression rate:** `diff.summary.newFailures / summary.total * 100`
   - **Adversarial coverage:** categories covered / 8 total categories (from manifest)

3. Evaluate against thresholds:

   | Metric | Value | Ship Threshold | Warn Threshold | Result |
   |--------|-------|---------------|----------------|--------|
   | Overall pass rate | 97.6% | >= 95% | >= 98% | WARN |
   | P0 failures | 0 | == 0 | == 0 | PASS |
   | Smoke pass rate | 100% | == 100% | == 100% | PASS |
   | Regression rate | 0.4% | < 2% | < 1% | PASS |
   | Adversarial coverage | 87.5% | >= 80% | >= 90% | WARN |

4. Gate result:
   - **PASS:** All metrics meet ship thresholds
   - **WARN:** All metrics meet ship thresholds but some miss warn thresholds
   - **FAIL:** Any metric misses ship threshold

### Gate result file

Write to `.uat/gate-result.json`:
```json
{
  "timestamp": "<ISO8601>",
  "runId": "<run-id>",
  "result": "PASS|WARN|FAIL",
  "metrics": {
    "overallPassRate": { "value": 97.6, "shipThreshold": 95, "warnThreshold": 98, "status": "WARN" },
    "p0Failures": { "value": 0, "shipThreshold": 0, "warnThreshold": 0, "status": "PASS" },
    "smokePassRate": { "value": 100, "shipThreshold": 100, "warnThreshold": 100, "status": "PASS" },
    "regressionRate": { "value": 0.4, "shipThreshold": 2, "warnThreshold": 1, "status": "PASS" },
    "adversarialCoverage": { "value": 87.5, "shipThreshold": 80, "warnThreshold": 90, "status": "WARN" }
  },
  "failedThresholds": [],
  "warnedThresholds": ["overallPassRate", "adversarialCoverage"]
}
```

---

## Phase 3: ADV Attestation Integration

After gate evaluation, write UAT results to `.adv/attestation.json`:

1. If file doesn't exist: create with UAT section only
2. If file exists: update the `uat` key

```json
{
  "version": "1.0",
  "format": "slsa-inspired",
  "attestations": {
    "uat": {
      "timestamp": "<ISO8601>",
      "runId": "<run-id>",
      "gateResult": "PASS|WARN|FAIL",
      "summary": {
        "totalTests": 247,
        "passed": 238,
        "failed": 5,
        "skipped": 2,
        "flaky": 2,
        "passRate": 97.6
      },
      "layers": {
        "api": { "total": 130, "passed": 126, "rate": 96.9 },
        "ui": { "total": 45, "passed": 43, "rate": 95.6 },
        "visual": { "total": 22, "passed": 22, "rate": 100 },
        "adversarial": { "total": 50, "passed": 47, "rate": 94.0 }
      },
      "regressions": 1,
      "p0Failures": 0,
      "adversarialCoverage": {
        "covered": ["injection", "auth", "boundary", "type-mismatch", "state", "format", "encoding"],
        "missing": ["empty-null"],
        "rate": 87.5
      },
      "defects": {
        "open": 12,
        "inProgress": 2,
        "fixed": 3,
        "verified": 1
      },
      "evidence": ".uat/results/<run-id>.json"
    }
  }
}
```

If other attestation types exist (e.g., `adv` from F-006), preserve them — only update the `uat` key.

---

## Phase 4: Quality Dashboard (`/uat report`)

### Default output

```
## UAT Quality Report

**Gate:** WARN (2 warnings, 0 failures)
**Last run:** 2026-04-04 02:03 (regression, local)

### Pass Rate by Layer
| Layer | Total | Pass | Fail | Rate | Trend |
|-------|-------|------|------|------|-------|
| API (Schemathesis) | 50 | 48 | 2 | 96.0% | — |
| API (Business) | 80 | 78 | 1 | 97.5% | ↑ |
| UI | 45 | 43 | 1 | 95.6% | — |
| Visual | 22 | 22 | 0 | 100% | — |
| Adversarial | 50 | 47 | 1 | 94.0% | ↓ |
| **Total** | **247** | **238** | **5** | **97.6%** | — |

### Quality Gate
| Metric | Value | Ship (>= ) | Warn (>= ) | Status |
|--------|-------|-----------|-----------|--------|
| Overall pass rate | 97.6% | 95% | 98% | WARN |
| P0 failures | 0 | 0 | 0 | PASS |
| Smoke pass rate | 100% | 100% | 100% | PASS |
| Regression rate | 0.4% | < 2% | < 1% | PASS |
| Adversarial coverage | 87.5% | 80% | 90% | WARN |

### Defect Summary
| Status | Count |
|--------|-------|
| Open | 12 |
| In Progress | 2 |
| Fixed | 3 |
| Verified | 1 |
| MTTR | 4.2 hours |

### Regression Suite
- Tests: 247 (grew by 12 since last feature)
- Sources: 180 feature-generated, 67 defect-fix

### Coverage Gaps
- 3 API endpoints with no tests
- 2 UI pages with no adversarial coverage
- Run `/uat generate` to fill gaps

### Adversarial Coverage Depth
| Category | Covered | Endpoints |
|----------|---------|-----------|
| SQL injection | YES | 45/50 |
| XSS | YES | 38/50 |
| Auth bypass | YES | 12/12 |
| Type mismatch | YES | 50/50 |
| Boundary | YES | 50/50 |
| State attacks | YES | 30/30 |
| Format | YES | 40/50 |
| Empty/null | NO | 0/50 |
```

### Trend output (`--trend`)

Appends to the report:

```
### Trends (Last 10 Runs)
| Run | Date | Scope | Pass Rate | Tests | Defects | Regressions | Gate |
|-----|------|-------|-----------|-------|---------|-------------|------|
| 10 | 04-04 | regression | 97.6% | 247 | 12 | 1 | WARN |
| 9 | 04-03 | regression | 96.8% | 235 | 14 | 2 | WARN |
| 8 | 04-02 | regression | 98.1% | 235 | 10 | 0 | PASS |
| 7 | 04-01 | regression | 97.5% | 220 | 8 | 1 | WARN |
...

Direction: Pass rate ↑ improving | Defects ↓ improving | Suite ↑ growing
```

---

## Phase 5: Historical Trending

### Data collection

After each `/uat run`, append to `.uat/history/metrics.jsonl`:

```json
{"ts":"2026-04-04T02:03:00Z","runId":"...","scope":"regression","env":"local","passRate":97.6,"byLayer":{"api":96.9,"ui":95.6,"visual":100,"adversarial":94.0},"totalTests":247,"totalDefects":{"open":12,"closed":4},"regressions":1,"gateResult":"WARN","suiteSize":247}
```

### Rotation

When `.uat/history/metrics.jsonl` exceeds 1000 entries:
- Archive oldest 500 to `.uat/history/archive/metrics-{date}.jsonl`
- Keep most recent 500 in active file

### Degradation alert

After appending metrics, check last 3 entries:
- If pass rate decreased in 3 consecutive runs:
  ```
  WARNING: Pass rate degrading for 3 consecutive runs (98.1% → 96.8% → 97.6%).
  Investigate recent changes or run /uat defects to review failures.
  ```

---

## Phase 6: Coverage Gap Detection

### Algorithm

1. Read `.uat/manifest.json` surfaces
2. Read `tests/uat/` directory structure
3. For each surface:
   - Check if any test file references this surface (by endpoint path, page name, or model)
   - Check which layers have tests: api, ui, visual, adversarial

4. Classify:
   - **No coverage:** zero tests for this surface
   - **Partial coverage:** has positive tests but no adversarial
   - **Full coverage:** has tests across all applicable layers

### Output

```
## Coverage Gaps

### No Coverage (3 surfaces)
| Surface | Type | Path |
|---------|------|------|
| /api/v1/export | api | src/routes/export.ts |
| /settings | page | src/pages/settings.tsx |
| /api/v1/webhooks | api | src/routes/webhooks.ts |

### Partial Coverage (5 surfaces — missing adversarial)
| Surface | Has | Missing |
|---------|-----|---------|
| /api/v1/users | api, smoke | adversarial |
| /dashboard | ui, visual | adversarial |
...

### Coverage Summary
- Total surfaces: 150
- Full coverage: 142 (94.7%)
- Partial: 5 (3.3%)
- None: 3 (2.0%)

Run `/uat generate --endpoint /api/v1/export` to fill specific gaps.
```

---

## Phase 7: `/uat watch` — Continuous Background Execution

### Implementation

Uses CronCreate (session-scoped) for periodic test execution during development.

1. **Start watch:**
   ```
   /uat-quality --watch
   ```
   Creates a CronCreate job:
   ```
   CronCreate with:
     cron: "*/3 * * * *"          # Every 3 minutes
     prompt: "/uat run --smoke"    # Fast smoke tests
     recurring: true
     durable: false               # Session-only
   ```

2. **On each fire:**
   - Run `--smoke` tests
   - If failures detected: surface inline notification
     ```
     [UAT Watch] FAILURE: 2 smoke tests failing
       - api/auth.test.ts > should reject expired token
       - ui/login.spec.ts > should show error message
     Run /uat defects for details.
     ```
   - If all pass: silent (no output)

3. **Stop watch:**
   ```
   /uat-quality --watch --stop
   ```
   Calls CronDelete with the job ID.

4. **Resource management:**
   - CronCreate handles debouncing (only fires when REPL idle)
   - If previous run still active: skip (CronCreate won't fire mid-query)
   - Session-scoped: automatically stops when session ends

### Affected module detection (future enhancement)

Current implementation runs full `--smoke` scope. Future: detect which files changed since last run and scope tests to affected modules using manifest's surface-to-file mapping.

---

## Phase 8: `/nmship` Integration

### Pre-flight gate check

When `/nmship` runs its pre-flight checklist:

1. Read `.uat/gate-result.json`
2. Evaluate:

   | Gate Result | /nmship Behavior |
   |------------|---------------|
   | PASS | Proceed normally |
   | WARN | Warn: "UAT quality warnings: {thresholds}. Override with `--override 'reason'`" |
   | FAIL | BLOCK: "UAT quality gate FAILED: {thresholds}. Cannot ship." |
   | Missing | Warn: "No UAT results found. Run `/uat run --regression` first." |

3. Override handling:
   - `--override "reason"` allows shipping past WARN
   - Override logged to `.uat/history/overrides.jsonl`:
     ```json
     {"ts":"ISO8601","gateResult":"WARN","thresholds":["overallPassRate"],"override":"reason","operator":"..."}
     ```
   - FAIL cannot be overridden — fix failures first

### Integration with F-008 (Governed Shipping)

The `/nmship` skill's pre-flight section should include:
```
Pre-flight check 6: UAT quality gate
  Read .uat/gate-result.json
  PASS → continue
  WARN → warn, allow override
  FAIL → block
  MISSING → warn
```

This is documented here; actual integration happens when F-008 is built.

---

## Rules

- Regression suite is append-only — tests never removed automatically
- Quality gate is deterministic — same results always produce same decision
- Historical data is committed to repo — survives branch switches
- `/uat watch` is session-scoped only — use `/schedule` for persistent monitoring
- Gate FAIL blocks `/nmship` — no override for FAIL
- Gate WARN allows `/nmship` with override and logged reason
- Coverage gaps are informational — they don't block shipping
- CHARTER II.2: quality metrics must reflect real test output, never fabricated
- Trend alerts are informational — they don't block shipping
