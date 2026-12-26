---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: fix
description: "Fix — In-Place Instinct Repair"
user-invocable: true
disable-model-invocation: true
---

# Fix — In-Place Instinct Repair

Repair an existing instinct in place: same ID, new version, updated content, lineage entry.

Use when an instinct's trigger, action, or scope is wrong but the core pattern is still valid.

## Usage

`/fix <instinct-id>`

Example: `/fix inst-20260331-001`

## Process

1. **Load target instinct:**
   - Read `tasks/instincts/index.json` to find the instinct entry
   - Read the instinct file at the path specified in the index
   - If instinct ID not found, report error and stop

2. **Present current state:**
   - Display the full instinct content (frontmatter + body)
   - Ask: "What needs to be fixed?" (or use $ARGUMENTS if provided)

3. **Apply fix:**
   - Rewrite the instinct content with the correction
   - Preserve the original `id`, `created`, `domain`, `source_session`
   - Update frontmatter:
     - `type: FIX`
     - `updated: <current ISO8601 timestamp>`
     - Increment `observations` by 1
   - Keep confidence unchanged (fixes don't boost confidence)

4. **Verification (Level 1 Governance):**
   - Re-read the modified file
   - Verify the fix was applied correctly
   - Confirm the instinct still has valid structure (frontmatter + Trigger + Action + Evidence sections)

5. **Append lineage entry** to `.nomark/instinct-lineage.md` under `## Entries`:
   - Compute version hash: first 7 characters of SHA-256 of the updated instinct file content
   - Format: `- id: <id> | v: <short-hash> | op: FIX | parent: null | trigger: operator-fix | summary: "<what was fixed>" | ts: <ISO8601>`

6. **Update `tasks/instincts/index.json`:**
   - Set `type: "FIX"` on the instinct entry (reflects last operation type)

7. **Output** summary: instinct ID, what was changed, lineage entry written.

## Rules

- Same ID — fixes do NOT create new instincts
- `type` in frontmatter reflects the last operation (FIX overwrites previous type)
- Every fix MUST append a lineage entry — no exceptions
- Confidence is NOT changed by a fix (only observations, confirms, and decay change confidence)
- If the instinct is fundamentally wrong (not just imprecise), consider `/learn-reject` + new `/capture` instead

ARGUMENTS: $ARGUMENTS
