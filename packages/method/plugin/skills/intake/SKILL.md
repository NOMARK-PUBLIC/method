---
name: intake
description: "Reads pending briefs from .nomark/briefs and the portfolio work-queue and starts execution. Use when briefs are pending at session start, on /intake or pick up work, or when a scheduled trigger fires."
user-invocable: true
disable-model-invocation: false
---

# Intake — Work Pickup and Execution Start

Reads pending briefs, presents them to the operator (or auto-claims on trigger),
and starts the execution pipeline.

## When This Activates

- Session start: if `.nomark/briefs/` or portfolio `work-queue/{this-repo}/` has pending briefs
- Operator runs `/intake` explicitly
- Scheduled trigger fires with new work available
- After `/work-brief --target self` writes a local brief

## Input

```
/intake [--source local|portfolio|all] [--auto] [--brief <brief-id>]
```

- `--source` — where to look. Default: `all` (both local and portfolio)
- `--auto` — auto-claim highest priority brief without prompting (for triggers)
- `--brief` — claim a specific brief by ID

## Process

### Step 1: Scan for Briefs

Briefs come in two formats. Both must carry a `status` field; both follow the same lifecycle (`pending → claimed → completed | blocked`).

| Format | Location | Status field | Used for |
|--------|----------|--------------|----------|
| JSON | `.nomark/briefs/*.json` | top-level `status` key | Linear / n8n dispatched briefs |
| Markdown | `.nomark/briefs/*.md` | YAML frontmatter `status:` | Owner-written or cross-session briefs |

**Local briefs:**
```
Scan .nomark/briefs/*.{json,md} where status == "pending"
```

For `.md` files, parse YAML frontmatter and read the `status` key.

**Portfolio briefs:**
```
If NOMARK_PORTFOLIO_PATH is set:
  Scan $NOMARK_PORTFOLIO_PATH/work-queue/{this-repo}/*.{json,md} where status == "pending"
```

Sort by: priority (urgent first), then date (oldest first).

**Status taxonomy** (closed set — extend only with owner approval):

| Status | Meaning | Action by /intake |
|--------|---------|-------------------|
| `pending` | Awaiting claim | Claimable; surfaced in operator picker |
| `claimed` | In progress in another session | Skip; visible to operator only via `--source all --include-active` |
| `completed` | Done with evidence | Skip; eligible for archive after 7 days |
| `blocked` | Stuck on dependency or owner action | Surface as blocked; do not auto-claim |
| `pending-owner` | Needs owner decision before any session can act | Surface as needing owner; do not claim |
| `pending-routing` | Cross-repo brief deposited in wrong queue | Skip; surface for owner-side reroute |

A brief without a `status` field is treated as `pending` for backward compatibility but generates a warning in the operator picker.

### Step 2: Present to Operator (interactive mode)

