# Phase 1: Pre-flight

1. **Locate test infrastructure:**
   - Read `.uat/manifest.json` — if missing: `"No manifest. Run /uat init first."` STOP
   - Read `.uat/config.json` — if missing: generate default config (Phase 1b)
   - Scan `tests/uat/` — if empty: `"No tests found. Run /uat generate first."` STOP

2. **Resolve scope:** Map scope flag to test tag filters:

   | Scope | Tags Included | Typical Duration |
   |-------|--------------|-----------------|
   | `--smoke` | `@smoke`, `@p0` | < 5 min |
   | `--regression` | `@smoke`, `@regression`, `@p0` | < 20 min |
   | `--negative` | `@negative`, `@adversarial` | < 15 min |
   | `--visual` | `@visual` | < 10 min |
   | `--full` | all tags | < 40 min |

3. **Resolve environment:** Read `.uat/config.json` environments section:
   - Validate `--env <name>` exists in config
   - If `--env production`: require `--confirm-production` flag or STOP with warning
   - Extract: `baseUrl`, `authCredentials`, `envVars`

4. **Resolve shards:** From `--shards <n>` or `.uat/config.json` default (fallback: 1)

5. **Load quarantine:** Read `.uat/quarantine.json` if exists
   - Quarantined tests still execute but failures are excluded from pass/fail gate

6. **Load previous run:** Read latest `.uat/results/*.json` for run-over-run diff (Phase 6)

### Phase 1b: Default config generation

If `.uat/config.json` does not exist, generate from manifest:

```json
{
  "version": "1.0",
  "environments": {
    "local": {
      "baseUrl": "http://localhost:3000",
      "authCredentials": {
        "source": "env",
        "usernameVar": "UAT_USERNAME",
        "passwordVar": "UAT_PASSWORD"
      },
      "envVars": {}
    },
    "staging": {
      "baseUrl": "",
      "authCredentials": {
        "source": "env",
        "usernameVar": "UAT_STAGING_USERNAME",
        "passwordVar": "UAT_STAGING_PASSWORD"
      },
      "envVars": {}
    },
    "production": {
      "baseUrl": "",
      "authCredentials": {
        "source": "env",
        "usernameVar": "UAT_PROD_USERNAME",
        "passwordVar": "UAT_PROD_PASSWORD"
      },
      "envVars": {},
      "requireConfirmation": true
    }
  },
  "sharding": {
    "default": 4,
    "maxWorkers": 8
  },
  "results": {
    "retainRuns": 30,
    "archiveOlderThan": 30
  },
  "flaky": {
    "consecutiveFailures": 3,
    "consecutivePassesToUnquarantine": 5
  }
}
```

Populate `local.baseUrl` from manifest if available (e.g., Azure Functions → `http://localhost:7071`).

---

---

Reference for the `uat-run` skill.
