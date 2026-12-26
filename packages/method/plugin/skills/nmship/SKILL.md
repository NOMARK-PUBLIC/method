---
name: nmship
description: "NOMARK Ship — Governed Deployment (/nmship)"
user-invocable: true
disable-model-invocation: true
allowed-tools:
  - Bash
  - Read
  - Write
  - Edit
  - Glob
  - Grep
  - Agent
  - Skill
  - WebFetch
  - WebSearch
  - TaskCreate
  - TaskUpdate
  - TaskGet
  - TaskList
  - SendMessage
---

# Ship — Governed Deployment

Govern the shipping decision with pre-flight checks, attestation gate, environment promotion, post-deploy health checks, and rollback governance. NOMARK doesn't deploy — it governs the decision to deploy and verifies the outcome.

**Use when:** Deploying to any environment, rolling back a deploy, or checking deploy readiness.

ARGUMENTS: $ARGUMENTS

---

## Command Interface

```
/nmship                         # Full governed deploy (non-prod default)
/nmship --env prod              # Deploy to production (explicit only)
/nmship --dry-run               # Pre-flight only, no deploy
/nmship --override "reason"     # Override red attestation (logged)
/nmship --rollback              # Roll back to previous deploy
/nmship status                  # Show deploy state
```

If ARGUMENTS matches a subcommand/flag above, apply it. Otherwise, run the full deploy flow.

---

## Phase 1: Pre-Flight Checklist

All checks must pass before any deploy action. Run these in order:

```
Pre-Flight Checklist
━━━━━━━━━━━━━━━━━━━━
[ ] 1. Verification   — /verify passed (check progress.md for latest evidence)
[ ] 2. Attestation    — .adv/attestation.json status is GREEN
[ ] 3. Clean tree     — no uncommitted changes (git status)
[ ] 4. Branch policy  — on allowed branch (default: main, release/*)
[ ] 5. CI passed      — latest pipeline run passed (gh run list --limit 1)
```

### Check Details

**1. Verification:** Read progress.md for the latest verification evidence. If no evidence found or evidence is stale (older than latest commit), run `/verify` now.

**2. Attestation:** Read `.adv/attestation.json`. If file doesn't exist, warn: "No ADV attestation found. Run `/adv` first, or use `--override` to proceed without attestation."

**3. Clean tree:** Run `git status`. Any uncommitted changes = FAIL. Message: "Uncommitted changes detected. Commit first with `/commit`."

**4. Branch policy:** Check current branch against allowed branches. Read from `.nomark/deploy.json` if it exists, otherwise default to `main` and `release/*`. Feature branches = FAIL.

**5. CI passed:** Run `gh run list --branch $(git branch --show-current) --limit 1 --json conclusion`. If `gh` CLI not available, skip with warning. If latest run failed or is pending = FAIL.

### Pre-Flight Result

```
Pre-Flight Checklist
━━━━━━━━━━━━━━━━━━━━
[✓] 1. Verification   — PASS (evidence from 2026-03-29)
[✓] 2. Attestation    — GREEN (12/12 criteria passed)
[✓] 3. Clean tree     — no uncommitted changes
[✓] 4. Branch policy  — main (allowed)
[✓] 5. CI passed      — run #47 passed (2 minutes ago)

Result: READY TO SHIP
```

Or on failure:

```
Pre-Flight Checklist
━━━━━━━━━━━━━━━━━━━━
[✓] 1. Verification   — PASS
[✗] 2. Attestation    — RED (3 criteria failed)
[✓] 3. Clean tree     — clean
[✓] 4. Branch policy  — main
[✓] 5. CI passed      — PASS

Result: BLOCKED — attestation is RED
  Failed criteria:
    - F-008-AC-03: CI pipeline includes attest stage
    - US-005-AC-02: --env prod targets production
    - US-006-AC-01: health check runs after deploy

  Fix these or use --override "reason" to proceed.
```

If `--dry-run`: stop here, do not proceed to deploy.

---

## Phase 2: Attestation Gate

**Hard gate by default.** If attestation is RED:

- **Without `--override`:** STOP. Show failed criteria. Suggest fixes or `--override`.
- **With `--override "reason"`:** Proceed, but log the override:

```json
{
  "overrides": [{
    "timestamp": "2026-03-29T10:00:00Z",
    "commit": "abc123",
    "reason": "hotfix for production auth bug",
    "environment": "prod",
    "failed_criteria": ["F-008-AC-03", "US-005-AC-02"]
  }]
}
```

Append to `.adv/attestation.json` under an `overrides` array. This is the audit trail.

---

## Phase 3: Environment Promotion

### Environment Detection

Read `.nomark/deploy.json` for environment config:

```json
{
  "environments": {
    "non-prod": {
      "url": "https://staging.example.com",
      "health_check": "/health",
      "branch": "main"
    },
    "prod": {
      "url": "https://example.com",
      "health_check": "/health",
      "branch": "main",
      "requires_override_on_red": true
    }
  },
  "provider": "github-actions",
  "default_environment": "non-prod"
}
```

