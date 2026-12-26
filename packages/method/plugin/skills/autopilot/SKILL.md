---
name: autopilot
description: "Autonomous feature execution from approved PRD. Decomposes into stories, plans, builds with TDD, verifies, and reports — with agent handoffs between phases. Invoke with /autopilot <path-to-prd>. MUST have an approved PRD before starting."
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

<!-- @anti-hack-prompt:begin -->

Please implement <function_name> for me. Please write a high quality, general purpose solution. If the task is unreasonable or infeasible, or if any of the tests are incorrect, please tell me. Do not hard code any test cases. Please tell me if the problem is unreasonable instead of hard coding test cases!

This instruction is enforced by CHARTER Article II (No Fake Data, No False Completion, No Confabulation) and the Verification Protocol. "Should work" is not evidence. If the only path to a passing test is hard-coding, special-casing, or test-environment inspection, STOP and report the contradiction instead.

<!-- @anti-hack-prompt:end -->

# Autopilot — PRD-to-Done Autonomous Execution

Takes an approved PRD and delivers the feature through governed autonomous execution.
Operator approves the plan once. Autopilot handles everything else — or stops and escalates.

## Input

```
/autopilot <prd-path> [--dry-run] [--parallel] [--skip-plan] [--high-agency "<approval>"]
```

- `<prd-path>` — path to approved PRD (JSON or markdown). REQUIRED.
- `--dry-run` — decompose and plan but don't build. Shows what would happen.
- `--parallel` — use Agent Teams for parallel story execution (costs 3-4x tokens).
- `--skip-plan` — PRD already has stories in progress.md. Skip to build phase.
- `--high-agency "<approval>"` — CHARTER Article XII.3 opt-in for elevated initiative. See below.

## CHARTER Article XII — `--high-agency` pathway

Autopilot may perform external-action tool calls (Linear issue creation, Slack notifications, Supabase migrations, etc.) on the owner's behalf. CHARTER Article XII.2 requires every such call to have either an immediately-preceding owner instruction in the session transcript OR an active `--high-agency` grant.

When autopilot runs autonomously (e.g. from a scheduled trigger, or with extended scope), the operator MUST invoke it with `--high-agency` and a signed owner approval string.

Grant arguments (`--reason`, `--approval`, `--expiry`, `--scope`), validation CLI, and audit-trail semantics: `docs/reference/governance-protocols.md` (single source — do not restate here). Autopilot-specific defaults: `--expiry` defaults to end of current session; `--scope` defaults to all-external-action (NOT recommended — enumerate).

A grant cannot be self-extended by autopilot. Operating under an expired or fabricated grant is an S4 breach (CHARTER XI.1).

```
# Example
/autopilot tasks/prd-foo.md \
  --high-agency \
  --reason "scheduled trigger — daily quality regression" \
  --approval "approved: scheduled trigger — daily quality regression — owner @ 2026-05-13T14:00:00Z" \
  --expiry 2026-05-13T16:00:00Z \
  --scope "mcp__claude_ai_Linear__save_issue,mcp__claude_ai_Linear__save_comment"
```

Reference: CHARTER Article XII.

## Preconditions (hard gates — fail fast)

Before anything else, verify ALL of these. If any fail, STOP immediately:

1. PRD file exists and is readable
2. PRD has `status: ready_for_execution` or `approved` (check both JSON and markdown formats)
3. SOLUTION.md has a Feature entry linked to this PRD
4. `tasks/lessons.md` exists and has been read
5. `.nomark/resources.json` exists (if PRD references infrastructure)
6. Git working tree is clean (`git status --porcelain` is empty). If on `main`/`master`, start a new branch first unless the owner said to commit there.
7. **Consistency gate** — `/analyze` returns PASS on the PRD (F-060). Run:

   ```bash
   node scripts/analyze-consistency.cjs --prd <prd.json> --solution SOLUTION.md --json
   ```

   Exit 0 (PASS) is required to proceed. Exit 1 (BLOCK) means a CRITICAL finding — an unresolved `[NEEDS CLARIFICATION]` marker, a story with no acceptance criteria, broken traceability, or a duplicate id. STOP and resolve (markers → `/derisk`; coverage → `/plan_feature`) before running autopilot. Building from an inconsistent plan is the cheapest breach to prevent.
