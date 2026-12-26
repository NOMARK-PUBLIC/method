---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: resources
description: "Command interface for the .nomark/resources.json registry: lookup, search, scan, verify, add, import. Use when running /resources or looking up an endpoint. For the write-time reflex, resource-graph."
user-invocable: true
disable-model-invocation: false
---

# Resources — Verified Infrastructure Registry

Manage `.nomark/resources.json` — the verified, provider-agnostic registry of all infrastructure references. Prevents hallucination by requiring lookup before use.

**Rule:** Never write a resource name, URL, endpoint, or connection string from memory. Check this graph first.

ARGUMENTS: $ARGUMENTS

---

## Command Interface

```
/resources                    # Summary — counts by type, stale/unverified warnings
/resources lookup {query}     # Quick value lookup before writing any infra reference
/resources search {query}     # Broader search across all node fields
/resources stale              # List nodes needing re-verification
/resources graph              # Show dependency tree with verification status
/resources discover           # Build graph from live infrastructure (multi-provider)
/resources import-tf          # Import from terraform state
/resources import-env         # Import from .env and config files
/resources scan               # Find code references not in the graph
/resources verify             # Re-verify all stale/unverified nodes
/resources verify {id}        # Re-verify a specific node
/resources add {type} {name}  # Add and verify a single resource
```

If ARGUMENTS matches a subcommand above, run only that subcommand. Otherwise, show the summary.

---

## Pre-Flight

1. Check if `.nomark/resources.json` exists
2. If not: report "No resource graph found. Run `/resources discover` to build one from your infrastructure." and stop (unless subcommand is `discover`, `import-tf`, `import-env`, or `add`)
3. If yes: read the graph, count nodes by type and verification status

---

## (no args) — Summary

Read `.nomark/resources.json`. Display:

```
Resource Graph — {project name}
Last updated: {last_updated or "never"}
Providers: {list from providers map, or "none configured"}

| Type             | Count | Active | Stale | Unverified | Unreachable |
|------------------|-------|--------|-------|------------|-------------|
| resource_group   | 3     | 3      | 0     | 0          | 0           |
| sql_server       | 2     | 1      | 1     | 0          | 0           |
| endpoint         | 5     | 3      | 0     | 2          | 0           |
| env_var          | 12    | 10     | 2     | 0          | 0           |
| ...              |       |        |       |            |             |
| Total            | 44    | 39     | 3     | 2          | 0           |

{warnings if any stale/unverified/unreachable nodes}
```

If graph has 0 nodes: "Graph is empty. Run `/resources discover` to populate from live infrastructure."

---

## lookup {query} — Quick Value Lookup

For use mid-session when you need a specific value. This is the command Claude should call internally before writing ANY infrastructure reference.

1. Parse `{query}` — could be a name, partial name, type, or alias
2. Search in order:
   a. Exact alias match in `.aliases`
   b. Exact node key match (e.g., `rg:example-prod`)
   c. Partial name match across all nodes
   d. Tag match across all nodes
3. Display the match:

```
→ endpoint:example-api
  Type: endpoint
  URL: https://example-app.azurewebsites.net
  Provider: azure
  Status: active (verified 2026-03-29)
  Resource group: rg:example-prod
  Tags: example, api
```

4. If stale (>30 days): append warning "⚠ Stale — last verified {date}. Consider running `/resources verify endpoint:example-api`"
5. If no match: "Not found in resource graph. Verify it exists before using it."

---

## search {query} — Broader Search

Search across all node fields (name, url, fqdn, tags, type, provider):

```bash
jq '.nodes | to_entries[] | select(
  (.key | contains("{query}")) or
  (.value.name // "" | contains("{query}")) or
  (.value.url // "" | contains("{query}")) or
  (.value.fqdn // "" | contains("{query}")) or
  (.value.tags // [] | any(contains("{query}")))
)' .nomark/resources.json
```

Display results as a table: ID, Type, Name/URL, Provider, Status, Last Verified.

---

## stale — List Nodes Needing Attention

Show all nodes where:
- `verification_status == "stale"` (>30 days since verification)
- `verified == false` (unverified — from code scan or env import)
- `verification_status == "unreachable"` (last verification failed)

Display as a table with age since last verification:

