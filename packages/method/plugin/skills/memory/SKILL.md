---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: memory
description: "Memory — Git-Native Session Memory"
user-invocable: true
disable-model-invocation: true
---

# Memory — Git-Native Session Memory

Manage `.nomark/memory/` — session history committed to git with structured frontmatter.

## Data Architecture

```
.nomark/
├── memory/
│   ├── 2026-03-27.md     ← YAML frontmatter + markdown body (human + machine readable)
│   └── 2026-03-26.md
├── index.json             ← search index (auto-rebuilt by session-end hook from frontmatter)
└── graph.json             ← traceability graph (epic → feature → story → session → commit)
```

## Memory File Format

When saving a session, use YAML frontmatter:

```markdown
---
type: session
date: 2026-03-27
feature: F-001
stories: [US-001, US-002]
decisions:
  - topic: auth approach
    choice: JWT with RS256
    rationale: Stateless, CDN-compatible
tags: [auth, architecture, jwt, security]
metrics:
  exchanges: 24
  stories_completed: 2
  stories_blocked: 0
  verification_passes: 3
  verification_failures: 0
  files_modified: 7
  auto_clears: 1
---

## Session Summary

[What was done, key decisions, what's next]

## Decisions

- Chose JWT over session cookies because...

## Next Session

- Continue with US-003
- Need to resolve: rate limiting approach
```

The session-end hook automatically parses this frontmatter and rebuilds `.nomark/index.json`.

## Subcommands

### save — Write Session to Memory

1. Summarize this session: what was done, decisions made, what's next
2. Identify: which feature? which stories? what decisions? what tags?
3. Collect session metrics:
   - `exchanges` — estimate total back-and-forth exchanges this session
   - `stories_completed` — count of stories moved to DONE
   - `stories_blocked` — count of stories moved to BLOCKED
   - `verification_passes` / `verification_failures` — count of verify runs and outcomes
   - `files_modified` — count of distinct files edited
   - `auto_clears` — count of /clear runs this session
4. Write to `.nomark/memory/YYYY-MM-DD.md` with YAML frontmatter including metrics (append if date file exists — add `\n---\n` separator between sessions)
5. Update `.nomark/graph.json` (see Graph Updates section)
6. Git add and commit

**When to save:** Story completion, before /clear, natural session boundaries. Do NOT save empty sessions.

### (query) — Structured + Full-Text Search

Two-layer search:

1. **Index search** — Read `.nomark/index.json`. Search tags, features, decision topics for the query.
2. **Full-text search** — Grep `.nomark/memory/*.md` for the query string.
3. Show results grouped by: structured matches (from index) then text matches (from grep).

### today — Show Today's Sessions
Read `.nomark/memory/YYYY-MM-DD.md` for today's date.

### since (period) — Show Recent
Read memory files from the last N days/weeks. Example: `since 1 week`

### list — List All Memory Files
List all files in `.nomark/memory/` with dates and sizes. Show index stats if available.

### graph — Show Traceability Graph

Read `.nomark/graph.json`. Display the chain for the current or specified work.

**Usage:**
- `/memory graph` — show graph for current Feature (from progress.md)
- `/memory graph F-001` — show graph for a specific Feature
- `/memory graph US-005` — show graph for a specific Story
- `/memory graph --full` — show entire graph

**Display format:**
```
EP-001: Governance-first restructure
  └── F-001: NOMARK v2
        ├── US-017: /linear command
        │     ├── session: 2026-03-27 (Linear integration)
        │     │     └── decision: command-driven sync, not hooks
        │     └── commit: abc1234 "feat: [US-017] Linear command"
        │           └── linear: NOM-38
        ├── US-021: graph.json traceability
        │     └── session: 2026-03-27 (elite refinements)
        ...
```

## Graph Schema

`.nomark/graph.json` structure:

```json
{
  "version": 1,
  "nodes": {
    "EP-001": { "type": "epic", "title": "...", "status": "ACTIVE" },
    "F-001":  { "type": "feature", "title": "...", "status": "IN PROGRESS" },
    "US-017": { "type": "story", "title": "...", "status": "DONE", "linear_id": "NOM-38" },
    "session:2026-03-27:1": { "type": "session", "date": "2026-03-27", "summary": "..." },
    "commit:abc1234": { "type": "commit", "hash": "abc1234", "message": "..." },
    "decision:2026-03-27:cmd-sync": { "type": "decision", "topic": "...", "choice": "...", "rationale": "..." }
  },
  "edges": [
    { "from": "EP-001", "to": "F-001", "rel": "contains" },
    { "from": "F-001", "to": "US-017", "rel": "contains" },
    { "from": "US-017", "to": "session:2026-03-27:1", "rel": "worked_in" },
    { "from": "US-017", "to": "commit:abc1234", "rel": "shipped_by" },
    { "from": "US-017", "to": "NOM-38", "rel": "tracked_in" },
    { "from": "session:2026-03-27:1", "to": "decision:2026-03-27:cmd-sync", "rel": "decided" }
  ]
}
```

**Node types:** `epic`, `feature`, `story`, `session`, `commit`, `decision`
**Edge relations:** `contains`, `worked_in`, `shipped_by`, `decided`, `tracked_in`

## Graph Updates

When running `save`, also update `.nomark/graph.json`:

1. **Read** existing graph.json (create if missing with `{"version": 1, "nodes": {}, "edges": []}`)
2. **Extract** from this session's frontmatter:
   - Feature → ensure feature + epic nodes exist with `contains` edge
   - Stories → ensure story nodes exist with `contains` edge to feature
   - Decisions → add decision nodes with `decided` edge to session
3. **Extract** from progress.md:
   - Any stories marked DONE since last save → find their commit hash, add commit node + `shipped_by` edge
   - Any stories with `linear_id` → add `tracked_in` edge
4. **Create** session node with `worked_in` edges to each story touched
5. **Write** updated graph.json
6. **Git add** graph.json with the memory commit

**Idempotency:** Nodes are keyed by ID. Adding a node that already exists updates it (status, title). Edges are deduplicated by (from, to, rel) tuple.

## Rules

- Memory is for decision history (why we did it)
- progress.md is for task state (what to do next)
- graph.json is for traceability (how everything connects)
- Always use YAML frontmatter when saving — the index depends on it
- Don't duplicate progress.md content into memory
- Memory files are committed at session end via hook

ARGUMENTS: $ARGUMENTS
