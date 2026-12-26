---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: synthesize
description: "Synthesize — Cross-MCP Context Search"
user-invocable: true
disable-model-invocation: true
---

# Synthesize — Cross-MCP Context Search

Search across all connected MCPs simultaneously to build a unified context picture. Enterprise search — fans out across everything and synthesizes.

ARGUMENTS: $ARGUMENTS

## Process

### Step 1: Parse the Query

What is the user looking for?
- **Person:** search contacts, meetings, messages, tasks
- **Project:** search tasks, docs, code, meetings, messages
- **Topic:** broad search across all sources
- **Decision:** search meetings, messages, docs, memory
- **Timeline:** time-bounded search

### Step 2: Fan Out Across Connected MCPs

Launch parallel searches across all available sources. Not all will be connected — search what's available, note what's missing.

| Source | What to Search |
|--------|---------------|
| **Meetings** | Granola transcripts, action items, decisions |
| **Tasks** | Linear, ClickUp, Jira — issues, epics, status |
| **Docs** | Confluence, Google Drive — documents, wikis, specs |
| **Code** | GitHub via `gh` — PRs, issues, commits |
| **Chat** | Slack — conversations, threads |
| **Memory** | `.nomark/memory/` — session history, decisions |
| **Project** | SOLUTION.md, progress.md — product specs, current work |

### Step 3: Synthesize

```markdown
# Context Synthesis — [Query]

**Searched:** [sources actually queried]
**Not available:** [sources not connected]

## Summary
[2-3 sentence synthesis across all sources]

## [Source 1]
[Key findings with links]

## [Source 2]
[Key findings]

## Gaps
[What couldn't be found — source not connected or no results]

## Recommended Actions
[Based on findings, what should happen next]
```

### Step 4: Output

- Quick query → compact summary
- Deep query → full synthesis document
- Save substantial results to `.nomark/context/{query-slug}-{date}.md`
- Always note which sources weren't available

## Tips

- Read SOLUTION.md and BUSINESS-CONTEXT.md first as baseline context
- Use `.nomark/index.json` for structured memory search before grep
- Check what MCP servers are connected before searching
