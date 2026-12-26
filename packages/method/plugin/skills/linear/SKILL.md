---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: linear
description: "Linear — Bidirectional Issue Sync"
user-invocable: true
disable-model-invocation: true
---

# Linear — Bidirectional Issue Sync

Sync NOMARK stories (progress.md) with Linear issues. All operations run in a **subagent session** to keep the main context clean.

ARGUMENTS: $ARGUMENTS

## Delegation

**DO NOT execute Linear MCP calls directly.** Spawn a subagent for ALL work.

Parse the subcommand from `$ARGUMENTS`:
- If empty or "help" → show the help table below, do NOT spawn a subagent
- Otherwise → delegate to a subagent as described below

### Help (no subagent needed)

| Subcommand | Action |
|-----------|--------|
| `status` | Show linked stories with drift detection |
| `push` | Push local status to Linear |
| `pull <project>` | Pull issues from Linear project |
| `create <project>` | Create Linear issues from unlinked stories |
| `link <US-XXX> <NOM-XX>` | Manually link story to issue |
| `sync` | Full bidirectional sync |
| `repair <project>` | Fix orphaned issues — reparent to correct Epic/Feature |

### Subagent Dispatch

**Model allocation (F-065):** Before spawning the subagent, run
`node scripts/allocate.cjs score (--story <id> | --task "<one-line summary>") --record`
and pin the returned model+effort on the spawn — never spawn unpinned (the
allocation-guard hook enforces; `model:"inherit"` must be deliberate). After the subagent
returns and you re-verify its output, record
`node scripts/allocate.cjs outcome --allocation-id <id> --verified true|false`.
Rubric + catalog: `.nomark/config/model-allocation.json` (see `/allocate`).

Use the **Agent tool** with these parameters:

```
subagent_type: "general-purpose"
description: "Linear sync: {subcommand}"
prompt: <the full prompt below, with $ARGUMENTS substituted>
```

**After the subagent returns:**
1. Display the subagent's summary to the user
2. If the subagent reports **sync conflicts**, present each conflict and ask the user to choose a resolution, then spawn a follow-up subagent to execute the chosen resolutions
3. Do NOT re-read or re-process any MCP data — trust the subagent's output

---

## Subagent Prompt

Everything below this line is the prompt to pass to the subagent. Copy it verbatim, substituting `{subcommand_and_args}` with the parsed subcommand and arguments from `$ARGUMENTS`.

---

BEGIN SUBAGENT PROMPT

You are executing a Linear sync operation for the NOMARK project management system.

**Subcommand:** {subcommand_and_args}

## NOMARK ↔ Linear Mapping

All NOMARK entities map to Linear **issues** with parent-child relationships. No unlinked issues.

| NOMARK | Linear Issue Type | Parent | Notes |
|--------|------------------|--------|-------|
| Epic (EP-XXX) | Epic | — (top-level) | Strategic grouping |
| Feature (F-XXX) | Feature | Epic | Scoped deliverable, child of its Epic |
| Story (US-XXX) | Story | Feature | Atomic work unit, child of its Feature |
| TODO | Todo | | |
| IN PROGRESS | In Progress | | |
| DONE | Done | | |
| BLOCKED | Todo + "Blocked" label | | |

### Hierarchy Rules

- Every Story MUST have a parent Feature
- Every Feature MUST have a parent Epic
- Epics are top-level issues (no parent)
- When creating issues, always create top-down: Epic first, then Features, then Stories
- Use `parentId` on `save_issue` to establish parent-child relationships
- Use `issueType` on `save_issue` to set the issue type (Epic, Feature, Story)

## Entity Format in progress.md

Epics, Features, and Stories with a `linear_id` look like:

```markdown
## EP-001: NOMARK OS Core
- **Status:** IN PROGRESS
- **Linear:** NOM-10

### F-001: Governance Framework
- **Status:** IN PROGRESS
- **Linear:** NOM-11
- **Epic:** EP-001

#### US-001: Charter governance
- **Status:** DONE
- **Linear:** NOM-15
- **Feature:** F-001
- **Goal:** Immutable principles + Governance Board
- **Done when:** All 8 Article II principles present
```

