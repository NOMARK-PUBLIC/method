---
name: task
description: "Manages Cowork hierarchical tasks with DAG dependencies and Linear sync. Use when asked to add task, what's ready, run feature, task status, sync tasks, show dependencies, task graph, triage, /task."
---

# Cowork Task Management — Hierarchical DAG with Linear Sync

You are managing Cowork's hierarchical task system. TASKS.md is the source of truth for all Cowork knowledge work, with full DAG dependencies and bidirectional Linear sync.

ARGUMENTS: $ARGUMENTS

## Parse Command

Parse the subcommand from `$ARGUMENTS`:
- If empty or "help" → show the command table below
- Otherwise → execute the matching subcommand

### Command Reference

| Command | Action |
|---------|--------|
| `list` | Show all items grouped by Epic, with computed READY state |
| `list ready` | Show only items where all `blocks` predecessors are DONE |
| `list blocked` | Show items with unresolved `blocks` dependencies |
| `list untriaged` | Show items in the Untriaged section |
| `add epic <title> [project]` | Create new Epic linked to Linear project |
| `add feature <epic-id> <title> [ONE-OFF\|RECURRING:cadence:day]` | Create Feature under Epic |
| `add story <feature-id> <title>` | Create Story under Feature |
| `add bug <feature-id> <title>` | Create Bug under Feature |
| `dep <source-id> <type> <target-id>` | Add dependency edge (blocks\|feeds\|follows) |
| `undep <source-id> <target-id>` | Remove dependency edge |
| `status <id> <new-status>` | Update item status |
| `run <F-CW-XXX>` | Execute a Feature's stories in dependency order |
| `graph` | Show full DAG as text adjacency list |
| `graph <id>` | Show sub-DAG for a specific item |
| `validate` | Check for cycles, orphans, stale chains, missing links |
| `sync` | Full bidirectional Linear sync |
| `push` | Push Cowork status → Linear |
| `pull` | Pull new Linear issues → Untriaged |
| `create <epic-id>` | Create Linear issues for unlinked items under Epic |
| `link <CW-id> <NOM-XX>` | Link Cowork item to Linear issue |
| `triage` | Interactive assignment of untriaged items |
| `add milestone <epic-id> <title> <target-date>` | Create Milestone under Epic |
| `milestone` | Show all milestones with status and risk |
| `template <F-CW-XXX>` | Show/set Feature automation template |
| `batch ready` | Group all READY items by route and present as work orders |

---

## Hierarchy Model

| Type | Prefix | Linear Entity | Contains |
|------|--------|--------------|----------|
| Epic | EP-CW-XXX | Project (existing) | Features, Milestones |
| Feature | F-CW-XXX | Issue (label: Feature) | Stories, Bugs |
| Milestone | M-CW-XXX | Linear Milestone | — (dependency target only) |
| Story | S-CW-XXX | Issue (label: Story, sub-issue) | — |
| Bug | B-CW-XXX | Issue (label: Bug, sub-issue) | — |

### Parent-Child Rules

- Epic contains Features and Milestones. Feature contains Stories and Bugs.
- Stories, Bugs, and Milestones are leaf nodes.
- Every Story/Bug belongs to exactly one Feature, every Feature to one Epic.
- Milestones belong to an Epic and serve as dependency targets (Features block Milestones).
- Items in Untriaged section have no parent — must be assigned before execution.

### Milestone Format in TASKS.md

```
### M-CW-XXX: Milestone Title

**Status:** ON TRACK|AT RISK|MISSED|ACHIEVED | **Linear Milestone:** NOM-M-XX | **Target:** YYYY-MM-DD
**Blocked by:** F-CW-XXX (title), F-CW-YYY (title)
**Risk:** One-line risk assessment or "No blockers."
```

Milestone status is computed:
- **ON TRACK** — all blocking Features progressing, no stale chains
- **AT RISK** — >50% of blocking Features are BLOCKED/WAITING, or any blocker overdue
- **MISSED** — target date passed with blocking Features incomplete
- **ACHIEVED** — all blocking Features DONE

---

## TASKS.md Format (v2)

Read TASKS.md and parse according to this grammar:

```
File = Meta, Dependencies, Epic*, Untriaged?
Meta = HTML comment with "Format: v2.0" and "Last sync:" ISO timestamp
Dependencies = "## Dependencies" + lines of "SOURCE --TYPE--> TARGET [note]"
Epic = H2 "## EP-CW-XXX: Title [Project]" + metadata line + Feature*
Feature = H3 "### F-CW-XXX: Title [TYPE]" + metadata lines + Story/Bug*
Story = "- [ ] **S-CW-XXX:** Title — `STATUS`" + metadata line
Bug = "- [ ] **B-CW-XXX:** Title — `STATUS`" + metadata line
Untriaged = "## Untriaged" + Story/Bug*
```