```
## Pending Work

| # | ID | Priority | Type | Intent | Source |
|---|------|----------|------|--------|--------|
| 1 | BRF-2026-04-03-auth-fix | urgent | bugfix | Fix token validation | cowork |
| 2 | BRF-2026-04-03-content | normal | feature | Refresh landing copy | cowork |
| 3 | BRF-2026-04-02-docs | low | research | Update API docs | self |

Pick a brief to start (number), or:
- `all` — execute all in priority order via /autopilot
- `skip` — acknowledge but don't start any
- `defer <#>` — move brief to low priority
```

### Step 2b: Auto-claim (trigger mode)

When `--auto` is set (scheduled triggers):
1. Pick the highest priority pending brief
2. Claim it immediately
3. Route to execution (Step 4)
4. If no pending briefs, exit silently

### Step 3: Claim the Brief

Update the brief file. Same field names regardless of format — only the container differs.

**JSON brief** — top-level keys:
```json
{
  "status": "claimed",
  "claimed_by": "{session-id}",
  "claimed_at": "ISO8601"
}
```

**Markdown brief** — YAML frontmatter keys (preserve all existing keys; do not touch the body):
```yaml
---
status: claimed
claimed_by: {session-id}
claimed_at: ISO8601
# ...existing keys preserved...
---
```

If cross-repo brief (portfolio), write the claim back to the portfolio path.

### Step 4: Route to Execution

Hand off to `/dispatch` with the brief:

```
/dispatch {brief-path}
```

Dispatch will classify and route based on the brief's type, complexity, and governance boundaries.

**Model allocation (F-065):** `/dispatch` allocates for routes it owns; when intake forks a
subagent directly (e.g. the `research` → Explore fork below), score it first —
`node scripts/allocate.cjs score (--story <id> | --task "<one-line summary>") --record` —
and pin the returned model+effort on the spawn. Never spawn unpinned (the allocation-guard
hook enforces; `model:"inherit"` must be deliberate). After you re-verify the delegate's
output, record `node scripts/allocate.cjs outcome --allocation-id <id> --verified true|false`.
Rubric + catalog: `.nomark/config/model-allocation.json` (see `/allocate`).

Typical routes:
- `bugfix` brief → `/bugfix` or direct execution
- `feature` brief with PRD → `/autopilot <prd>`
- `feature` brief without PRD → `/prd` first, then `/autopilot`
- `research` brief → subagent fork with Explore agent
- `infra` brief → direct execution with resource-graph enforcement

### Step 4b: Thin Linear Brief — AC Resolution

When the claimed brief is a **thin Linear brief** (detected by `source.repo == "linear"` AND `acceptance_criteria == []`):

1. **Do not attempt to execute from the brief alone** — no acceptance criteria are in the brief.
2. Read `SOLUTION.md` — locate the Feature entry matching `context.linear_id`. Read its acceptance criteria and fixed specs before touching any file.
3. Read `progress.md` — find current story state. Stories for this feature live here, not in the brief.
4. Proceed with `/dispatch` as normal — dispatch now has full context from SOLUTION.md and progress.md.

All dispatched thin briefs carry a confirming note in `context.notes`:
```
"notes": "Dispatched from Linear. AC in SOLUTION.md, stories in progress.md."
```

### Step 5: Completion Handoff

When execution completes (via autopilot, build, or direct):

1. Update the brief.

   **JSON brief:**
   ```json
   {
     "status": "completed",
     "completed_at": "ISO8601",
     "completion_ref": ".nomark/artifacts/completions/{brief-id}.json"
   }
   ```

   **Markdown brief** — frontmatter:
   ```yaml
   status: completed
   completed_at: ISO8601
   completion_ref: commit:{sha} | .nomark/artifacts/completions/{brief-id}.json
   completion_artefacts:
     - path/to/file/produced.md
     - path/to/other/file.cjs
   ```

2. Trigger `/report` to produce the completion artifact

3. If portfolio brief: write completion back to portfolio

### Blocked Handling

If execution results in BLOCKED:

1. Update the brief.

   **JSON brief:**
   ```json
   {
     "status": "blocked",
     "blocked_reason": "...",
     "blocked_at": "ISO8601"
   }
   ```

   **Markdown brief** — frontmatter:
   ```yaml
   status: blocked
   blocked_reason: "..."
   blocked_at: ISO8601
   ```

2. If `priority: urgent` → send notification via peer hooks (SendMessage to Cowork if available)
3. Move to next pending brief if any remain

## Session Start Integration

At session start, after reading progress.md:

1. Check for pending briefs (local + portfolio)
2. If any exist, surface a one-line summary:
   ```
   Pending work: 2 briefs (1 urgent). Run /intake to review.
   ```
3. If `--auto` mode (trigger): skip summary, claim and execute immediately

## Stale Brief Detection

Briefs older than 7 days with status `pending` are flagged:
```
Stale brief: BRF-2026-03-27-xxx has been pending for 7 days.
Options: claim, defer, or archive?
```

Briefs older than 30 days are auto-archived to `.nomark/briefs/archive/`.

## Rules

- Never claim a brief from another repo's queue (only your own repo's queue)
- Never modify brief content after claiming — only update status fields
- Always route through `/dispatch` — don't bypass classification
- `--auto` mode respects all governance boundaries (CHARTER II.5/II.6/II.7)
- If a brief references infrastructure, verify against `.nomark/resources.json` before execution
- Urgent briefs surface immediately; low-priority briefs can be deferred indefinitely
