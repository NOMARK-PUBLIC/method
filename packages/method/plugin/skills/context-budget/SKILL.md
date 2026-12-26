---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: context-budget
description: "Context Budget — Token Consumption Analyzer"
user-invocable: true
disable-model-invocation: true
---

# Context Budget — Token Consumption Analyzer

Inventory everything loaded into the session and estimate token consumption.

## Process

1. **Inventory loaded components:**

| Category | Source | How to Count |
|----------|--------|-------------|
| CLAUDE.md | `.claude/CLAUDE.md` | Read file, count chars / 4 |
| CHARTER.md | `CHARTER.md` | Read file, count chars / 4 |
| NOMARK.md | `NOMARK.md` | Read file, count chars / 4 |
| SOLUTION.md | `SOLUTION.md` | Read file, count chars / 4 |
| Lessons | `tasks/lessons.md` | Read file, count chars / 4 |
| Progress | `progress.md` | Read file, count chars / 4 |
| Skills | `.claude/skills/*/SKILL.md` | Count files, sum chars / 4 |
| Agents | `.claude/agents/*/AGENT.md` | Count files, sum chars / 4 |
| Commands | `.claude/commands/**/*.md` | Count files, sum chars / 4 |
| MCP servers | settings.json `mcpServers` | Count servers, estimate 500 tokens per tool definition |
| Instincts | `tasks/instincts/index.json` | Count entries |

2. **Calculate budget:**
   - Default window: 200,000 tokens (configurable with `--window N`)
   - Approximate: 4 characters ≈ 1 token

3. **Display:**

```
## Context Budget Analysis

| Category      | Files | Est. Tokens | % of Window |
|---------------|-------|-------------|-------------|
| Governance    | 3     | 8,200       | 4.1%        |
| CLAUDE.md     | 1     | 2,100       | 1.1%        |
| SOLUTION.md   | 1     | 3,400       | 1.7%        |
| Skills        | 14    | 6,800       | 3.4%        |
| Commands      | 33    | 12,400      | 6.2%        |
| Agents        | 10    | 4,200       | 2.1%        |
| MCP tools     | 1     | 500         | 0.3%        |
| Lessons       | 1     | 200         | 0.1%        |
| Progress      | 1     | 800         | 0.4%        |
| **Total**     | **65**| **38,600**  | **19.3%**   |

Remaining for conversation: 161,400 tokens (80.7%)
```

4. **Flag issues:**
   - Any single item > 5% of budget → `⚠ {item} consumes {N}% — consider slimming`
   - Total loaded > 40% of budget → `⚠ System overhead is {N}% — consider removing unused packs`
   - Any skill > 2,000 tokens → `ℹ {skill} is large ({N} tokens) — is it needed this session?`

5. **Recommendations:**
   - List specific items to unload if over budget
   - Suggest packs to remove if not relevant to current project
   - Recommend CLAUDE.md slimming if it's the largest consumer

## Subcommands

### (no args) — Full Analysis
Run the full inventory and budget analysis.

### --json — Structured Output
Output as JSON for programmatic use.

### slim — Optimization Suggestions
Focus only on recommendations: what to remove, slim, or defer.

## Rules

- Token estimates are approximate (4 chars ≈ 1 token)
- Never modify files — report only
- Count only files that would be loaded at session start (governance docs, CLAUDE.md, lessons)
- Commands and skills are loaded on-demand, but count them as potential overhead

ARGUMENTS: $ARGUMENTS
