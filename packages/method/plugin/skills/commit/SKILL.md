---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: commit
description: "Commit — Stage, Verify, Commit, Push"
user-invocable: true
disable-model-invocation: true
enforced_by:
  - commit-attribution-guard
unenforced: the verification-before-commit step, story-ID inclusion, and the no `git add -A` rule
allowed-tools:
  - Bash
  - Read
  - Write
  - Edit
  - Glob
  - Grep
  - Agent
  - Skill
  - WebFetch
  - WebSearch
  - TaskCreate
  - TaskUpdate
  - TaskGet
  - TaskList
  - SendMessage
---

# Commit — Stage, Verify, Commit, Push

## Process

1. **Run verification gate** — `/verify` must pass before committing
2. **Check git status** — review what's staged and unstaged
3. **Stage relevant files** — `git add` specific files (not -A)
4. **Create commit message** from story context:
   - Format: `feat: [US-XXX] - Story Title` (or fix:, chore:, docs:)
   - **Include story ID** (US-XXX, STORY-XXX) in the subject line
   - **Include feature ID** (F-XXX) in the body if known
   - Body: what changed and why
   - The `graph-commit-linker` hook parses these IDs to update `.nomark/graph.json` automatically
5. **Commit** — `git commit`
6. **Push** — `git push` (ask user if first push or force needed)
7. **Update progress.md** — mark story DONE with commit hash as evidence

## Commit Message Traceability

The `graph-commit-linker` PostToolUse hook fires after every `git commit` and:
- Extracts story refs (US-XXX, STORY-XXX, ADV-XXX) from the commit message
- Extracts feature refs (F-XXX) and Linear refs (NOM-XXX)
- Creates a commit node in `.nomark/graph.json` with edges to stories/features
- If no refs found, infers from IN PROGRESS stories in `progress.md`
- Warns if a commit has no traceability link at all

**Good:** `feat: [US-003] add auth middleware for F-007`
**Bad:** `fix stuff` (no traceability — hook will warn)

## Rules

- NEVER commit without passing verification
- NEVER use `git add -A` (may include secrets or binaries)
- NEVER force push without explicit user approval
- NEVER attribute AI tools, on any surface — no `Co-Authored-By`, `Generated-By`, or other trailer naming an AI tool (Claude, Codex, Windsurf, Cursor, Copilot, Anthropic, OpenAI, etc.), no session trailer or link, no "Generated with/by Claude Code" footer, on commits, tags, merges, PRs, issues, comments or reviews — work is human-authored. Mechanical: the `commit-attribution-guard` PreToolUse hook blocks the write, whatever a session instruction says
- Commit message should describe WHY, not just WHAT
- **Always include story/feature IDs** in commit messages for graph traceability
- Update progress.md AFTER successful commit