```
Nodes needing attention:

| ID                    | Type       | Provider | Status      | Age     |
|-----------------------|------------|----------|-------------|---------|
| sql:staging-server    | sql_server | azure    | stale       | 45 days |
| endpoint:old-api      | endpoint   | aws      | unreachable | 12 days |
| var:METABASE_URL      | env_var    | any      | unverified  | —       |

Run /resources verify to refresh these nodes.
```

---

## graph — Show Dependency Tree

Render resource relationships using edges from the graph:

```
rg:example-prod (region) ✓ azure
├── sql:example-db-server ✓
│   ├── db:example ✓
│   │   ├── table:orders ✓
│   │   └── table:settings ✓
│   └── db:example-staging ⚠ stale
├── app:example-api ✓
│   ├── endpoint:https://example-app.azurewebsites.net ✓
│   └── var:EXAMPLE_DB_CONNECTION → sql:example-db-server
└── kv:example-vault ✓

vercel:nomark-site ✓ vercel
└── deploy:nomark-site-abc123 ✓

supa:nomark-db ✓ supabase
└── supa-fn:edge-handler ✓
```

Build the tree by:
1. Find root nodes (nodes with no incoming `belongs_to`/`hosted_on`/`deployed_in`/`defined_in` edges)
2. For each root: recursively render children via edges
3. Orphan nodes (no edges): list separately at bottom

Status icons: ✓ = active, ⚠ = stale, ✗ = unreachable, ? = unverified

---

## discover — Build Graph from Live Infrastructure

Full discovery against all detected cloud providers and backend services. Interactive — shows what was found, asks before writing.

### Step 1: Detect Providers

Check all — a project can use multiple:

| Provider | Detection | CLI Check |
|----------|-----------|-----------|
| Azure | `az` CLI available, `.azure/` dir, terraform `azurerm` provider | `which az && az account show` |
| AWS | `aws` CLI available, `~/.aws/` dir, terraform `aws` provider | `which aws && aws sts get-caller-identity` |
| GCP | `gcloud` CLI available, `~/.config/gcloud/`, terraform `google` provider | `which gcloud && gcloud config get-value project` |
| Vercel | `vercel` CLI available, `vercel.json`, `.vercel/` dir | `which vercel` |
| Supabase | `supabase` CLI available, `supabase/` dir | `which supabase` |
| Terraform | `terraform` CLI available, `*.tf` files | `which terraform` |

Also check for terraform files to detect providers from `required_providers` blocks. Can run `terraform init` if needed to access state.

### Step 2: Provider-Specific Discovery

For each detected provider, run discovery commands:

**Azure:**
```bash
az account show --query '{name:name, id:id}' -o json
az group list --query '[].{name:name, location:location}' -o json
az sql server list --query '[].{name:name, rg:resourceGroup, fqdn:fullyQualifiedDomainName}' -o json
az postgres flexible-server list --query '[].{name:name, rg:resourceGroup, fqdn:fullyQualifiedDomainName}' -o json
az webapp list --query '[].{name:name, rg:resourceGroup, url:defaultHostName}' -o json
az functionapp list --query '[].{name:name, rg:resourceGroup}' -o json
az keyvault list --query '[].{name:name, rg:resourceGroup}' -o json
az storage account list --query '[].{name:name, rg:resourceGroup}' -o json
az acr list --query '[].{name:name, rg:resourceGroup, url:loginServer}' -o json
```

**AWS:**
```bash
aws sts get-caller-identity
aws lambda list-functions --query 'Functions[].{name:FunctionName, runtime:Runtime}' --output json
aws s3api list-buckets --query 'Buckets[].Name' --output json
aws rds describe-db-instances --query 'DBInstances[].{id:DBInstanceIdentifier, engine:Engine, endpoint:Endpoint.Address}' --output json
```

**GCP:**
```bash
gcloud config get-value project
gcloud run services list --format=json
gcloud sql instances list --format=json
gcloud storage buckets list --format=json
```

**Vercel:**
```bash
vercel ls --json 2>/dev/null
vercel project ls --json 2>/dev/null
```

**Supabase:**
```bash
supabase projects list 2>/dev/null
supabase functions list 2>/dev/null
```

### Step 3: Build Nodes

