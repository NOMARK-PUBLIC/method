---
name: to-issues
description: "Breaks a plan, spec or PRD into independently grabbable issues as tracer-bullet vertical slices. Use when the owner wants a plan turned into issues or implementation tickets, or work broken down."
user-invocable: true
disable-model-invocation: false
---

# To Issues — Tracer-Bullet Vertical Slicing

> Adapted from `mattpocock/skills` (engineering/to-issues) — rewritten for NOMARK governance.
> Governed by CHARTER.md.

Breaks a plan into independently-grabbable issues using vertical slices (tracer bullets). This is the issue-tracker projection of NOMARK's Atomic Story Decomposition (CLAUDE.md): every slice is one verifiable outcome with a clear done-condition, independent of the next. Horizontal slices — "do all the schema work", "do all the UI" — are forbidden here for exactly the reason CLAUDE.md forbids "build auth system" as a story: they are not independently verifiable and they are not demoable.

The issue tracker and triage label vocabulary are whatever the companion `setup-engineering-skills` skill configured for this repo — Linear (via the GitHub/Linear MCP and the `/task` skill) or a local markdown backlog. If that mapping is missing, run `/setup-engineering-skills` before publishing.

## Process

### 1. Gather context

Work from whatever is already in the conversation context. If the owner passes an issue reference (issue number, URL, or path) as an argument, fetch it from the configured issue tracker and read its full body and comments. Do not reconstruct the source from memory — read it.

### 2. Explore the codebase (optional)

If you have not already explored the codebase, do so to understand the current state of the code. Issue titles and descriptions should use the project's domain glossary vocabulary, and respect ADRs in the area you are touching.

### 3. Draft vertical slices

Break the plan into **tracer bullet** issues. Each issue is a thin vertical slice that cuts through ALL integration layers end-to-end, NOT a horizontal slice of one layer.

Slices may be 'HITL' or 'AFK'. HITL slices require human interaction, such as an architectural decision or a design review. AFK slices can be implemented and merged without human interaction — these are agent-ready in NOMARK terms, eligible for autonomous execution within the project's trust/autonomy gates (CHARTER Article XI). Prefer AFK over HITL where possible; an AFK slice is one a trusted agent can carry to DONE without a human in the loop.

<vertical-slice-rules>
- Each slice delivers a narrow but COMPLETE path through every layer (schema, API, UI, tests)
- A completed slice is demoable or verifiable on its own
- Prefer many thin slices over few thick ones
</vertical-slice-rules>

### 4. Quiz the user

Present the proposed breakdown as a numbered list. For each slice, show:

- **Title**: short descriptive name
- **Type**: HITL / AFK
- **Blocked by**: which other slices (if any) must complete first
- **User stories covered**: which user stories this addresses (if the source material has them)

Ask the owner:

- Does the granularity feel right? (too coarse / too fine)
- Are the dependency relationships correct?
- Should any slices be merged or split further?
- Are the correct slices marked as HITL and AFK?

Iterate until the owner approves the breakdown. Do not publish before approval — an unapproved breakdown published as issues is acting beyond what was asked.

### 5. Publish the issues to the issue tracker

For each approved slice, publish a new issue to the configured issue tracker. Use the issue body template below. These issues are considered ready for AFK agents, so publish them with the correct triage label (the `ready-for-agent` role from the `triage` skill's vocabulary) unless instructed otherwise.

Publish issues in dependency order (blockers first) so you can reference real issue identifiers in the "Blocked by" field. Never invent issue identifiers — only reference identifiers that the tracker actually returned.

<issue-template>
## Parent

A reference to the parent issue on the issue tracker (if the source was an existing issue, otherwise omit this section).

## What to build

A concise description of this vertical slice. Describe the end-to-end behavior, not layer-by-layer implementation.

Avoid specific file paths or code snippets — they go stale fast. Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it here and note briefly that it came from a prototype. Trim to the decision-rich parts — not a working demo, just the important bits.

## Acceptance criteria

- [ ] Criterion 1
- [ ] Criterion 2
- [ ] Criterion 3

## Blocked by

- A reference to the blocking ticket (if any)

Or "None - can start immediately" if no blockers.

</issue-template>

Each published issue should satisfy the NOMARK atomic story bar: one verifiable outcome, a clear done-condition expressed as testable acceptance criteria, and independence from the next slice so a single agent can grab it, finish it, and have it verified without waiting on adjacent work.

**Done-when discipline (F-065):** Every acceptance criterion this skill emits MUST carry a mechanical "Done when" — a runnable command, checkable path, or exit-code condition. Vague criteria score S=partial in the allocation rubric (`.nomark/config/model-allocation.json`) and force work onto expensive tiers; `/analyze` flags them as AC_NO_VERIFICATION. Write the verification command first, then the criterion.

Do NOT close or modify any parent issue.
