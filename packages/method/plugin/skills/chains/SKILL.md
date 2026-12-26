---
name: chains
description: "Runs gated skill chains with typed envelopes, a hash-chained ledger, Supabase mirror and receipts. Use when asked to run a chain, verify the ledger, chain tier, exclusion set, mirror status, receipt."
user-invocable: true
---

# Chain Engine — Gated Skill Chains

The chain engine (F-077, distributed via F-080) runs declarative skill chains with fail-closed gates and a hash-chained, tier-earning ledger. This skill is the operator's map of the engine — the engine itself is deterministic code under `chains/`.

## Layout (pulled with the harness)

| Path | What |
|------|------|
| `chains/<id>/chain.yaml` | Chain manifest (validated against `chains/schema/chain.schema.json`) |
| `chains/<id>/executors.json` | Per-step executors: deterministic `run` commands or explicit `type: "model"` (opt-in cost) |
| `chains/gates/*.control.json` | Mechanical gate controls (`gate-control.schema.json`) — the verdict floor no skill can overrule |
| `chains/ledger/chain-ledger.jsonl` | THIS project's append-only ledger (never distributed; created on first run) |
| `chains/schema/exclusions.json` | THIS project's exclusion registry (empty template on first install) |
| `chains/runs/<run-id>/receipt.{json,md}` | Attestation receipt (F-078) — canonical, auto-emitted on live runs; mirrored to `.nomark/receipts/` |

## Commands

```bash
# Run a chain live (T0 chains need --approve; tiers are earned per-project, never inherited)
python3 chains/ledger/run_chain.py --chain chains/<id>/chain.yaml --approve

# Verify the local ledger hash chain / record schemas
python3 chains/ledger/verify_ledger.py
python3 chains/ledger/validate_records.py

# Supabase mirror (per-project partition = repo dir basename; override NOMARK_MIRROR_SOURCE_REPO)
python3 chains/ledger/mirror_supabase.py --status     # local vs mirror
python3 chains/ledger/mirror_supabase.py --sync       # append missing suffix
python3 chains/ledger/verify_ledger.py --source supabase   # verify from the mirror alone

# Exclusion sets (external-reach chains; names live ONLY in gitignored .nomark/private/exclusions/)
python3 chains/ledger/exclusions.py init <set>
python3 chains/ledger/exclusions.py add <set> "<name>"
python3 chains/ledger/exclusions.py check <set>/v<N> "<candidate>"   # exit 1 = excluded
python3 chains/ledger/exclusions.py verify <set>

# Attestation receipts (F-078) — auto-emitted on live runs; re-emit or verify any run
python3 chains/ledger/receipt.py emit <chain_run_id>                 # writes receipt.json + .md + .nomark/receipts/ mirror
python3 chains/ledger/receipt.py verify <receipt.json>               # exit 0 verified / 1 tampered / 2 IO
```

## Rules (non-negotiable, enforced by the engine)

- **Fail-closed everywhere:** missing executor, schema-invalid model envelope, absent/unparseable gate emission, unresolvable exclusion ref — all FAIL, never skip.
- **Gates are mechanical:** verdicts come from `gate_runner.py` executing the control's checks; model output cannot overrule a failing check.
- **Tiers are earned:** every chain starts at T0 on this project's own ledger (`chains/config/trust-gradient.json` thresholds). Autonomy never transfers between projects.
- **Mirror key is never local:** the service key resolves env → `.nomark/private/supabase.env` → `$NOMARK_PORTFOLIO_PATH/.private/supabase.env`. Key-less machines run fine and print `mirror: skipped — not configured` (the next keyed `--sync` self-heals).
- **External reach needs exclusions:** `blast_radius.reach: external` requires a resolvable `registry:<set>/vN` ref and a nomark-voice gate (schema-enforced).
- **Receipts derive from the ledger only:** generation re-verifies the full hash chain and fails closed on any break; undeclared values render as `unclassified`/`unproven`/`undeclared`, never omitted. v1 receipts are self-attested (local-ledger basis, stated in every receipt) — never present them as independent third-party attestation. Emission is failure-isolated: a missed receipt warns, never fails the run.

## Preconditions

`python3 -c "import jsonschema, yaml"` — fail loudly if absent (the engine needs both).

## Defining a new chain

1. `chains/<id>/chain.yaml` per `chain.schema.json` (id, lifecycle, autonomy_tier ceiling, blast_radius with honest rationale, steps with typed consumes/emits envelopes, gates).
2. `chains/<id>/executors.json` covering every step.
3. A control per gate in `chains/gates/` — checks are the floor; keep them mechanical.
4. Validate by running: schema validation happens at load; the first live run earns the first ledger record.