The `Linear:` field is the link. If missing, the entity is unlinked.
The `Epic:` and `Feature:` fields establish the hierarchy. Every Feature must reference its Epic. Every Story must reference its Feature.

## Subcommand Implementations

### status

1. Read `progress.md`
2. Find all Epics, Features, and Stories with `Linear:` field
3. For each linked entity, call `get_issue` to fetch Linear status and verify parent relationship
4. Build a comparison table:

```
Entity       | Type    | Local Status   | Linear Status | Linear ID | Parent    | Drift?
-------------|---------|---------------|---------------|-----------|-----------|-------
EP-001       | Epic    | IN PROGRESS   | In Progress   | NOM-10    | —         | No
F-001        | Feature | IN PROGRESS   | In Progress   | NOM-11    | NOM-10 ✓ | No
US-001       | Story   | DONE          | Done          | NOM-15    | NOM-11 ✓ | No
US-002       | Story   | IN PROGRESS   | Todo          | NOM-16    | NOM-11 ✓ | YES
US-003       | Story   | TODO          | —             | —         | —         | Unlinked
```

5. Flag any status drift (local ≠ Linear)
6. Flag any broken parent relationships (missing parent, wrong parent, orphaned issues)
7. Return ONLY the table and a one-line summary (e.g., "5 entities: 3 linked, 1 drift, 1 unlinked, 0 orphaned")

### push

1. Read `progress.md`
2. Find all Epics, Features, and Stories with `Linear:` field
3. For each, map local status to Linear status and call `save_issue`:
   - TODO → transition to "Todo"
   - IN PROGRESS → transition to "In Progress"
   - DONE → transition to "Done"
   - BLOCKED → transition to "Todo", add "Blocked" label
4. Verify parent-child relationships are intact in Linear (warn if broken)
5. Return a compact report:

```
Pushed 5 entities to Linear:
  EP-001 (NOM-10): IN PROGRESS → In Progress ✓
  F-001 (NOM-11): IN PROGRESS → In Progress ✓  [parent: NOM-10]
  US-001 (NOM-15): DONE → Done ✓  [parent: NOM-11]
  US-002 (NOM-16): IN PROGRESS → In Progress ✓  [parent: NOM-11]
  US-003 (NOM-17): BLOCKED → Todo + Blocked ✓  [parent: NOM-11]
```

### pull <project>

1. Call `list_issues` filtered by project name — fetch ALL issue types (Epic, Feature, Story)
2. Read `progress.md`
3. Reconstruct the hierarchy from Linear's parent-child relationships:
   - Identify Epics (issues with type Epic, no parent)
   - Identify Features (issues with type Feature, parent is an Epic)
   - Identify Stories (issues with type Story, parent is a Feature)
4. For each Linear issue NOT already linked in progress.md:
   - Create the appropriate entry (Epic/Feature/Story) with title, `Linear:` ID, goal from description
   - Include `Epic:` or `Feature:` fields to preserve the hierarchy
5. Append new entities to progress.md in hierarchical order (Epic → its Features → their Stories)
6. Warn about any orphaned issues (Stories without a Feature parent, Features without an Epic parent)
7. Return:

```
Pulled 4 new entities from Linear project "NOMARK OS":
  EP-002: NOM-25 — Analytics Platform (Epic)
    F-003: NOM-26 — Dashboard Module (Feature, parent: NOM-25)
      US-004: NOM-27 — Add dashboard widget (Story, parent: NOM-26)
      US-005: NOM-28 — Fix chart rendering (Story, parent: NOM-26)
Warnings: 0 orphaned issues
```

### create <project>

Creates Linear issues for all unlinked entities in progress.md, preserving the full Epic → Feature → Story hierarchy. **No issue is created without a parent** (except Epics, which are top-level).

**Creation order matters — always top-down:**

#### Phase 1: Create Epics
1. Read `progress.md`
2. Find Epics (EP-XXX) WITHOUT `Linear:` field
3. For each unlinked Epic, call `save_issue`:
   - Title: epic title
   - Description: epic goal
   - Team: NOMARK
   - Project: `<project>` argument
   - Issue type: Epic
   - Status: mapped from local status
