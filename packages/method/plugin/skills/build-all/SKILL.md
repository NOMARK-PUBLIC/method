---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: build-all
description: "Build All — Execute All Stories Sequentially"
user-invocable: true
disable-model-invocation: true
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

# Build All — Execute All Stories Sequentially

Execute every story in progress.md sequentially until all pass. Each story follows `/build`.

## Process

### 1. Load Context
1. Read tasks/lessons.md (correction rules FIRST)
2. Read progress.md
3. Count: total stories, done, remaining
4. Report: "Starting build-all: X/Y stories complete"

### 2. Loop Until Complete

For each story where status is TODO (in order):

**2a. Pick next story** — highest priority TODO.

**2b. Implement** — follow `/build` process (TDD, atomic scope, minimal changes).

**2c. Verify** — run `/verify` (5-layer check). Read CLAUDE.md for project-specific commands.

**2d. If passes:**
- Commit: `feat: [US-XXX] - Story Title`
- Update progress.md: mark DONE with evidence
- Report: "US-XXX complete. X/Y done. Continuing..."
- Go to 2a

**2e. If fails:**
- Output: "BLOCKED on US-XXX — [reason]"
- Do NOT mark as DONE
- STOP the loop

**2f. If re-plan needed:**
- Implementation diverges, new blockers, or 3+ failed attempts
- STOP. Return to /plan.

### 3. Final Completion

When all stories pass:
1. `/simplify` — clean up across all changed files
2. `/verify` — full check on complete changeset
3. If passes → `/commit` → `/pr`
4. Report: "COMPLETE — All X stories implemented"

## Stop Conditions

| Condition | Action |
|-----------|--------|
| All stories DONE | Final completion (Step 3) |
| Verification fails | BLOCKED, stop loop |
| Escalation boundary hit | STOP, surface to user |
| 3+ attempts same story | STOP, return to /plan |

## Rules

- ONE story at a time (sequential)
- Full verification after each story
- Read CLAUDE.md for commands — never hardcode
- Never commit failing code
- Always update progress.md after each story
- If stuck, re-plan — don't grind
