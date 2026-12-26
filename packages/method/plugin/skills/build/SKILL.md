---
name: build
description: "Build — Execute Next Story"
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

# Build — Execute Next Story

## Process

1. **Read tasks/lessons.md** — correction rules FIRST
2. **Read progress.md** — find next TODO or IN PROGRESS story
3. **Read SOLUTION.md** — check active Feature acceptance criteria
4. **Implement using TDD:**
   - RED: write failing test from acceptance criteria
   - GREEN: minimum code to pass
   - REFACTOR: clean up without breaking tests
5. **Run verification** — read CLAUDE.md for project-specific commands
6. **If passes:** commit, update progress.md (DONE + evidence). If story has `linear_id`, push completion to Linear:
   - Call `save_issue` to transition status to "Done"
   - Append evidence summary to issue description
   - Continue to next story
7. **If fails:** fix and retry. After 3 failures: STOP, write BLOCKED to progress.md

## Escalation Boundaries

**Proceed autonomously:** Bug fix with clear root cause, story following the plan, verification failures.

**STOP and ask:** Auth/schema/CI-CD changes, design flaw not in plan, 3+ files outside scope, uncertainty >50%.

## Rules

- ONE story at a time
- Fresh context per story (re-read files, don't assume)
- Read CLAUDE.md for verification commands — never hardcode
- Commit format: `feat: [US-XXX] - Story Title`
- If stuck: activate systematic-debugging skill
- If re-plan needed: STOP, return to /plan