4. Update progress.md with the new `Linear:` ID for each created Epic

#### Phase 2: Create Features (children of Epics)
5. Find Features (F-XXX) WITHOUT `Linear:` field
6. For each unlinked Feature:
   - Resolve its parent Epic's Linear ID (from `Epic:` field → look up the Epic's `Linear:` ID)
   - If the parent Epic has no Linear ID, STOP and report error — the Epic must exist first
   - Call `save_issue`:
     - Title: feature title
     - Description: feature goal
     - Team: NOMARK
     - Project: `<project>` argument
     - Issue type: Feature
     - parentId: the parent Epic's Linear issue ID
     - Status: mapped from local status
7. Update progress.md with the new `Linear:` ID for each created Feature

#### Phase 3: Create Stories (children of Features)
8. Find Stories (US-XXX) WITHOUT `Linear:` field
9. For each unlinked Story:
   - Resolve its parent Feature's Linear ID (from `Feature:` field → look up the Feature's `Linear:` ID)
   - If the parent Feature has no Linear ID, STOP and report error — the Feature must exist first
   - Call `save_issue`:
     - Title: story title
     - Description: story goal + done condition
     - Team: NOMARK
     - Project: `<project>` argument
     - Issue type: Story
     - parentId: the parent Feature's Linear issue ID
     - Status: mapped from local status
10. Update progress.md with the new `Linear:` ID for each created Story

#### Validation
11. After all creates, verify no orphaned issues exist:
    - Every Story has a `Feature:` reference pointing to a Feature with a `Linear:` ID
    - Every Feature has an `Epic:` reference pointing to an Epic with a `Linear:` ID
12. Return:

```
Created 5 Linear issues in project "NOMARK OS":
  Epics:
    EP-001 → NOM-20: NOMARK OS Core
  Features:
    F-001 → NOM-21: Governance Framework [parent: NOM-20]
  Stories:
    US-001 → NOM-22: Charter governance [parent: NOM-21]
    US-002 → NOM-23: CLAUDE.md operational rules [parent: NOM-21]
    US-003 → NOM-24: NOMARK.md methodology [parent: NOM-21]

Hierarchy verified: 0 orphaned issues
```

### repair <project>

Finds open Linear issues that are missing parents or have incorrect parent relationships, and fixes them based on the local hierarchy in progress.md.

#### Phase 1: Audit
1. Call `list_issues` filtered by project name — fetch ALL open issues (not Done/Cancelled)
2. Read `progress.md` to build the expected hierarchy map:
   - Which Epic each Feature belongs to
   - Which Feature each Story belongs to
3. For each open Linear issue, check:
   - **Orphaned**: Issue has no `parentId` but should (Features and Stories)
   - **Wrong parent**: Issue has a `parentId` that doesn't match the expected parent from progress.md
   - **Missing type**: Issue has no `issueType` set (or wrong type)
   - **Unknown**: Issue exists in Linear but has no corresponding entry in progress.md
4. Build an audit report — do NOT make changes yet:

```
Repair audit for project "NOMARK OS":

  Orphaned (no parent):
    NOM-21 "Governance Framework" — Feature, expected parent: NOM-10 (EP-001)
    NOM-22 "Charter governance" — Story, expected parent: NOM-21 (F-001)

  Wrong parent:
    NOM-23 "CLAUDE.md rules" — Story, current parent: NOM-10 (Epic), expected: NOM-21 (Feature)

  Missing/wrong type:
    NOM-24 "Auth system" — no issueType set, expected: Feature

  Unknown (in Linear but not in progress.md):
    NOM-30 "Spike: caching" — Story, no parent, no local match

  OK (correct hierarchy):
    NOM-10, NOM-15, NOM-16

Summary: 6 open issues — 2 orphaned, 1 wrong parent, 1 missing type, 1 unknown, 3 OK
```

5. Present the audit to the user and **wait for confirmation** before proceeding to Phase 2

#### Phase 2: Fix (only after user confirms)
6. For each **orphaned** issue:
   - Look up the correct parent's Linear ID from progress.md
   - Call `save_issue` with the correct `parentId`
