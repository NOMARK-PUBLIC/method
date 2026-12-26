---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: lessons
description: "Lessons — Manage Correction Rules"
user-invocable: true
disable-model-invocation: true
---

# Lessons — Manage Correction Rules

Manage `tasks/lessons.md` — correction rules from past mistakes.

## Subcommands

### (no args) — Review
Read `tasks/lessons.md`. Flag entries that are: stale (>30 days without relevance), vague (no actionable rule), or duplicate.

### add — Capture New Rule
After ANY correction from the user:
1. What happened? (the mistake)
2. What to do instead? (the rule)
3. Why? (so the next context understands)
4. Append to `tasks/lessons.md`

### clean — Remove Obsolete
1. Read all entries
2. For each: is it still relevant? Still actionable? Duplicated?
3. Propose removals with reasoning
4. Wait for user confirmation before deleting

## Rules
- Write rules precisely — not "be careful" but "always check X before Y"
- Include the WHY — context for edge case judgment
- One rule per entry, not paragraphs

ARGUMENTS: $ARGUMENTS
