---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: prd
description: "PRD — Generate Product Requirements Document"
user-invocable: true
disable-model-invocation: true
enforced_by:
  - scripts/analyze-consistency.cjs
---

# PRD — Generate Product Requirements Document

Create a structured PRD linked to a SOLUTION.md Feature entry. This is the bridge between product governance (SOLUTION.md) and execution (progress.md).

## The Traceability Chain

```
SOLUTION.md Feature Registry → PRD (this command) → progress.md stories
```

No PRD exists outside this hierarchy. Every PRD must link to a Feature entry.

ARGUMENTS: $ARGUMENTS

## Process

### 1. Check SOLUTION.md

Read SOLUTION.md. Find the Feature entry this PRD serves.

- If ARGUMENTS names a feature: find that Feature entry (e.g., "F-001" or feature name)
- If no Feature entry exists: propose one to the owner before proceeding
- If SOLUTION.md doesn't exist: flag it — "No SOLUTION.md found. Create one with /think first."

**Gate:** Do not generate a PRD without a linked Feature entry. This is the traceability rule.

### 2. Clarifying Questions

Ask 3-5 essential questions where the Feature entry is ambiguous:

1. **Problem/Goal** — What specific problem does this solve?
2. **Core Functionality** — What are the key user actions?
3. **Scope Boundaries** — What should it NOT do?
4. **Success Criteria** — How do we know it's done?
5. **Technical Constraints** — Any fixed specs from SOLUTION.md that constrain the approach?

Format with lettered options for quick response (e.g., "1A, 2C, 3B").

### 3. Generate PRD

Write to `tasks/prd-{feature-slug}.md` with these sections:

```markdown
# PRD: {Feature Name}

**Feature:** {F-XXX from SOLUTION.md}
**Epic:** {EP-XXX}
**Status:** Draft
**Created:** {date}

## Introduction
[One paragraph: what this feature does and what problem it solves]

## Goals
[Specific, measurable objectives — bullet list]

## User Stories

### US-001: {Title}
**Description:** As a {user}, I want {feature} so that {benefit}.
**Acceptance Criteria:**
- [ ] {Specific, verifiable criterion}
- [ ] {Another criterion}
- [ ] Typecheck/lint passes
- [ ] Tests pass with ≥80% coverage on modified files

[Repeat for each story]

## Functional Requirements
- FR-1: The system must {specific behavior}
- FR-2: When a user {action}, the system must {response}

## Non-Goals (Out of Scope)
[What this feature will NOT include — critical for scope management]

## Technical Considerations
[Constraints, dependencies, integration points, SOLUTION.md fixed specs that apply]

## Success Metrics
[How success will be measured]

## Open Questions
[Remaining unknowns]
```

### 4. Link Back to SOLUTION.md

Update the Feature Registry entry in SOLUTION.md:
- Set PRD field to `tasks/prd-{feature-slug}.md`
- Update Stories table with US-xxx entries from the PRD
- Set Feature status to IN PROGRESS if it was BACKLOG

### 5. Seed progress.md

Create or update progress.md with stories from the PRD, ready for `/build`:

```markdown
## Current Task
{Feature name} (Feature {F-XXX}, Epic {EP-XXX})
PRD: tasks/prd-{slug}.md

## Stories
### US-001: {title}
- **Status:** TODO
- **Goal:** {from acceptance criteria}
- **Done when:** {specific verification}
...
```

## Story Quality Rules

Each story must be:
- **Atomic** — one verifiable outcome, completable in <15 exchanges
- **Ordered** — dependencies first (schema → backend → frontend)
- **Verifiable** — acceptance criteria are specific commands or checks, not vague
- **Linked** — traceable to Feature entry in SOLUTION.md

"Works correctly" is bad. "Button shows confirmation dialog before deleting" is good.

## Section Budgets

Context is engineered, never accumulated (NDO Law 03) — a PRD that must fit a budget forces prioritisation:

- Introduction ≤ 120 words; every other prose section ≤ 200 words
- Total prose (everything except User Stories) ≤ 800 words
- User Stories are exempt — completeness beats brevity there

## Path Verification

Every file path written into a PRD or story is verified against the working tree first — existing paths as they are, paths to be created marked `(new)` under a verified parent directory. Never write paths from memory or convention (kernel DO NOT: no guessed infrastructure).

## Rules

- NEVER generate a PRD without a SOLUTION.md Feature entry
- NEVER skip clarifying questions — requirements are never as clear as they seem
- Always read SOLUTION.md fixed specs — PRD must not contradict them
- Always seed progress.md after PRD creation
- PRD lives in `tasks/` directory

## 6. Linear Sync (if available)

After seeding progress.md, offer to push stories to Linear:

```
PRD created with N stories seeded to progress.md.

Push to Linear? This will:
- Create N issues in Linear project "{project}"
- Link each story in progress.md with a linear_id (NOM-XX)
- Map: Feature → Linear Project, Stories → Linear Issues

Run `/linear create {project}`? (y/n)
```

If the user confirms, run `/linear create {project}` to sync.
If Linear MCP is not connected, skip silently — Linear sync is optional.
