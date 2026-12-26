---
name: resource-graph
description: "Lookup reflex for .nomark/resources.json before writing any resource name, URL, connection string, table or env var. Use when writing terraform, env or deploy config. For subcommands use resources."
---

# Resource Graph — Verified Infrastructure Registry

## The Rule

**Never write a resource name, URL, endpoint, connection string, database table, or environment variable from memory. Look it up in the resource graph first. If it's not in the graph, verify it exists, then add it.**

This is CHARTER II.1 (No Fake Data) applied to infrastructure. Provider-agnostic — works across Azure, AWS, GCP, Vercel, Supabase, and custom backend services.

## When This Skill Activates

- Writing or editing: Terraform, Bicep, CloudFormation, Pulumi
- Writing or editing: docker-compose, Dockerfile, k8s manifests
- Writing or editing: .env files, appsettings.json, config files
- Writing or editing: connection strings, API base URLs, webhook URLs
- Writing or editing: CI/CD pipelines referencing cloud resources
- Writing or editing: code that constructs URLs or references external services
- Writing or editing: vercel.json, supabase config, serverless.yml
- Any time you're about to type a resource name you didn't just read from a command

## The Graph

Lives at `.nomark/resources.json`. Separate from `graph.json` (which tracks work traceability). This tracks infrastructure truth. **Provider-agnostic** — each node carries its own `provider` field. A single graph can contain Azure, AWS, GCP, Vercel, Supabase, and custom service resources.

## The Lookup Protocol

### Before Writing ANY Infrastructure Reference

```
1. STOP — do not write the value from memory
2. SEARCH — check .nomark/resources.json for the reference
3. IF FOUND and verified:
   - Use the exact value from the graph
   - If verified_at > 30 days ago: re-verify first
4. IF FOUND but unverified:
   - Run the verification command
   - Update the node status
   - Then use it (or report failure)
5. IF NOT FOUND:
   - Run the discovery command for that resource type
   - If it exists: add to graph, mark verified, use it
   - If it doesn't exist: STOP. Report to user. Do not invent it.
6. NEVER proceed with a value you couldn't verify
```

### Quick Lookup Commands

```bash
# Search by name
jq '.nodes | to_entries[] | select(.key | contains("example"))' .nomark/resources.json

# Search by specific key
jq '.nodes["rg:example-prod"]' .nomark/resources.json

# Search by type
jq '.nodes | to_entries[] | select(.value.type == "endpoint")' .nomark/resources.json

# Search by provider
jq '.nodes | to_entries[] | select(.value.provider == "vercel")' .nomark/resources.json

# Search by tag
jq '.nodes | to_entries[] | select(.value.tags[]? == "example")' .nomark/resources.json

# List aliases
jq '.aliases' .nomark/resources.json
```

## Node Types

| Type | ID Prefix | Provider | Verification Command |
|------|-----------|----------|---------------------|
| `resource_group` | `rg:` | Azure | `az group show -n {name}` |
| `sql_server` | `sql:` | Azure | `az sql server show -n {name} -g {rg}` |
| `pg_server` | `pg:` | Azure | `az postgres flexible-server show` |
| `database` | `db:` | Any | `az sql db show` / provider-specific |
| `db_table` | `table:` | Any | SQL `INFORMATION_SCHEMA.TABLES` |
| `db_column` | `col:` | Any | SQL `INFORMATION_SCHEMA.COLUMNS` |
| `endpoint` | `endpoint:` | Any | `curl -s -o /dev/null -w '%{http_code}'` |
| `webapp` | `app:` | Azure | `az webapp show -n {name} -g {rg}` |
| `function_app` | `func:` | Azure | `az functionapp show` |
| `storage` | `storage:` | Azure | `az storage account show -n {name}` |
| `keyvault` | `kv:` | Azure | `az keyvault show -n {name}` |
| `secret_ref` | `secret:` | Azure | `az keyvault secret show` |
| `container_registry` | `acr:` | Azure | `az acr show -n {name}` |
| `env_var` | `var:` | Any | Check source file or app config |
| `connection_string` | `conn:` | Any | `az webapp config connection-string list` |
| `dns_record` | `dns:` | Any | `dig` or provider DNS API |
| `subnet` | `subnet:` | Azure | `az network vnet subnet show` |
| `nsg` | `nsg:` | Azure | `az network nsg show` |
| `managed_identity` | `mi:` | Azure | `az identity show` |
| `lambda` | `lambda:` | AWS | `aws lambda get-function` |
| `s3_bucket` | `s3:` | AWS | `aws s3api head-bucket --bucket {name}` |
| `rds_instance` | `rds:` | AWS | `aws rds describe-db-instances` |
| `gcs_bucket` | `gcs:` | GCP | `gsutil ls gs://{name}` |
| `cloud_run` | `run:` | GCP | `gcloud run services describe` |
| `vercel_project` | `vercel:` | Vercel | `vercel inspect {name}` |
| `vercel_deployment` | `deploy:` | Vercel | `vercel inspect {url}` |
| `supabase_project` | `supa:` | Supabase | `supabase projects list` |
| `supabase_function` | `supa-fn:` | Supabase | `supabase functions list` |
| `api_endpoint` | `api:` | Any | `curl` health check |
| `service` | `svc:` | Any | Provider-specific or `curl` |

## Edge Types

