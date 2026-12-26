---
name: deploy-pack
description: "Deploy pack provider contract: deploy, rollback, health-check, env mapping, secrets, deploy.json. Use when /nmship deploys or /ci builds ship. Do NOT use for the checklist, use infra-deploy-checklist."
user-invocable: false
disable-model-invocation: false
---

# Deploy Pack — Provider Interface Contract

> Defines the contract that deploy provider packs must implement.
> `/nmship` delegates deployment execution to the active pack.

## When This Skill Activates

- When `/nmship` reaches Phase 3 (deploy execution)
- When `/ci` generates the ship stage
- When setting up `.nomark/deploy.json`

## The Contract

Every deploy pack must provide these capabilities:

### 1. Deploy

Execute a deployment to a specific environment.

**Inputs:**
- `environment` — target environment name (e.g., "non-prod", "prod")
- `commit` — git commit SHA to deploy
- `branch` — git branch name

**Outputs:**
- `success` — boolean
- `url` — deployed URL (if applicable)
- `deploy_id` — platform-specific deploy identifier

### 2. Rollback

Revert to a previous deployment.

**Inputs:**
- `environment` — target environment
- `previous_commit` — commit SHA to roll back to

**Outputs:**
- `success` — boolean
- `url` — rolled-back URL

### 3. Health Check

Verify a deployment is healthy.

**Inputs:**
- `environment` — target environment
- `url` — base URL to check
- `health_path` — path to health endpoint (default: "/health")
- `timeout` — seconds to wait (default: 30)
- `retries` — number of retries (default: 3)

**Outputs:**
- `healthy` — boolean
- `status_code` — HTTP status
- `response_time_ms` — response time

### 4. Environment Mapping

Map NOMARK environment names to platform-specific concepts.

| NOMARK Environment | Platform Concept |
|---|---|
| non-prod | Vercel preview, Azure staging slot, Supabase branch |
| prod | Vercel production, Azure production slot, Supabase main |

### 5. Required Secrets

List of secrets the pack needs, for `/ci` to reference in generated config.

Example: `["VERCEL_TOKEN", "VERCEL_ORG_ID", "VERCEL_PROJECT_ID"]`

## Configuration: `.nomark/deploy.json`

```json
{
  "$schema": "nomark-deploy-v1",
  "provider": "github-actions",
  "environments": {
    "non-prod": {
      "url": null,
      "health_check": null,
      "branch": "main",
      "auto_deploy": false
    },
    "prod": {
      "url": null,
      "health_check": "/health",
      "branch": "main",
      "auto_deploy": false
    }
  },
  "default_environment": "non-prod",
  "branch_policy": ["main", "release/*"],
  "pack_config": {}
}
```

### Field Reference

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `$schema` | string | yes | Always `"nomark-deploy-v1"` |
| `provider` | string | yes | Pack name: `"github-actions"`, `"vercel"`, `"supabase"`, `"azure"`, `"custom"` |
| `environments` | object | yes | Environment definitions |
| `environments.*.url` | string | no | Base URL for health checks |
| `environments.*.health_check` | string | no | Health check path or command |
| `environments.*.branch` | string | no | Branch that triggers deploy |
| `environments.*.auto_deploy` | boolean | no | Whether CI auto-deploys (default: false) |
| `default_environment` | string | yes | Default target for `/nmship` |
| `branch_policy` | string[] | yes | Branches allowed to deploy |
| `pack_config` | object | no | Provider-specific configuration |

## Default Pack: GitHub Actions Workflow Dispatch

The built-in pack triggers a GitHub Actions workflow via `gh workflow run`.

**Deploy:**
```bash
gh workflow run deploy.yml \
  --ref $BRANCH \
  -f environment=$ENV \
  -f commit=$COMMIT
```

**Rollback:**
```bash
gh workflow run deploy.yml \
  --ref $BRANCH \
  -f environment=$ENV \
  -f commit=$PREVIOUS_COMMIT \
  -f rollback=true
```

**Health Check:**
```bash
curl -sf --max-time $TIMEOUT "$URL$HEALTH_PATH"
```

**Required Secrets:** None (uses `gh` CLI authentication)

## Future Packs (Out of Scope)

These are planned as follow-on features:

| Pack | Platform | Key Integration |
|------|----------|-----------------|
| `vercel` | Vercel | Vercel MCP + Deploy API |
| `supabase` | Supabase | Edge functions + migrations via MCP |
| `azure` | Azure | App Service slots, Container Apps |
| `aws` | AWS | ECS, Lambda, Amplify |

Each pack will be a skill directory (`.claude/skills/deploy-pack-{provider}/`) with its own SKILL.md implementing this contract.

## Anti-Patterns

| Anti-Pattern | Why It Fails |
|---|---|
| Pack handles governance | Governance is `/nmship`'s job — packs only execute |
| Pack manages secrets directly | Use platform-native secrets (GitHub Secrets, etc.) |
| Pack auto-rolls-back | Destructive action — must go through `/nmship --rollback` |
| Hardcoded URLs in pack config | Use `.nomark/deploy.json` — values may vary per clone |