### Metadata Formats

**Epic metadata:** `**Status:** X | **Linear Project:** Y | **Priority:** Z`

**Feature metadata (multi-line):**
```
**Status:** X | **Linear:** NOM-XX | **Due:** YYYY-MM-DD | **Priority:** X
**Automation:** sequential|parallel|manual | **Route:** cowork|claude-code
**Template:** path/to/template.md   (optional)
**Cadence:** Every X | **Last run:** YYYY-MM-DD   (RECURRING only)
```

**Story/Bug metadata (line below checkbox):**
```
  Linear: NOM-XX | Done: acceptance criteria text | Route: cowork|claude-code
```

**Done-when discipline (F-065):** The `Done:` acceptance-criteria text this skill emits MUST be mechanical — a runnable command, checkable path, or exit-code condition. Vague criteria score S=partial in the allocation rubric (`.nomark/config/model-allocation.json`) and force work onto expensive tiers; `/analyze` flags them as AC_NO_VERIFICATION. Write the verification command first, then the criterion.

### Status Values

| Status | Stored | Meaning |
|--------|--------|---------|
| BACKLOG | Yes | Not triaged |
| TODO | Yes | Triaged, awaiting work |
| READY | Computed | TODO + all `blocks` predecessors DONE |
| IN PROGRESS | Yes | Active |
| IN REVIEW | Yes | Output exists, needs check |
| DONE | Yes | Complete with evidence |
| BLOCKED | Yes | External dependency |
| WAITING | Yes | Waiting on a person |
| CANCELLED | Yes | Killed |

**READY is never written to file.** Compute it by checking: status == TODO AND all `blocks` predecessors are DONE.

---

## DAG Operations

### Dependency Types

| Type | Semantics | Scheduling effect |
|------|-----------|-------------------|
| `blocks` | A must complete before B starts | Hard gate — B cannot be IN PROGRESS while A != DONE |
| `feeds` | A's output is B's input | Soft — B can start but should use A's output |
| `follows` | B comes after A | Ordering hint — can be overridden |

### Parsing Dependencies

Read the `## Dependencies` section. Each line:
```
SOURCE --TYPE--> TARGET [optional note]
```

SOURCE and TARGET can be:
- Cowork IDs: EP-CW-XXX, F-CW-XXX, S-CW-XXX, B-CW-XXX
- Linear issues: NOM-XXX
- Claude Code stories: US-XXX
- Milestones: [milestone: Name]

### Cycle Detection

On every write to Dependencies, validate acyclicity:
1. Build adjacency list from all `blocks` and `feeds` edges
2. Run topological sort
3. If cycle detected: REJECT the edit, report the cycle, do not write

### Computing READY State

For item X to be READY:
1. X.status == TODO
2. For every edge `Y --blocks--> X`: Y.status == DONE
3. For cross-system edges (NOM-XXX, US-XXX): read status from Linear MCP

### Stale Chain Detection

For `validate` command, flag:
- Any item IN PROGRESS for >3 days (check Linear updated_at if synced)
- Any `blocks` chain where the blocker is WAITING or BLOCKED for >3 days
- Any Feature with >50% stories BLOCKED or WAITING

---

## Linear Sync

### Entity Mapping

| Cowork | Linear | Direction |
|--------|--------|-----------|
| Epic (EP-CW-XXX) | Project (existing) | Read-only reference |
| Feature (F-CW-XXX) | Issue (label: Feature) | Bidirectional |
| Feature (RECURRING) | Linear recurring issue | Bidirectional — Linear owns recurrence schedule |
| Milestone (M-CW-XXX) | Linear Milestone | Bidirectional — sync status + target date |
| Story (S-CW-XXX) | Sub-issue (label: Story) | Bidirectional |
| Bug (B-CW-XXX) | Sub-issue (label: Bug) | Bidirectional |
| Dependency (blocks) | Issue relation | Push only |

### Status Mapping

| Cowork | → Linear status | Linear label |
|--------|----------------|-------------|
| BACKLOG | Backlog | — |
| TODO | Todo | — |
| IN PROGRESS | In Progress | — |
| IN REVIEW | In Review | — |
| DONE | Done | — |
| BLOCKED | Todo | Blocked |
| WAITING | Todo | Waiting External |
| CANCELLED | Canceled | — |

### Sync Subcommands

**status:** Compare TASKS.md items against Linear. Show drift table.

**push:** For each item with `Linear: NOM-XX`, map Cowork status → Linear status and call `save_issue`.