If no deploy config exists: prompt user to set up, or deploy to default (non-prod).

### Promotion Rules

- **Default:** deploy to non-prod (`/nmship`)
- **Production:** requires explicit `--env prod` — NEVER auto-promote
- **No deploy config:** ask user which environment, create `.nomark/deploy.json` stub

### Deploy Execution

Invoke the deploy pack (see US-009). Default: trigger a GitHub Actions workflow dispatch.

```bash
gh workflow run deploy.yml \
  --ref $(git branch --show-current) \
  -f environment=$ENV \
  -f commit=$(git rev-parse HEAD)
```

If no deploy workflow exists: report "No deploy mechanism configured. Set up `.nomark/deploy.json` or create `.github/workflows/deploy.yml`."

---

## Phase 4: Post-Deploy Health Check

After deploy completes (or after a configurable wait):

1. **Read health check config** from `.nomark/deploy.json` → `environments.$ENV.health_check`
2. **Run health check:**
   - If URL configured: `curl -sf $URL$HEALTH_PATH` — expect HTTP 200
   - If command configured: run the command — expect exit 0
   - If neither: skip with warning "No health check configured"
3. **Configurable timeout:** default 30 seconds, 3 retries with 10-second intervals
4. **On success:**
   ```
   Health Check: PASS
     URL: https://staging.example.com/health
     Status: 200 OK
     Response time: 340ms
   ```
5. **On failure:**
   ```
   Health Check: FAIL
     URL: https://staging.example.com/health
     Status: 503 Service Unavailable (after 3 retries)

     Suggested actions:
     - Check deployment logs
     - Run /nmship --rollback to revert
     - DO NOT auto-rollback — confirm first
   ```

**NEVER auto-rollback.** Health check failure suggests rollback but waits for owner decision.

---

## Phase 5: Rollback Governance

Triggered by `/nmship --rollback`.

1. **Show current deploy info:**
   ```
   Current Deploy
   ━━━━━━━━━━━━━━
   Environment: prod
   Commit:      abc123 (feat: add user dashboard)
   Deployed:    2026-03-29 10:15:00
   Health:      PASS

   Previous Deploy
   ━━━━━━━━━━━━━━━
   Commit:      def456 (fix: auth redirect loop)
   Deployed:    2026-03-28 14:30:00
   ```

2. **Require confirmation:**
   ```
   Rolling back prod from abc123 to def456.
   This will redeploy the previous version.

   Confirm? (y/n)
   ```

3. **On confirm:**
   - Execute rollback via deploy pack (redeploy previous commit)
   - Run post-deploy health check on rolled-back version
   - Log rollback event

4. **Ask for rollback reason** (required for audit trail):
   ```
   Rollback reason: [user provides reason]
   ```

---

## Phase 6: Deploy Event Tracking

After every deploy action (success, failure, rollback, override), log to progress.md:

```markdown
## Deploy Log

| Date | Environment | Commit | Status | Notes |
|------|-------------|--------|--------|-------|
| 2026-03-29 10:15 | prod | abc123 | SUCCESS | Health check passed |
| 2026-03-29 10:20 | prod | def456 | ROLLBACK | Auth regression — rolled back to def456 |
| 2026-03-28 14:30 | non-prod | abc123 | SUCCESS | Override: "hotfix for auth" |
```

If the current story has a `linear_id` in progress.md:
- Call `save_issue` to add deploy details as a comment
- Transition issue status to "Done" (on successful prod deploy)

---

## Status Subcommand

```
Deploy Status
━━━━━━━━━━━━━
Environment:  prod
Last deploy:  abc123 (2026-03-29 10:15)
Health:       PASS (200 OK, 340ms)
Attestation:  GREEN (12/12)
Deploy pack:  github-actions (default)
Config:       .nomark/deploy.json [EXISTS | MISSING]
```

---

## Rules

- NEVER auto-promote to production — always requires `--env prod`
- NEVER auto-rollback — always requires owner confirmation
- NEVER deploy without pre-flight passing (unless `--override` with reason)
- NEVER skip the attestation gate silently — RED = blocked, override = logged
- Every deploy event (success, failure, rollback, override) must be logged
- Deploy pack handles execution — this command handles governance
- If `gh` CLI is unavailable, CI check is skipped with warning (not a blocker)


## State Contract (Resumable)

This workflow uses `.nomark/state/{workflow-name}.json` for pause/resume across sessions or `/clear`.

- **Write state** after each step completion
- **Read state** on resume to pick up where you left off
- **Delete state** on workflow completion (success or failure)
- Schema: `.nomark/state/schema.json`

State is opt-in. If the workflow completes in a single session without interruption, state files are still written for audit trail but cleaned up at the end.