For each discovered resource:
1. Determine node type from resource kind
2. Create node with `provider` field, all available metadata
3. Set `verified: true`, `verified_at: now`, `verified_by: "{discovery command}"`
4. Set `source: "discover"`
5. Build edges: resource → resource_group (`belongs_to`), database → server (`hosted_on`), etc.

### Step 4: Present Findings

```
Discovered resources across {N} providers:

Azure (subscription: "{name}"):
  {count} resource groups, {count} SQL servers, {count} web apps, ...

Vercel (team: "{name}"):
  {count} projects, {count} deployments

{count} unmatched references in code (not found in any provider)

Write to .nomark/resources.json? (y/n)
```

### Step 5: On Confirm

1. Merge with existing graph (update existing nodes, add new, never delete)
2. Update `providers` map with detected provider metadata
3. Set `last_updated` to current timestamp
4. Write `.nomark/resources.json`
5. Report: "Graph updated: {N} nodes ({M} new, {K} updated)"

---

## import-tf — Import from Terraform State

1. Check for terraform: `which terraform`
2. If `*.tf` files exist but no state: offer to run `terraform init`
3. Run: `terraform show -json 2>/dev/null`
4. If no state available: report and stop
5. Parse each resource in `.values.root_module.resources[]`
6. Map terraform resource types to graph node types with provider detection:
   - `azurerm_resource_group` → `resource_group` (azure)
   - `azurerm_mssql_server` → `sql_server` (azure)
   - `azurerm_mssql_database` → `database` (azure)
   - `azurerm_linux_web_app` / `azurerm_windows_web_app` → `webapp` (azure)
   - `azurerm_key_vault` → `keyvault` (azure)
   - `azurerm_storage_account` → `storage` (azure)
   - `aws_lambda_function` → `lambda` (aws)
   - `aws_s3_bucket` → `s3_bucket` (aws)
   - `aws_db_instance` → `rds_instance` (aws)
   - `google_cloud_run_service` → `cloud_run` (gcp)
   - `google_storage_bucket` → `gcs_bucket` (gcp)
   - `vercel_project` → `vercel_project` (vercel)
7. For each: create node with `source: "terraform_state"`, `verified: true`, `provider: "{detected}"`
8. Build edges from resource relationships (`resource_group_name` references, etc.)
9. Merge with existing graph
10. Report: "Imported {N} resources from terraform state"

---

## import-env — Import from Environment Files

1. Scan for: `.env`, `.env.*`, `appsettings.json`, `appsettings.*.json`, `docker-compose.yml`
2. For each file found, parse variables/values
3. For each variable:
   - Create `var:{KEY}` node with `source: "env_file"`, `source_file: "{path}"`
   - If value matches a URL pattern:
     - Azure: `*.azurewebsites.net`, `*.database.windows.net`, `*.blob.core.windows.net`
     - AWS: `*.amazonaws.com`, `*.execute-api.*`
     - GCP: `*.run.app`
     - Vercel: `*.vercel.app`
     - Supabase: `*.supabase.co`
     - Create corresponding `endpoint:` or `api:` node, link with `connects_to` edge
   - If value matches a connection string pattern:
     - `Server=tcp:` → parse server name, create `sql_server` node
     - `postgresql://` → parse host, create `pg_server` node
     - Link env var to server with `connects_to` edge
   - Sensitive values: store `value_pattern` (masked with `*`), never the actual value
4. Mark ALL imported nodes as `verified: false`, `source: "env_file"`
5. Report:

```
Imported from environment files:
  .env: 12 variables (3 with URLs, 2 connection strings)
  .env.production: 8 variables (2 with URLs)

Created 20 var: nodes, 5 endpoint: nodes, 2 sql_server: nodes
All marked UNVERIFIED — run /resources verify to confirm against live infrastructure.
```

---

## scan — Find Unregistered References in Code

Scan codebase for infrastructure references NOT in the graph:

### Step 1: Scan for Patterns

Search across all relevant file types (`.ts`, `.js`, `.json`, `.tf`, `.yml`, `.yaml`, `.env*`, `.py`, `.go`, `.rs`, `.config`):

