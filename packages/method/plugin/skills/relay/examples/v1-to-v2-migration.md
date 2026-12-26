# Schema evolution — `relay/v1` → `relay/v2` (illustrative)

This document shows **how** the schema evolves, not *what* v2 will contain. v2 does not exist yet. The purpose is to lock the migration pattern before anyone needs it, so breaking changes never arrive unannounced.

## Invariants across versions

These do not change:

- `schema_version` is hard-locked per major version. A `relay/v1` bundle is **never** opened by a `relay/v2` successor without explicit migration. A major-version mismatch at load time is a hard rejection, not a best-effort adaptation.
- Bundles are append-only. Migration produces a **new bundle** at the new version; the v1 original is preserved.
- `critical_facts` is never truncated during migration. If a v2 field change would lose information from `critical_facts`, that change is disallowed — pick a different design.
- `state.completed[].proof` is never weakened. v2 may add stronger proof types; it cannot remove or soften existing ones.

## The migration pattern

Any breaking schema change ships with three things. No exceptions.

1. **A migrator script:** `scripts/relay-migrate-{from}-to-{to}.cjs`
   - Reads a bundle at the old version.
   - Validates it against the old schema.
   - Produces a new bundle at the new version.
   - **Does not mutate the original.** The old bundle stays on disk with its original `bundle_id`; the migrated bundle gets a new `bundle_id` and records `parent_session.migrated_from: "<old_bundle_id>"`.

2. **A migration note** (this document's successor):
   - Lists every field added, removed, renamed, or whose semantics changed.
   - For each change: the motivation, the migration action, and whether information is lost. If information is lost, the migration fails loudly rather than silently dropping it.

3. **A test fixture pair:**
   - `examples/bundle-v{old}-sample.json` — a representative old bundle.
   - `examples/bundle-v{new}-sample.json` — the same work, expressed at the new version, produced by running the migrator against the old fixture.
   - CI runs the migrator against the old fixture and asserts byte-equivalent output with the new fixture. If the migrator drifts, CI fails.

## Illustrative example — hypothetical v2 changes

Suppose v2 wants to:

- **Add** `provenance` — a signed chain-of-custody record proving the bundle came from an authorised parent session.
- **Rename** `context.method` → `context.measurement_method` (more descriptive; same semantics).
- **Tighten** `state.completed[].proof` — the `type: "test_result"` variant now requires a structured object `{passed: number, failed: number, output: string}` instead of a free-text string.

The migrator from v1 to v2 would:

| v1 | v2 | Action |
|---|---|---|
| absent | `provenance` | Generate a best-effort provenance record marked `signed: false`. Bundle is valid but audited as "unsigned origin" until re-verified by an owner. **No silent upgrade to `signed: true`.** |
| `context.method` | `context.measurement_method` | Rename. Identity transform on the value. |
| `state.completed[].proof.value` (string for test results) | `state.completed[].proof.value` (object) | Parse the old string. If the migrator can extract counts reliably, produce the structured form. If parsing fails, **migration aborts** — the old bundle stays v1, and the owner must supply the structured proof manually. Silent parsing failure is worse than a hard stop. |

## Deployment order when introducing a new major version

1. Ship the migrator first. It is read-only on v1 and write-only on v2. Adding it does not change any existing behaviour.
2. Ship the v2 schema validator second. Parent sessions still write v1; v2 exists only as a destination format.
3. Flip parent sessions to emit v2 **only after** all active successors can read v2. The relay skill's `schema_version` constant is the switch. A staged rollout reads the portfolio's minimum-supported-version from a central config and refuses to emit v2 if any active successor surface reports v1-only.
4. v1 bundles on disk remain readable forever. Removing the v1 validator is a separate decision made well after the transition, and only after an audit confirms no in-flight bundles still sit at v1.

## What this buys us

- **No "surprise" breaking changes.** The contract is: `schema_version` is load-bearing, and major-version transitions require this migration pattern.
- **No silent data loss.** A migrator that cannot preserve `critical_facts` or `state.completed[].proof` fails loudly — the old bundle is safe, the owner is informed.
- **Reversibility.** The old bundle is never mutated. If v2 ships a regression, the fleet can roll back to reading v1 originals without archaeological recovery.
- **Auditability.** `parent_session.migrated_from` creates a traceable lineage across major versions, logged in `.nomark/peers/graph.json`.