| Relation | Meaning | Example |
|----------|---------|---------|
| `belongs_to` | Child → parent resource group | `sql:x` → `rg:y` |
| `hosted_on` | Service → infrastructure | `db:x` → `sql:y` |
| `deployed_in` | App → resource group | `app:x` → `rg:y` |
| `connects_to` | Config → target service | `var:DB_URL` → `sql:y` |
| `defined_in` | Schema object → database | `table:x` → `db:y` |
| `reads_from` | App → data source | `app:x` → `db:y` |
| `writes_to` | App → data target | `app:x` → `storage:y` |
| `resolves_to` | DNS → endpoint | `dns:x` → `endpoint:y` |
| `protected_by` | Resource → security boundary | `app:x` → `nsg:y` |
| `stores_secret` | Key vault → secret | `kv:x` → `secret:y` |

## Verification Status

Every node carries:

```json
{
  "verified": true,
  "verified_at": "ISO-8601",
  "verified_by": "command that proved it",
  "verification_status": "active"
}
```

| Status | Meaning |
|--------|---------|
| `active` | Verified and reachable |
| `stale` | Verified >30 days ago, needs re-check |
| `unreachable` | Last verification failed (DNS/HTTP error) |
| `decommissioned` | Confirmed removed, kept for history |
| `unverified` | Added from config/code, not yet confirmed against live infra |

## Population Methods

### Method 1: Multi-Provider Discovery

Detect providers and run CLI commands. A project can use multiple providers.

**Azure:**
```bash
az group list --query '[].{name:name, location:location}' -o json
az sql server list --query '[].{name:name, rg:resourceGroup, fqdn:fullyQualifiedDomainName}' -o json
az webapp list --query '[].{name:name, rg:resourceGroup, url:defaultHostName}' -o json
az keyvault list --query '[].{name:name, rg:resourceGroup}' -o json
```

**AWS:**
```bash
aws lambda list-functions --query 'Functions[].{name:FunctionName}'
aws s3api list-buckets --query 'Buckets[].Name'
aws rds describe-db-instances --query 'DBInstances[].{id:DBInstanceIdentifier, endpoint:Endpoint.Address}'
```

**GCP:**
```bash
gcloud run services list --format=json
gcloud sql instances list --format=json
```

**Vercel:**
```bash
vercel ls --json
```

**Supabase:**
```bash
supabase projects list
supabase functions list
```

### Method 2: Terraform State Import

Parse `terraform.tfstate` or `terraform show -json`. Can run `terraform init` if needed.

```bash
terraform show -json | jq '.values.root_module.resources[]'
```

Each resource in state becomes a verified node. Provider detected from resource type prefix (`azurerm_` → azure, `aws_` → aws, `google_` → gcp).

### Method 3: Environment File Import

Scan `.env`, `.env.*`, `appsettings.json` for references. URL patterns create endpoint nodes. Connection strings create server/database nodes. All marked `unverified` (code references are not proof of existence).

### Method 4: Code Scan

Scan codebase for infrastructure references not in the graph:

```bash
# Azure URLs
grep -rhEo 'https://[a-z0-9-]+\.\(azurewebsites\.net\|database\.windows\.net\|blob\.core\.windows\.net\)' .

# AWS ARNs and endpoints
grep -rhEo 'arn:aws:[a-z0-9-]+:[a-z0-9-]*:[0-9]*:[a-zA-Z0-9/_-]+' .

# GCP URLs
grep -rhEo 'https://[a-z0-9-]+\.run\.app' .

# Vercel URLs
grep -rhEo 'https://[a-z0-9-]+\.vercel\.app' .

# Supabase URLs
grep -rhEo 'https://[a-z0-9]+\.supabase\.co' .
```

### Method 5: Audit Integration

When `/audit` runs, it cross-references code against the graph and flags unregistered references.

## Staleness and Decay

```
For each node where verified_at is set:
  age = now - verified_at
  if age > 30 days:
    set verification_status = "stale"
  if age > 90 days:
    flag for re-verification in session briefing
```

Stale nodes are still usable (better than guessing) but should be re-verified when touched.

## Anti-Patterns

| Anti-Pattern | Why It Fails |
|---|---|
| "I'll just use the name from last session" | Last session's memory is unreliable. Graph is committed to git. |
| "The resource group is probably named X" | "Probably" is a hallucination with extra steps. |
| "I'll add it to the graph after I deploy" | If deploy fails, the wrong name is now in code. Verify FIRST. |
| "This is a new resource, so it's not in the graph" | Correct — create it, then add it. Don't reference it until both are done. |
| "The graph is empty so I'll skip it" | Run `/resources discover` to populate it. |

## Relationship to Existing NOMARK Components

| Component | Relationship |
|---|---|
| `.nomark/graph.json` | Tracks work (epic→feature→story→commit). Resources graph tracks infrastructure. |
| `/audit` | Audit populates and verifies the resource graph during assessment. |
| `/verify` | Layer 3 (security) can cross-reference resources graph for stale secrets. |
| Provider verify scripts | Read from and write to the resource graph as verification cache. |
| `progress.md` | Resource graph is NOT task state. It's infrastructure truth. |
| `tasks/lessons.md` | "Always check resource graph" should be a proven instinct. |
| CHARTER II.1 | Resource graph is the enforcement mechanism for no-fake-data in infrastructure. |
