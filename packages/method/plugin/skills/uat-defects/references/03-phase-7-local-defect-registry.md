# Phase 7: Local Defect Registry

After all defects are created/updated, write the local registry.

### Registry schema

`.uat/defects.json`:
```json
{
  "version": "1.0",
  "lastUpdated": "<ISO8601>",
  "defects": [
    {
      "id": "DEF-001",
      "linearId": "NOM-XXX",
      "linearUrl": "https://linear.app/nomark/issue/NOM-XXX/...",
      "title": "[UAT] should reject expired token — Expected 401, received 200",
      "testName": "api/auth.test.ts > should reject expired token",
      "testFile": "tests/uat/api/auth.test.ts",
      "layer": "api-business",
      "tags": ["@regression", "@p0"],
      "signature": "a1b2c3d4e5f6...",
      "priority": {
        "base": 3,
        "escalations": ["regression"],
        "final": 2,
        "name": "High"
      },
      "status": "OPEN",
      "regression": true,
      "occurrences": 3,
      "firstSeen": "2026-04-01T02:03:00Z",
      "lastSeen": "2026-04-04T02:03:00Z",
      "runs": ["run-id-1", "run-id-2", "run-id-3"],
      "linkedTests": ["tests/uat/api/auth.test.ts:47"],
      "history": [
        { "ts": "2026-04-01T02:03:00Z", "event": "created", "runId": "..." },
        { "ts": "2026-04-02T02:01:00Z", "event": "occurrence", "runId": "...", "count": 2 },
        { "ts": "2026-04-03T02:05:00Z", "event": "occurrence", "runId": "...", "count": 3 }
      ]
    }
  ],
  "stats": {
    "total": 15,
    "open": 12,
    "inProgress": 2,
    "fixed": 1,
    "verified": 0,
    "regressions": 3
  }
}
```

### Defect ID generation

Format: `DEF-{sequential}` (local ID, separate from Linear NOM-XXX).
Sequential counter stored in registry `nextId` field.

---

---

Reference for the `uat-defects` skill.
