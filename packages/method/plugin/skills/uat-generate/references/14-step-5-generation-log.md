# Step 5: Generation log

Write `.uat/generation-log.json`:

```json
{
  "version": "1.0",
  "generatedAt": "2026-04-03T12:00:00Z",
  "scope": "--full",
  "feature": null,
  "layers": {
    "schemathesis": {
      "files": 2,
      "status": "generated"
    },
    "businessLogic": {
      "files": 6,
      "tests": 48,
      "valid": 47,
      "excluded": 1,
      "excludedFiles": ["tests/uat/.excluded/billing.test.excluded.ts"],
      "excludeReasons": ["Import error: factory 'billing' not found"]
    },
    "ui": {
      "pageObjects": 8,
      "flowSpecs": 5,
      "tests": 32,
      "valid": 32,
      "excluded": 0
    },
    "visual": {
      "screenshotSpecs": 1,
      "copySpecs": 1,
      "copyRegistryEntries": 24,
      "valid": 2,
      "excluded": 0
    },
    "adversarial": {
      "files": 4,
      "tests": 120,
      "valid": 118,
      "excluded": 2
    }
  },
  "summary": {
    "totalFiles": 28,
    "totalTests": 248,
    "valid": 245,
    "excluded": 3,
    "passRate": 0.988
  }
}
```

---

Reference for the `uat-generate` skill.