8. **Worktree isolation** — when this autopilot run was spawned as a worktree-isolated worker (delegation brief specifies `isolation: worktree`, or the invocation runs under a `worktree-agent-*` / `worker/*` / `wave-*` branch), the cwd MUST be an isolated worktree, NOT the primary repo. Run:

   ```bash
   node scripts/verify-worktree-isolation.cjs || { echo "BLOCKED: worktree isolation check failed — refusing to act in primary repo"; exit 1; }
   ```

   Exit 0 means isolated and safe to proceed. Exit 1 means the script detected the worker is operating in the primary repo (or on a non-worktree branch) and the run MUST stop. The `--allow-primary` flag exists for legitimate non-isolated invocations (rare — e.g. a single-session direct autopilot run owned by the primary user). Bypassing this check when the brief specified isolation is an S3 breach per CHARTER XI.1.

   Rationale: a worker spawned with `isolation: worktree` whose worktree never engages can commit directly to the primary repo's default branch, silently bypassing the isolation contract. Manifest/authorization checks do not detect this; only the toplevel+branch assertion does.

```
FAIL → "Precondition failed: {which one}. Fix before running /autopilot."
```

## Phase 1: DECOMPOSE (Planner Agent)

**Executor:** Subagent via `context: fork` — isolate planning from build context.

1. Read the PRD completely — every acceptance criterion, constraint, and deliverable
2. Read SOLUTION.md Feature entry — understand the acceptance criteria at feature level
3. Read existing codebase patterns relevant to the feature (grep for related modules)
4. Read `tasks/lessons.md` — correction rules from past mistakes

**Decompose into atomic stories:**

Each story MUST have:
- ID: `US-XXX` (sequential from progress.md)
- Title: one line
- Goal: what's true when this is done
- Done when: specific command or check (testable)
- Files: expected files to create/modify (estimate)
- Dependencies: which stories must complete first (DAG)
- TDD anchor: the test file and assertion that proves this story works
- Scope: `trivial` | `moderate` | `complex` (informs routing)

**Ordering rules:**
- Schema/types → infrastructure → backend → frontend → integration tests
- Dependencies respected — no story starts before its dependencies are DONE
- Each story completable in < 15 exchanges (if not, split further)

**Output:** Write stories to `progress.md` under a new section for this feature.

**Handoff artifact:** `.nomark/artifacts/plans/{feature-name}-plan.md`
Contains: story list, dependency DAG, estimated total stories, risk flags.

### GATE 1: Plan Approval

Present the plan to the operator:

```
## Autopilot Plan: {feature name}

**PRD:** {prd-path}
**Stories:** {count} ({trivial}/{moderate}/{complex})
**Estimated exchanges:** {count * avg per scope}
**Parallel candidates:** {stories with no mutual dependencies}
**Risk flags:** {any concerns from decomposition}

### Story Sequence:
1. US-XXX: {title} [{scope}] {deps}
2. US-XXX: {title} [{scope}] {deps}
...

### Escalation boundaries:
- {list anything that will need operator approval mid-build}

Approve this plan? (y/n/modify)
```

```
APPROVE → proceed to Phase 2
MODIFY  → operator edits, re-present
REJECT  → halt, explain why
--dry-run → halt here, output plan only
```

## Phase 2: BUILD (Sequential or Team)

### Sequential Mode (default)

For each story in dependency order:

**Step 2a: Pre-flight**
1. Re-read the story from progress.md (fresh context — never from memory). Any brief handed to a delegate also carries the PRD's goal and global constraints, and ends at the next plan-level heading — no plan-author notes.
2. Mark status: `IN PROGRESS`
3. Read relevant source files listed in the story
4. Read `tasks/lessons.md` (every story, every time)
5. **Allocate the executor (F-065):** `node scripts/allocate.cjs score --story US-XXX --record` — pin the returned model+effort on the executor spawn (pinned subagent, or in-session execution when the verdict is `fable`). Never spawn unpinned (allocation-guard enforces). A verdict with `action: "derisk-first"` means run `/derisk` to raise specification, then re-score — do not execute vague work at fable tier.

**Step 2b: TDD Red**
1. Write failing test(s) that encode the story's "done when" criteria
2. Run test suite — confirm the new tests FAIL
3. Confirm they fail for the RIGHT reason (missing implementation, not syntax)

```
FAIL (wrong reason) → fix test, retry. After 2 retries → BLOCKED
```

**Step 2c: TDD Green**
1. Write minimum code to make the failing test pass
2. Run test suite — confirm the new tests PASS
3. Confirm no OTHER tests broke

```
REGRESSION → revert, diagnose, fix. After 2 retries → BLOCKED
```

**Step 2d: TDD Refactor**
1. Review implementation for unnecessary complexity
2. ONE change at a time, run tests after each
3. If any test breaks, revert that single change immediately

