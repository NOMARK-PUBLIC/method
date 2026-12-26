---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: plan_feature
description: "Create a feature PRD for a specific subsystem with atomic user stories. Supports synthesis mode (--from-context) that turns the current conversation into a PRD without interviewing. Use when the owner wants to plan a feature, create implementation tickets, or create a PRD from the current context."
user-invocable: true
disable-model-invocation: true
---

# Plan Feature

> Governed by CHARTER.md. Traceability rule: no PRD without a SOLUTION.md Feature entry.
> Synthesis mode folds in `mattpocock/skills` (engineering/to-prd) — rewritten for NOMARK governance.

Create a feature PRD for a specific subsystem or feature area with atomic user stories.

## Usage

```bash
/plan_feature <feature-name>
```

## Arguments

- `<feature-name>` - The feature or subsystem to plan. If SOLUTION.md has a Feature Registry, the name should match a registered Feature.

## Process

### 0. SOLUTION.md Gate

Read SOLUTION.md Feature Registry. Find the Feature entry matching `<feature-name>`.

- If a Feature entry exists: proceed with its acceptance criteria and constraints
- If no Feature entry exists: propose one to the owner before proceeding:
  ```
  No Feature entry found for "{feature-name}" in SOLUTION.md.

  Proposed entry:
    Epic: EP-XXX — {suggest epic or existing epic}
    Feature: F-XXX — {feature-name}
    What it delivers: {one paragraph}

  Add to SOLUTION.md? (y/n)
  ```
- If owner approves: add to SOLUTION.md, then continue
- If owner declines: stop — no PRD without a Feature entry (traceability rule)

### 1. Research Requirements

Read from project documentation:

- `SOLUTION.md` - Feature registry, locked specs, acceptance criteria
- `CLAUDE.md` - System architecture and patterns
- Existing codebase patterns for similar functionality
- `progress.md` - Any prior work on this feature

### 2. Identify Implementation Components

Break down the feature into:

- Infrastructure components (if applicable)
- Backend services (APIs, data processing)
- Frontend components (UI, integrations)
- Security requirements
- Testing requirements (unit, integration)

### 3. Create Atomic Stories

Each story must be:

- **Atomic**: Completable in one session (< 3 files modified)
- **Ordered**: Schema → Infrastructure → Backend → Frontend
- **Verifiable**: Concrete acceptance criteria including verification commands

### 4. Generate PRD

When a critical field cannot be resolved from SOLUTION.md, the resource graph, prior sessions, or stable preferences, **do not guess** — emit a `[NEEDS CLARIFICATION: <question>]` marker inline (in the relevant `description` or `acceptanceCriteria` string) instead of confabulating a value (CHARTER Article II). `/derisk` resolves these markers via bounded Q&A before decomposition, and `/analyze` treats any unresolved marker as a CRITICAL blocker. A marker is always better than a silent assumption.

`files` entries follow the same rule as infrastructure names: verified against the working tree, or marked `(new)` under a verified parent directory — never conventional guesses.

Creates: `tasks/prd-{feature-name}.json`

```json
{
  "feature": "{feature-name}",
  "branchName": "feature/{feature-name}",
  "description": "What this feature does and why it's needed",
  "dependencies": [],
  "userStories": [
    {
      "id": "US-001",
      "title": "Short descriptive title",
      "description": "As a [role], I want [capability] so that [benefit]",
      "acceptanceCriteria": [
        "Specific verifiable condition",
        "Test command that proves it works"
      ],
      "priority": 1,
      "files": ["src/feature/index.ts", "tests/feature.test.ts"],
      "passes": false
    }
  ]
}
```

## Synthesis Mode (`/plan_feature <name> --from-context`)

When the conversation already contains the design (e.g. after `/brainstorming`, a `/prototype` answer, or a debugging post-mortem), synthesise the PRD from what is already known. **Do NOT interview the owner** — extract, don't elicit.

1. Explore the repo to confirm current state (if not already done). Use the project's domain language throughout; respect ADRs in the area you touch.
2. Sketch the major modules to build or modify. Actively look for **deep modules** — a lot of behaviour behind a small, testable interface that rarely changes. Confirm the module list and which modules get tests with the owner (one cheap checkpoint, not an interview).
3. Emit the JSON PRD and seed `progress.md` exactly as in the structured path below. Alongside it, write a prose PRD to `tasks/prd-{feature-name}.md` using this template:

```markdown
## Problem Statement      — the problem, from the owner's perspective
## Solution               — the solution, from the owner's perspective
## User Stories            — a long, exhaustive numbered list: "As an <actor>, I want <feature>, so that <benefit>"
## Implementation Decisions — modules, interfaces, schema/API contracts, architectural calls, dev clarifications
## Testing Decisions       — what makes a good test (behaviour not implementation), which modules get tests, prior art
## Out of Scope            — what is explicitly NOT included
## Further Notes           — anything else
```

**Every prose section ≤ 200 words** (NDO Law 03) — the JSON PRD carries the detail; the prose PRD carries the decisions. User Stories are exempt.

**No file paths or code snippets in the prose PRD** — they go stale fast. Exception: a `/prototype` snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape) may be inlined, trimmed to the decision-rich parts, noted as prototype-derived. Then offer Linear sync as in the structured path.

## Output Files

- `tasks/prd-{feature-name}.json` - Feature PRD with atomic stories
- Stories added to `progress.md` for tracking

## Verification

After creating PRD:

1. Validate JSON format
2. Ensure all stories are atomic (< 3 files per story)
3. Verify dependency ordering
4. Check acceptance criteria include verification commands
5. Confirm every `files` entry exists in the working tree or is marked `(new)`

## Integration

Links with:

- `/plan_assessment <feature>` - Technical feasibility analysis
- `/plan_architecture <feature>` - Implementation specifications
- `/build` - Executes stories from generated PRD

## Linear Sync

After creating the PRD and seeding progress.md, offer:

```
Feature planned with N stories. Push to Linear?
Run `/linear create {project}`? (y/n)
```

If confirmed, run `/linear create` to create issues and link `linear_id` in progress.md.
If Linear MCP is not connected, skip silently.

Feature to plan: $ARGUMENTS
