---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: learn-reject
description: "Learn Reject — Mark an Instinct as Wrong (-0.4 confidence)"
user-invocable: true
disable-model-invocation: true
---

# Learn Reject — Mark an Instinct as Wrong

User marks a captured instinct as incorrect or unhelpful. Reduces confidence by -0.4.

## Usage

`/learn-reject {instinct-id}`

## Process

1. Parse the instinct ID from arguments
2. Find the instinct file in `tasks/instincts/pending/` or `tasks/instincts/proven/`
3. If not found, report error and list available instinct IDs
4. Read the instinct file
5. Display the pattern:

```
## Rejecting: inst-YYYYMMDD-NNN

**Pattern:** [title]
**Domain:** [domain] | **Current confidence:** [N]
**Action:** [action summary]

Applying -0.4 confidence penalty.
```

6. Ask: "Why is this wrong? (brief reason for the evidence log)"
7. Update the instinct frontmatter:
   - `confidence` -= 0.4 (floor at 0.0)
   - `updated` = now
8. Append rejection evidence:
   ```
   - YYYY-MM-DD: REJECTED by user. Reason: [user's reason]. [Previous confidence → new confidence]
   ```
9. **If confidence drops below 0.3:**
   - Report: "Instinct marked for pruning (confidence below 0.3). Will be removed on next `/prune`."
10. **If was proven (confidence was >= 0.7) and now below 0.7:**
    - Move file from `proven/` to `pending/`
    - Remove from `tasks/lessons.md` `## Proven Instincts` section
    - Update index status
    - Report: "Instinct demoted from proven to pending."
11. Update `tasks/instincts/index.json`

ARGUMENTS: $ARGUMENTS