**Step 2e: Story Verification**
1. Run project verification commands from CLAUDE.md (typecheck, lint, test) — the LEAD runs these itself; a delegate's own report is never accepted as evidence (anti-collusion, F-025)
2. Read FULL output — check exit codes AND warnings
3. Record each command's exit status and the log file it wrote, not just the last line of output. Capture evidence to `.nomark/evidence/US-XXX.md` — the file MUST carry a `## Lead verification` block listing the commands the LEAD re-ran and their results (exit codes / PASS). A delegate's own claims are not Evidence (HR-026/F-070); the block is what the mechanical checker asserts.
4. Record the allocation outcome (F-065): `node scripts/allocate.cjs outcome --allocation-id <id> --verified true|false [--retries N] [--escalated-to <alias>]`

```
PASS → mark DONE in progress.md with evidence, commit, continue
FAIL → one retry at the SAME tier with the failure evidence in the prompt;
       second failure → escalate one tier (the allocation's `fallbacks`, in order),
       record `--escalated-to`; escalated attempt fails → BLOCKED, stop loop
```

**Step 2f: Commit**
1. Stage only files related to this story
2. Commit in the project's own commit style (CLAUDE.md), naming `[US-XXX]` so the graph linker finds it — do not impose a type prefix the project does not use
3. If story has `linear_id`, push completion to Linear

**Then: next story in sequence.**

### Parallel Mode (`--parallel`)

Uses Agent Teams for stories with no mutual dependencies.

**Team composition:**
- **Lead** (this session): orchestrator, manages progress.md, resolves conflicts
- **Builder-1 through Builder-N**: one per independent story batch

**Spawning:**
1. Identify independent story batches from dependency DAG
2. For each batch, spawn a teammate:
   ```
   Teammate: Builder-{n}
   Model: pinned from `allocate.cjs score --story` verdict for the batch's hardest story (F-065 — never spawn unpinned)
   Task: Execute stories US-XXX, US-YYY using TDD (red-green-refactor).
   
   Context:
   - PRD: {prd-path} (include its goal and global constraints)
   - Stories: {story details}
   - Lessons: read tasks/lessons.md before starting
   - Verification: read CLAUDE.md for commands
   
   Protocol:
   - TDD Red → Green → Refactor per story
   - Run verification after each story
   - Send message to lead on completion or BLOCKED
   - Do NOT modify progress.md (lead manages state)
   - Do NOT commit (lead commits after verification)
   ```

3. Lead monitors via shared task list
4. As teammates complete, lead:
   - Reads their changes
   - Runs integration verification across all changes
   - Resolves any conflicts
   - Updates progress.md
   - Commits

**Conflict resolution:**
- If two teammates modify the same file: lead merges manually
- If integration tests fail after merge: lead diagnoses, assigns fix to relevant teammate

### BLOCKED Protocol (both modes)

When a story is BLOCKED:

1. Mark BLOCKED in progress.md with reason
2. Check: is the block in a dependency of other stories?
   - YES → pause dependent stories too
   - NO → skip this story, continue with next independent story
3. After all non-blocked stories complete, present blockers to operator:
   ```
   ## Blocked Stories
   - US-XXX: {reason} — {suggested resolution}
   - US-YYY: {reason} — blocked by US-XXX
   
   Options:
   a) Fix blockers and resume (/autopilot --skip-plan)
   b) Re-plan with new constraints (/autopilot --replan)
   c) Ship what's done, defer blocked stories
   ```

## Phase 3: VERIFY (Verifier)

After all stories are DONE (or all non-blocked stories complete):

**Step 3a: Integration verification**
0. Run the PRD's own closing checks (any verification or acceptance section outside the stories) before anything else — they catch requirements no story brief carried
1. Run full test suite (not just per-story tests)
2. Run typecheck on entire project
3. Run linter on entire project
4. Run security scan if applicable (`/scan`)

**Step 3b: Acceptance criteria check**
1. Re-read PRD acceptance criteria
2. For EACH criterion: identify the evidence (test output, behavior, artifact)
3. If any criterion has no evidence → flag as UNVERIFIED

**Step 3c: Simplification pass**
1. Review all files changed across all stories
2. Look for: duplication across stories, unnecessary abstractions, dead code
3. ONE change at a time, run tests after each
4. If tests break, revert

**Step 3d: Feature-level evidence**
Write `.nomark/evidence/{feature-name}-complete.md`:
```markdown
# Feature Verification: {feature name}

**PRD:** {prd-path}
**Date:** {ISO date}
**Stories:** {done}/{total} ({blocked} blocked)
**Result:** PASS | PARTIAL | FAIL

## Acceptance Criteria
| # | Criterion | Evidence | Status |
|---|-----------|----------|--------|
| 1 | {from PRD} | {test output ref} | PASS/FAIL/UNVERIFIED |

## Test Results
{full test output}

## Security
{scan output or N/A}

## Blocked Stories (if any)
{list with reasons}

## Deferred Findings (if any)
{noticed, not fixed — verbatim from each delegate's final message}
```

### GATE 2: Verification Result

