---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: learn-confirm
description: "Learn Confirm — Validate an Instinct (+0.3 confidence)"
user-invocable: true
disable-model-invocation: true
---

# Learn Confirm — Validate an Instinct

User confirms a captured instinct is correct and useful. Boosts confidence by +0.3.

## Usage

`/learn-confirm {instinct-id}`

## Process

1. Parse the instinct ID from arguments
2. Find the instinct file in `tasks/instincts/pending/` or `tasks/instincts/proven/`
3. If not found, report error and list available instinct IDs
4. Read the instinct file
5. Display the pattern for confirmation:

```
## Confirming: inst-YYYYMMDD-NNN

**Pattern:** [title]
**Domain:** [domain] | **Current confidence:** [N]
**Action:** [action summary]

Applying +0.3 confidence boost.
```

6. Update the instinct frontmatter:
   - `confidence` += 0.3 (cap at 1.0)
   - `observations` += 1
   - `updated` = now
7. Append confirmation evidence:
   ```
   - YYYY-MM-DD: Confirmed by user. [Previous confidence → new confidence]
   ```
8. **If confidence crosses 0.7 threshold:**
   - Move file from `pending/` to `proven/`
   - Update `tasks/instincts/index.json` (status, file path, stats)
   - Append to `tasks/lessons.md` under `## Proven Instincts`
   - Report: "Instinct promoted to proven! Now loaded at session start."
9. **If confidence crosses 0.9:**
   - Report: "Instinct is now a promotion candidate. Run `/evolve` to check for skill clusters."
10. Update `tasks/instincts/index.json`

ARGUMENTS: $ARGUMENTS
