---
name: authorize
description: "Creates or verifies a scoped, audit-logged authorization manifest workers cite as proof of owner approval. Use when the owner authorizes a batch of delegated work or a worker must verify its grant."
user-invocable: true
disable-model-invocation: false
allowed-tools:
  - Bash
  - Read
  - Write
---

# Authorize — scoped authorization manifest

Solves the trust-transfer-to-children problem: when the owner authorizes a batch of work and a parent session delegates to multiple child workers, the children have no independent way to verify the parent's claim of authorization. The manifest is durable, owner-signed, scope-bounded, audit-logged proof that workers can cite — and that later audits can verify.

## When to use

- Owner is about to spawn multiple delegated workers and wants verifiable provenance
- Owner is approving live API spend or other high-blast-radius batched work
- Owner is delegating CHARTER ratification, ADR promotions, or similar governance-bearing changes
- An ad-hoc "Owner approves all 10"-style blanket approval that future audit needs to trace

## Quick usage

```bash
# Create a manifest when the owner authorizes a batch:
node scripts/authorize.cjs create \
  --slug batch-1 \
  --owner "Owner Name" \
  --description "Batch finalisation — owner-authorised multi-worker delegation" \
  --features F-EXAMPLE-1,F-EXAMPLE-2 \
  --operations charter:amend,live:adr-0001,sign-off:release \
  --cost-ceiling-usd 10 \
  --max-workers 4 \
  --owner-quote "Owner approves the batch, spawn separate sessions to complete the work" \
  --approval "approved: batch finalisation — owner @ 2026-01-01T00:00:00Z" \
  --expires-at 2026-01-02T00:00:00Z

# A worker (or audit) verifies a manifest:
node scripts/authorize.cjs verify --path .nomark/authorizations/auth-YYYY-MM-DD-batch-1.json

# Worker records that it cited the manifest:
node scripts/authorize.cjs cite \
  --id auth-YYYY-MM-DD-batch-1 \
  --worker <agent-id> \
  --action "CHARTER Article XII ratification" \
  --cost-usd 0.001

# List active / expired / revoked manifests:
node scripts/authorize.cjs list

# Owner revokes a manifest before expiry:
node scripts/authorize.cjs revoke --id auth-YYYY-MM-DD-batch-1 --reason "Cancelling unspent budget"
```

## What lands when you create

- `.nomark/authorizations/auth-YYYY-MM-DD-{slug}.json` — the manifest (JSON, schema at `.nomark/authorizations/schema.json`)
- `.nomark/audit/authorizations.jsonl` — append-only audit log (created entries, citations, revocations)

## What workers should do

A worker accepting delegated work whose parent claims "owner authorized X" should:

1. **Locate the manifest.** Parent session names the manifest path in the worker prompt (or worker scans `.nomark/authorizations/` for an unexpired manifest matching the current scope).
2. **Verify before first action.** Run `node scripts/authorize.cjs verify --path <manifest>`. If it fails (expired, revoked, signature pattern mismatch, missing required field), STOP and report — do not act on unverifiable claims.
3. **Confirm scope.** Check that the operation the worker is about to perform is named in `scope.operations` and that the relevant Feature is in `scope.features`. Out-of-scope work needs a separate manifest.
4. **Respect the cost ceiling.** If `scope.cost_ceiling_usd` is set, sum the worker's projected spend (plus prior worker citations from the audit log) and refuse to exceed.
5. **Cite the manifest** in evidence files (`.nomark/evidence/{STORY}.md` should reference the manifest ID) and in commit metadata (`Authorized-By: <manifest_path>` trailer is fine, but no Co-Authored-By trailers per CLAUDE.md).
6. **Append a citation** to the audit log via `cite` — links the worker's actions to the manifest in the audit trail.

## What audit verifies later

For any commit citing `Authorized-By: <manifest_path>`:
1. Manifest file exists
2. Manifest passes `verify` (or did at the time the commit was made — check audit log for expiry-at-citation-time)
3. `source.owner_quote` matches a real owner message in persisted session transcripts (`.nomark/sessions/*.jsonl`)
4. The cited operation falls within `scope.operations`
5. Cumulative spend across the manifest's citations does not exceed `scope.cost_ceiling_usd`

If any of these fail, the commit's authorization is questionable and the audit flags it.

## Format notes

- `approval` field reuses the freeform pattern from `.nomark/config/owner-signature.json` (introduced by CHARTER Article XII.3). Future hardening: switch that file's `format` to `pgp` or `hmac` and `approval` becomes cryptographically verifiable.
- `source.owner_quote` is the **load-bearing provenance signal** in the MVP. Audit verifies it by searching session transcripts for the literal string. Hash-based provenance (`source.parent_message_hash`) is optional and recommended once messages are content-addressable.
- Manifests are forward-only — never edit a created manifest. Revoke or let expire; create a new one if scope needs to change.

## Relationship to other governance primitives

| Primitive | Scope | Use when |
|---|---|---|
| `scripts/authorize.cjs` (this skill) | Batch delegation | Parent session is authorizing multiple workers / multiple operations |
| `scripts/high-agency-grant.cjs` (CHARTER Article XII.3) | Single high-agency operation | A specific gated phrase is needed in a specific command |
| `.nomark/config/owner-signature.json` | Owner-identity primitive | Both above reuse this for the `approval` line pattern |

The manifest is the broader scope; grants are point-in-time per-action checkpoints inside manifest scope.
