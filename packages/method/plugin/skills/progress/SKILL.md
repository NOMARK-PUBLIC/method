---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: progress
description: "Progress — Manage Progress Tracking"
user-invocable: true
disable-model-invocation: true
---

# Progress — Manage Progress Tracking

Manage `progress.md` — the source of truth for task state.

## Subcommands

### (no args) — Status Overview
Read progress.md. Report: total stories, done count, in-progress, todo, blocked. Flag any stories missing evidence. If stories have `linear_id` fields, note linked vs unlinked counts.

### clean — Archive Old Entries
Move completed stories older than 30 days to "Completed Stories Archive" section. Keep active section lean.

### summary — Narrative Summary
Generate a narrative of all completed work from progress.md. Useful for standups, handoffs, or session summaries.

### patterns — Extract Codebase Patterns
Review completed stories for recurring patterns. If a pattern appears 3+ times, propose adding it to the "Codebase Patterns" section of progress.md. When a pattern proves stable, propose graduation to CLAUDE.md.

### metrics — Session Trend Analysis
Read `.nomark/memory/*.md` files and extract `metrics:` YAML blocks. Compute and display:
- Average exchanges per story completed
- Verification pass/fail ratio over time
- Average files modified per story
- Auto-clear frequency (% of sessions)
- Stories per session trend (improving or declining?)

Flag anomalies: sessions with 0 stories completed, high verification failure rates, or sessions exceeding 30 exchanges without an auto-clear.

ARGUMENTS: $ARGUMENTS