7. For each **wrong parent** issue:
   - Call `save_issue` with the corrected `parentId`
8. For each **missing/wrong type** issue:
   - Call `save_issue` with the correct `issueType`
9. For **unknown** issues:
   - Do NOT auto-fix — present options to the user:
     - a) Add to progress.md under a specific Epic/Feature
     - b) Leave as-is (user will handle manually)
     - c) Close the issue
10. Return:

```
Repair complete for project "NOMARK OS":
  Fixed 2 orphaned: NOM-21 → parent NOM-10, NOM-22 → parent NOM-21
  Fixed 1 wrong parent: NOM-23 → parent NOM-21 (was NOM-10)
  Fixed 1 missing type: NOM-24 → Feature
  Skipped 1 unknown: NOM-30 (user chose: leave as-is)

Hierarchy verified: 0 remaining orphans ✓
```

**IMPORTANT:** Always audit first, fix second. Never reparent or retype an issue without user confirmation.

### link <US-XXX> <NOM-XX>

1. Read `progress.md`
2. Find the story matching `<US-XXX>`
3. Verify the Linear issue exists: call `get_issue` with `<NOM-XX>`
4. Add `Linear: <NOM-XX>` field to the story in progress.md
5. Return:

```
Linked US-001 ↔ NOM-15 (Charter governance)
```

### sync

1. Run `status` logic to detect drift across all entity types (Epics, Features, Stories)
2. For each drifted entity, determine which is more recent:
   - If local entity has evidence of recent work (DONE with commit hash, recent status change) → mark as "push"
   - If Linear issue was updated more recently → mark as "pull"
   - If ambiguous → mark as **CONFLICT**
3. Verify parent-child relationships in Linear match local hierarchy:
   - Flag any broken parents (Linear parentId doesn't match expected hierarchy)
   - Flag any orphaned issues (no parent when one is expected)
4. Execute non-conflicting pushes and pulls
5. For any unlinked entities, run `create` logic to establish them with proper parent relationships
6. Return a structured report:

```
Sync complete:
  Pushed: EP-001 (IN PROGRESS → In Progress), US-001 (DONE → Done), US-003 (BLOCKED → Todo+Blocked)
  Pulled: US-005 (In Progress → IN PROGRESS)
  Created: F-002 → NOM-30 [parent: NOM-10]
  Hierarchy: all parent-child relationships verified ✓
  Conflicts (need user resolution):
    US-002: Local=IN PROGRESS (updated 2h ago), Linear=Done (updated 1h ago)
```

**IMPORTANT for conflicts:** Do NOT resolve conflicts yourself. Return the conflict list with both sides' state so the main agent can ask the user.

## Rules

- NEVER create duplicate Linear issues — always check for existing links first
- NEVER overwrite a Linear issue's assignee or priority — only sync status
- NEVER create a Story without a parent Feature, or a Feature without a parent Epic
- ALWAYS create issues top-down: Epics → Features → Stories (parent must exist before child)
- ALWAYS set `issueType` when creating issues (Epic, Feature, or Story)
- ALWAYS set `parentId` when creating Features (parent = Epic) and Stories (parent = Feature)
- If an entity is BLOCKED, add the "Blocked" label AND keep status as Todo
- Always use team "NOMARK" for issue creation
- Return ONLY structured summaries — no raw MCP JSON, no verbose explanations
- If a Story or Feature in progress.md is missing its `Epic:` or `Feature:` field, WARN the user — do not guess the parent

## MCP Tools Available

- `list_issues` — fetch issues by project/team/status (use to check for existing issues and hierarchy)
- `get_issue` — fetch single issue details (includes parentId for hierarchy verification)
- `save_issue` — create or update an issue (supports `issueType`, `parentId` for hierarchy)
- `list_projects` — find project by name
- `get_project` — get project details

## Output Format

Return your results as a structured summary. Keep it under 20 lines. Format:

```
## Linear {Subcommand} Result

{table or list of changes}

Summary: {one-line summary with counts}
```

END SUBAGENT PROMPT