```
Azure URLs:       https://{name}.azurewebsites.net, *.database.windows.net, *.blob.core.windows.net, *.vault.azure.net
AWS ARNs:         arn:aws:{service}:{region}:{account}:{resource}
AWS endpoints:    *.execute-api.*.amazonaws.com, *.s3.*.amazonaws.com
GCP URLs:         *.run.app, *.cloudfunctions.net
Vercel URLs:      *.vercel.app
Supabase URLs:    *.supabase.co
Connection strs:  Server=tcp:*, postgresql://*
TF references:    resource_group_name = "..."
Env var refs:     process.env.*, os.environ["*"], ${VAR_NAME}
```

### Step 2: Cross-Reference

For each reference found:
1. Check if it exists in `.nomark/resources.json` (by URL, name, or key)
2. If tracked: skip
3. If NOT tracked: add to unregistered list with file location

### Step 3: Report

```
Scan found {N} unregistered infrastructure references:

| Reference | Type | File | Line |
|-----------|------|------|------|
| https://staging.azurewebsites.net | Azure URL | src/config.ts | 42 |
| arn:aws:lambda:us-east-1:123:fn | AWS ARN | deploy/main.tf | 18 |
| process.env.METABASE_URL | Env var | src/analytics.ts | 7 |

Add these as unverified nodes? (y/n)
```

### Step 4: On Confirm

Add each as `verified: false`, `source: "code_scan"` node. Auto-detect provider from URL pattern.

---

## verify — Re-verify Stale or Unverified Nodes

### verify (no args) — All Needing Attention

1. Read `.nomark/resources.json`
2. Find nodes where `verification_status == "stale"` OR `verified == false` OR `verification_status == "unreachable"`
3. Group by provider
4. For each provider: check if the CLI tool is available
   - If not available: skip those nodes, report "Skipped {N} {provider} nodes — `{cli}` not available"
5. For each verifiable node: run the verification command from `_node_types[type].verify_cmd`
6. Update node based on result:
   - Success: `verified: true`, `verified_at: now`, `verification_status: "active"`
   - Failure: `verified: false`, `verification_status: "unreachable"` (never delete — history matters)
7. Write updated graph
8. Report:

```
Verified {N} resources:
  ✓ rg:example-prod — exists (azure)
  ✓ sql:example-db-server — exists, FQDN confirmed (azure)
  ✗ endpoint:staging-api — HTTP 404 (marked unreachable)
  ✓ vercel:nomark-site — exists (vercel)
  ⚠ table:legacy_orders — skipped (can't connect to DB without credentials)
  — lambda:old-handler — skipped (aws CLI not available)

Updated .nomark/resources.json
```

### verify {id} — Single Node

Same as above but for one specific node ID. If the node doesn't exist in the graph, report "Node '{id}' not found in resource graph."

---

## add {type} {name} — Add and Verify a Single Resource

1. Validate `{type}` is a known node type from `_node_types`
2. Determine provider from node type definition
3. If user provided a URL (for `endpoint`, `api_endpoint`, `service` types): use it for verification
4. Run the verification command for that type:
   - For `service` and `api_endpoint`: prompt for URL if not provided, default verification is `curl -s -o /dev/null -w '%{http_code}' {url}`
   - For cloud resources: run provider CLI command
5. If verification succeeds:
   - Create node with all discovered metadata
   - Set `verified: true`, `verified_at: now`, `verified_by: "{command}"`
   - Auto-add `belongs_to` edge if resource is inside a resource group
   - Write to graph
   - Report: "Added {type}:{name} — verified ✓"
6. If verification fails:
   - Report: "Verification failed for {type}:{name} — {error}. NOT added to graph."
   - Do NOT add the node

---

## Rules

- **NEVER delete verified nodes.** Mark as `decommissioned` instead. History matters.
- **Sensitive values are NEVER stored.** Store `value_pattern` (masked) for connection strings and secrets.
- **Graph is git-committed.** It's infrastructure documentation, not a cache.
- **Scan results start unverified.** Code references aren't proof of existence.
- **Terraform state is truth.** Import from state marks nodes as verified.
- **Re-verify on touch.** If you're about to use a node in a deploy, re-verify it first if stale.
- **Discover merges, never overwrites.** Existing nodes are updated, never deleted.
- **Provider per node.** A single graph holds resources from any number of providers.
