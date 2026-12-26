---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: prune
description: "Removes expired instincts (confidence under 0.3) and applies staleness decay, logging each change to lineage. Use when a session starts or on /prune. Do NOT use to view status, use instincts instead."
user-invocable: true
disable-model-invocation: false
---

# Prune — Clean Expired Instincts

> **PROP-003 transition note (2026-05-10):** The deterministic, model-free
> staging step now lives in `scripts/instinct-decay.cjs --stage` (invoked via
> `/dream stage`). It identifies the same expire/decay/demote candidates this
> skill describes, but writes them to `tasks/instincts/staged/decay-*.json`
> *without mutating any source file*. Apply (the destructive part) still
> happens through this `/prune` skill until the apply phase is wired into
> `/dream` in a future story. Schedule `/dream stage` (not `/prune`) when
> running unattended.

Remove stale instincts and apply confidence decay. Run manually or automatically at session start.

## Process

1. Read `tasks/instincts/index.json`
2. Read each instinct file in `tasks/instincts/pending/`

### Expiry Check

3. For each pending instinct:
   - Calculate age: days since `created`
   - Calculate staleness: days since `updated`
   - If `confidence < 0.3`: **append PRUNE lineage entry** (see step 3a), then delete the instinct file and remove from index
   - If `staleness > 30 days` AND `confidence < 0.7`: apply decay (-0.1 to confidence). **Append PRUNE lineage entry** with trigger `decay`.
   - If confidence drops below 0.3 after decay: **append PRUNE lineage entry** with trigger `confidence-prune`, then delete

3a. **Lineage entry** — append to `.nomark/instinct-lineage.md` under `## Entries` BEFORE modifying/deleting the file:
   - Compute version hash: first 7 characters of SHA-256 of the instinct file content (before deletion)
   - Format: `- id: <id> | v: <short-hash> | op: PRUNE | parent: null | trigger: <decay|confidence-prune|manual-prune> | summary: "<reason>" | ts: <ISO8601>`

### Proven Instinct Decay

4. For each proven instinct:
   - If `staleness > 60 days`: apply decay (-0.1 to confidence). **Append PRUNE lineage entry** with trigger `decay`.
   - If confidence drops below 0.7: **append PRUNE lineage entry** with trigger `confidence-prune`, then demote back to `pending/`, move file, update index
   - Remove demoted instincts from `tasks/lessons.md` `## Proven Instincts` section

### Cleanup

5. Update `tasks/instincts/index.json` — remove deleted entries, update stats
6. Rebuild stats: total, pending, proven, promoted counts, set `last_pruned` to today

### Report

7. Output:

```
## Prune Report — YYYY-MM-DD

- Deleted: N expired instincts
- Decayed: N instincts (confidence reduced by 0.1)
- Demoted: N instincts (proven → pending)
- At-risk: N pending instincts within 7 days of expiry
- Healthy: N instincts unchanged
```

## Silent Mode

When invoked from Auto-Clear Protocol or session start, run silently — perform all operations but only output the one-line summary:

```
[Instincts pruned: N deleted, N decayed, N at-risk | M proven patterns active]
```

## Rules

- Never prune proven instincts without decay first — they earned their status
- Never prune promoted instincts — they're historical records
- Every prune/demotion/decay MUST append a lineage entry BEFORE modifying or deleting the file — no exceptions
- Log all deletions to enable audit if needed

ARGUMENTS: $ARGUMENTS