**pull:** Call `list_issues` for the team. Find issues NOT already linked in TASKS.md. Add to Untriaged section.

**create <epic-id>:** For each unlinked item under the Epic:
- Features → create Issue with Feature label under the Epic's Linear project
- Stories → create sub-issue with Story label under Feature's Linear issue
- Bugs → create sub-issue with Bug label under Feature's Linear issue
- Update TASKS.md with `Linear: NOM-XX` for each created issue

**link <CW-id> <NOM-XX>:** Add `Linear: NOM-XX` to the item's metadata.

**sync:** Run status detection → auto-push non-conflicting → flag conflicts for Reece.

### Sync Rules

1. Never create duplicate issues — check existing links first
2. Never overwrite assignee, priority, or description — status only
3. Features create parent issues; Stories/Bugs create sub-issues of their Feature
4. Cross-system deps (NOM-XXX already managed by Claude Code) are read-only
5. RECURRING feature templates don't sync — only instantiated runs do
6. Team: NOMARK. Workspace: NOMARK. Key: NOM.

---

## Feature Execution

### `run <F-CW-XXX>`

1. Read the Feature from TASKS.md
2. Build the sub-DAG of its Stories/Bugs
3. Determine automation type: sequential | parallel | manual
4. For **sequential**: execute stories in topological order of their dependencies
5. For **parallel**: execute all READY stories simultaneously
6. For **manual**: present the ordered list and ask Reece which to execute

### Story Execution

For each Story being executed:
1. Check Route: `cowork` or `claude-code`
2. If `cowork`:
   - Read the Feature's Template if present
   - Determine which Cowork skill to use (briefs → brief skill, emails → email, etc.)
   - Execute the work, capture output file path
   - Update Story status: TODO → IN PROGRESS → DONE
   - Add evidence: output file path
3. If `claude-code`:
   - Generate a work order: "In terminal at ~/repo, run: /build for story X"
   - Do NOT execute — Cowork cannot run code
   - Mark Story as WAITING with note "Routed to Claude Code"

### RECURRING Feature Instantiation

RECURRING features use **Linear's native recurring issues**. Linear owns the recurrence schedule.

When a RECURRING feature's cadence fires:
1. Linear creates the recurring issue automatically
2. `/task pull` picks up the new issue and instantiates Stories from the Feature template
3. Set all instantiated stories to TODO
4. Update Feature's `Last run` date
5. Execute according to automation type
6. When all instance stories complete, mark the Linear recurring issue instance as Done

The Feature template persists in TASKS.md — it defines the Story pattern. Linear handles scheduling.

**Auto-execution rules:**
- Stories that are pure data pulls (Linear queries, transcript reads, file reads) → auto-execute
- Stories that produce outward-facing content (drafts, emails, briefs) → present for Reece's review before DONE
- This can be tuned per-Feature via a `**Auto-approve:** true|false` metadata field

### Cross-System Dependencies

Dependencies can reference Claude Code items (US-XXX, NOM-XXX managed by Claude Code).

**Mirroring rule:** When a Cowork item depends on a Claude Code item, the dependency edge exists in BOTH:
- TASKS.md (this system)
- The relevant project's progress.md (managed by `/linear sync`)

The system that created the edge is the source of truth. The other mirrors read-only. `/task sync` and `/linear sync` maintain consistency.

---

## ID Management

### Auto-Increment

Maintain a counter per type. On `add`:
1. Scan TASKS.md for the highest existing ID per type
2. Increment by 1
3. Assign the new ID

### ID Format

- `EP-CW-001` through `EP-CW-999`
- `F-CW-001` through `F-CW-999`
- `S-CW-001` through `S-CW-999`
- `B-CW-001` through `B-CW-999`

---

## Output Rules

- TASKS.md is the source of truth — always read before writing
- Never fabricate status. Read Linear before reporting sync state.
- When adding items, preserve existing content — append or insert in correct position
- When updating status, only change the specific item's status marker
- After any write, validate the DAG (no cycles introduced)
- Return compact structured summaries, not raw data

---

## Batch Operations

### `batch ready`

Group all READY items by route:

```
## Ready for Cowork (knowledge work)
- S-CW-001: Research vendor incident [F-CW-001: Steering Committee Brief]
- S-CW-010: Pull open client issues [F-CW-002: Weekly Client Update]

## Ready for Claude Code (dev work)
- S-CW-020: Draft beta announcement [F-CW-020: Beta Launch Comms]
  Route to: ~/sigil — /build

## Blocked (not ready)
- S-CW-002: Draft steering committee brief — waiting on S-CW-001
- F-CW-010: Go-live checklist — waiting on NOM-57 (overdue)
```

This is the primary interface for the cycle allocator and morning brief scheduled tasks.
