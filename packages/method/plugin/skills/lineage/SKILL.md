---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: lineage
description: "Lineage — Instinct Version History Viewer"
user-invocable: true
disable-model-invocation: true
---

# Lineage — Instinct Version History Viewer

Read-only view of an instinct's lineage: all operations (CAPTURE, FIX, DERIVE, PRUNE) recorded against it.

## Usage

`/lineage <instinct-id>` — show history for a specific instinct
`/lineage` — show all lineage entries (full log)

## Process

1. **Read** `.nomark/instinct-lineage.md`

2. **Filter entries:**
   - If an instinct ID is provided ($ARGUMENTS), filter to entries where `id:` matches the given ID, OR where `parent:` matches the ID (to show derivations)
   - If no ID provided, show all entries

3. **Read current state** (if ID provided):
   - Look up the instinct in `tasks/instincts/index.json`
   - If found, read the instinct file and display current frontmatter summary
   - If not found (deleted by prune), note: "Instinct no longer exists — pruned"

4. **Display:**

```
## Lineage: <instinct-id>

**Current status:** <status from index, or "pruned/deleted">
**Type:** <type from frontmatter, or "legacy" if no type field>
**Confidence:** <current confidence>

### History (oldest → newest)

<filtered lineage entries, one per line>
```

If no entries found for the given ID:
```
No lineage entries found for <id>. This instinct predates the lineage system (legacy).
```

5. **Legacy instinct handling:**
   - Existing instincts without a `type` field in frontmatter are treated as `legacy` type
   - They function normally with `/instincts` and `/prune`
   - No migration is needed — the `type` field is optional for backward compatibility
   - New operations (fix, derive, capture reinforcement) will add the `type` field on first touch

## Rules

- Read-only — this command never modifies any files
- Legacy instincts (no `type` field) are valid and functional
- Show derivation links: if an instinct was derived from this one, include those entries

ARGUMENTS: $ARGUMENTS