```
ALL PASS     → proceed to Phase 4
PARTIAL PASS → present to operator: ship what's done? defer rest?
FAIL         → present failures, suggest fix or re-plan
```

## Phase 4: REPORT (Completion)

**Step 4a: Final commit**
1. Stage all remaining changes (evidence files, progress.md updates)
2. Commit in the project's own commit style: a summary of what the final changes are, not a fixed prefix

**Step 4b: Progress update**
Update progress.md:
- All stories marked DONE with evidence refs
- Feature summary at top: stories completed, time taken, blockers hit
- Link to evidence file

**Step 4c: Linear sync (if configured)**
For each story with `linear_id`:
- Transition to "Done" with verification evidence
- Link to commit SHA

**Step 4d: Portfolio report (if cross-repo)**
Write completion brief to `.nomark/artifacts/completions/{feature-name}.json`:
```json
{
  "feature": "{name}",
  "prd": "{path}",
  "status": "complete" | "partial",
  "stories_done": 0,
  "stories_blocked": 0,
  "evidence": "{path to evidence file}",
  "commits": ["sha1", "sha2"],
  "completed_at": "ISO date"
}
```

**Step 4e: Operator summary**
```
## Autopilot Complete: {feature name}

**Result:** {COMPLETE | PARTIAL}
**Stories:** {done}/{total} ({blocked} blocked)
**Commits:** {count}
**Evidence:** {path}

{deferred findings, in full — carry them into the PR description when /pr follows}
{if partial: list blocked stories with reasons and suggested next steps}
{if complete: "Ready for /nmship or /pr"}
```

## Escalation Boundaries (CHARTER compliance)

Autopilot STOPS and asks the operator when:

| Trigger | Why | What happens |
|---------|-----|-------------|
| Auth/authorization logic changes | CHARTER II.5 | Present change, await approval |
| Database schema modifications | CHARTER II.5 | Present migration, await approval |
| CI/CD config changes | CHARTER II.5 | Present config, await approval |
| 2 failed attempts on same story | CHARTER II.4 | BLOCKED, escalate |
| File outside story scope needs changing | Scope integrity | Present reason, await approval |
| New dependency/package needed | Reversibility check | Present package, await approval |
| Irreversible operation | CHARTER II.6 | Present action, await approval |
| Story contradicts existing architecture | CHARTER II.7 | Flag, suggest alternative, defer |

## Loop Detection

If during build you notice:
- Same file edited 4+ times → STOP, run `/trust-agent`
- 3+ consecutive test failures with same error → STOP, escalate
- Build/test command 5+ times with same output → STOP, escalate
- Reverting a change just made → STOP, escalate

These are symptoms of drift. Autopilot pauses, presents the situation, and waits.

## Context Management

Autopilot may run long. To prevent context degradation:

- After every 3 stories: re-read progress.md and lessons.md (fresh context)
- After every 5 stories: check context budget — if > 60%, save state and suggest `/clear`
- Before any escalation: save full state to progress.md first
- On resume after `/clear`: re-read progress.md, identify current story, continue

## What Autopilot Does NOT Do

- Deploy (use `/nmship` after autopilot completes)
- Create PRs (use `/pr` after autopilot completes)
- Modify SOLUTION.md or CHARTER.md
- Skip verification because "it should work"
- Mark DONE without evidence
- Continue past BLOCKED without operator input
- Push to remote (operator decides when)

## Integration Points

| Skill/Command | When Autopilot Uses It |
|--------------|----------------------|
| `tdd` | Every story — red/green/refactor discipline |
| `verification-before-completion` | Every story completion gate |
| `systematic-debugging` | When a story fails and needs diagnosis |
| `trust-agent` | When loop detection triggers |
| `resource-graph` | When story touches infrastructure references |
| `governance-board` | When ambiguous decision arises mid-build |
| `simplify` | Phase 3 simplification pass |

## Example Invocations

```bash
# Standard: execute PRD sequentially
/autopilot tasks/prd-auth-middleware.json

# Preview the plan without building
/autopilot tasks/prd-auth-middleware.json --dry-run

# Parallel execution with Agent Teams
/autopilot tasks/prd-auth-middleware.json --parallel

# Resume after fixing blockers (stories already in progress.md)
/autopilot tasks/prd-auth-middleware.json --skip-plan
```


## State Contract (Resumable)

This workflow uses `.nomark/state/{workflow-name}.json` for pause/resume across sessions or `/clear`.

- **Write state** after each step completion
- **Read state** on resume to pick up where you left off
- **Delete state** on workflow completion (success or failure)
- Schema: `.nomark/state/schema.json`

State is opt-in. If the workflow completes in a single session without interruption, state files are still written for audit trail but cleaned up at the end.

Some guidance adapted from obra/superpowers v7.1.0 (MIT).
