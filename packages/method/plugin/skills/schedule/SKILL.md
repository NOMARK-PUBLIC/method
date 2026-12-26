---
name: schedule
description: "Creates, updates, lists or runs scheduled remote agents (cron triggers). Use when the owner wants a recurring remote agent, an automated task, a Claude Code cron job, or to manage scheduled agents."
user-invocable: true
disable-model-invocation: false
allowed-tools:
  - CronCreate
  - CronList
  - CronDelete
  - RemoteTrigger
  - Read
  - Write
  - Edit
  - Glob
  - Bash
  - Agent
enforced_by:
  - peer-governance-proxy
---

# Schedule — Autonomous Governance Scheduler

Create, manage, and audit scheduled governance loops using CronCreate (session-scoped)
and RemoteTrigger (persistent, survives sessions).

## When This Activates

- Operator runs `/schedule` explicitly
- After `/nmship` completes (auto-suggest post-deploy health preset)
- When setting up a new project (suggest governance presets)

## Input

```
/schedule <subcommand> [options]

Subcommands:
  create <name> --cron "<expr>" --command "<skill>" [--persistent] [--description "<desc>"] [--high-agency "<approval>"]
  list
  delete <name-or-id>
  run <name-or-id>
  preset list
  preset enable <preset-name>
  preset disable <preset-name>
  log [--last <n>]
```

## CHARTER Article XII — `--high-agency` on scheduled triggers

Scheduled triggers fire without an immediately-preceding owner instruction (that is the point — they are autonomous). For triggers whose executed command may perform external-action tool calls (Linear, Slack, Supabase migrations, Stripe live, Vercel deploy, etc.), CHARTER Article XII.2 requires `--high-agency` to be specified at **create time**. The grant is written to `.nomark/audit/high-agency-grants.jsonl` once and re-validated by the peer-governance-proxy hook every time the trigger fires.

Required arguments with `--high-agency`:

- `--reason "<one-sentence>"` — why the trigger needs elevated initiative
- `--approval "approved: <reason> — owner @ <ISO-8601>"` — owner-signed approval (format at `.nomark/config/owner-signature.json`)
- `--expiry <ISO-8601>` — grant expiry. For long-running scheduled triggers, expiry can extend beyond 24h ONLY when the grant is renewed at each fire (`scripts/high-agency-grant.cjs` write-on-fire pattern). Otherwise capped at 24h.
- `--scope <tool1,tool2,...>` — enumerated tool list; broad scopes (e.g. `"*"`) are an S2 breach candidate if abused.

The grant is bounded to the trigger's stated scope. The owner can revoke any grant by removing the entry from `high-agency-grants.jsonl`. A scheduled trigger that fires WITHOUT `--high-agency` and attempts an external-action tool call is blocked by the peer-governance-proxy hook (CHARTER XI.1 S2 breach class).

```
# Example — daily quality regression with bounded Linear scope
/schedule create "daily-uat-regression" \
  --cron "0 2 * * *" \
  --command "/uat run --regression" \
  --high-agency \
  --reason "nightly regression — files Linear bug reports on failure" \
  --approval "approved: nightly regression — owner @ 2026-05-13T09:00:00Z" \
  --scope "mcp__claude_ai_Linear__save_issue,mcp__claude_ai_Linear__save_comment"
```

Reference: CHARTER Article XII; `scripts/high-agency-grant.cjs`.

## Architecture

Two scheduling mechanisms, chosen by persistence need:

| Mechanism | Scope | Lifetime | Use Case |
|-----------|-------|----------|----------|
| **CronCreate** | Session | 7 days max, dies with session | Quick dev loops: `/uat watch`, status checks |
| **RemoteTrigger** | Persistent | Survives sessions indefinitely | Governance loops: nightly regression, weekly sync |

Default: `--persistent` (RemoteTrigger). Use CronCreate only for session-scoped quick schedules.

```
/schedule create "nightly regression" --cron "0 2 * * *" --command "/uat run --regression"
                    |
                    v
            RemoteTrigger create (persistent on claude.ai)
              + Brief written to .nomark/briefs/
              + Schedule registered in .nomark/schedules/registry.json
                    |
                    v (fires at 2am)
            RemoteTrigger run -> new Claude Code session
                    |
                    v
            /intake --auto -> claims scheduled brief
                    |
                    v
            /dispatch -> routes to executor
                    |
                    v
            Execution + /report -> results to portfolio
```

## Process

### create

1. **Validate inputs**
   - `name`: kebab-case, unique in registry
   - `cron`: valid 5-field cron expression
   - `command`: must be a valid NOMARK skill (starts with `/`)
   - Description: optional, for human reference

2. **CHARTER compliance check**
   - If command touches auth, schema, CI/CD (Article II.5): BLOCK, require explicit owner approval
   - If command is destructive (rm, drop, force-push): BLOCK
   - Log compliance decision

3. **Choose mechanism**

   **If `--persistent` (default):**

   a. Create RemoteTrigger:
   ```
   RemoteTrigger create with body:
   {
     "name": "<name>",
     "description": "<desc> [NOMARK-scheduled]",
     "schedule": "<cron>",
     "max_turns": 50,
     "prompt": "You are executing a scheduled NOMARK governance task.\n\nRead CLAUDE.md, then run: <command>\n\nAfter completion, run /report --brief BRF-<schedule-id>"
   }
   ```

   b. Write brief template to `.nomark/briefs/scheduled-<name>.json`:
   ```json
   {
     "id": "BRF-SCHED-<name>",
     "version": "1.0",
     "created_at": "<ISO8601>",
     "created_by": "schedule/<name>",
     "source": {
       "repo": "<current-repo>",
       "session": "scheduled",
       "trigger": "cron:<cron-expr>"
     },
     "target": {
       "repo": "<current-repo>",
       "capability": "fullstack"
     },
     "intent": "<command>",
     "type": "infra",
     "priority": "normal",
     "acceptance_criteria": [
       {
         "criterion": "Scheduled command executes successfully",
         "verification": "Exit code 0 and no BLOCKED entries"
       }
     ],
     "context": {
       "linear_id": null,
       "feature_ref": "F-022",
       "related_commits": [],
       "related_briefs": [],
       "notes": "Auto-generated by /schedule create"
     },
     "governance": {
       "max_scope": "read + execute",
       "requires_approval": [],
       "charter_constraints": ["II.2 — outcome must be real evidence"]
     },
     "status": "template",
     "claimed_by": null,
     "claimed_at": null,
     "completed_at": null,
     "completion_ref": null
   }
   ```

   c. Register in `.nomark/schedules/registry.json`:
   ```json
   {
     "schedules": [
       {
         "name": "<name>",
         "trigger_id": "<from RemoteTrigger response>",
         "mechanism": "remote-trigger",
         "cron": "<cron>",
         "command": "<command>",
         "description": "<desc>",
         "created_at": "<ISO8601>",
         "enabled": true,
         "brief_template": ".nomark/briefs/scheduled-<name>.json",
         "last_run": null,
         "run_count": 0
       }
     ]
   }
   ```

   **If `--session` (explicit opt-in for session-scoped):**

   a. Create CronCreate:
   ```
   CronCreate with:
     cron: "<cron>"
     prompt: "Run: <command>"
     recurring: true
     durable: false
   ```

   b. Register in `.nomark/schedules/registry.json` with `"mechanism": "cron-session"`

   c. Warn: "This schedule dies when this session ends. Use --persistent for durable governance."

4. **Confirm to operator**
   ```
   Schedule created: "<name>"
   Mechanism: RemoteTrigger (persistent)
   Cron: <cron> (next fire: <human-readable next occurrence>)
   Command: <command>
   Trigger ID: <id>

   Run `/schedule list` to see all schedules.
   Run `/schedule run <name>` to test immediately.
   ```

### list

1. Read `.nomark/schedules/registry.json`
2. For persistent schedules, call `RemoteTrigger list` to verify they still exist on claude.ai
3. For session schedules, call `CronList` to check active jobs
4. Display:

```
## Active Schedules

| Name | Cron | Command | Mechanism | Last Run | Runs | Status |
|------|------|---------|-----------|----------|------|--------|
| nightly-regression | 0 2 * * * | /uat run --regression | remote-trigger | 2026-04-03 02:03 | 12 | active |
| resource-verify | 0 9 * * 1 | /resources verify | remote-trigger | 2026-03-31 09:07 | 4 | active |
| dev-watch | */5 * * * * | /uat run --smoke | cron-session | 2026-04-03 14:35 | 3 | session-only |
```

5. Flag orphaned schedules (in registry but missing from platform)

### delete

1. Look up schedule by name or trigger ID in registry
2. If remote-trigger: call `RemoteTrigger` with action `update` to disable, or confirm full deletion
3. If cron-session: call `CronDelete` with the job ID
4. Remove brief template from `.nomark/briefs/`
5. Mark as deleted in registry (don't remove — audit trail)
6. Log deletion to `.nomark/schedules/log.jsonl`

### run

Manual trigger for testing:

1. Look up schedule by name
2. If remote-trigger: call `RemoteTrigger run` with the trigger ID
3. If cron-session: execute the command directly
4. Log the manual run to `.nomark/schedules/log.jsonl`
5. Report outcome

### preset list

Display built-in governance presets:

```
## Available Presets

| Preset | Cron | Command | Description |
|--------|------|---------|-------------|
| nightly-regression | 57 1 * * * | /uat run --regression | Full regression suite nightly |
| weekly-resource-verify | 7 9 * * 1 | /resources verify | Re-verify stale infrastructure refs |
| weekly-portfolio-sync | 13 10 * * 1 | /sync data | Push graph data to portfolio |
| post-deploy-health | (triggered) | /eval run deploy-health | Health check after /nmship |
```

Note: cron minutes offset from :00/:30 per CronCreate best practice.

### preset enable

1. Look up preset definition
2. If preset is `post-deploy-health`: create RemoteTrigger without cron (manual trigger only, invoked by `/nmship` hook)
3. Otherwise: call the `create` flow with preset values
4. Confirm activation

### preset disable

1. Look up enabled preset
2. Call the `delete` flow
3. Confirm deactivation

### log

Display recent schedule execution history:

```
/schedule log [--last 10]
```

Read `.nomark/schedules/log.jsonl` and display:

```
## Schedule Log (last 10)

| Timestamp | Schedule | Command | Outcome | Duration | Brief |
|-----------|----------|---------|---------|----------|-------|
| 2026-04-03 02:03 | nightly-regression | /uat run --regression | success | 4m 12s | BRF-SCHED-nightly-regression |
| 2026-04-02 02:01 | nightly-regression | /uat run --regression | success | 3m 58s | BRF-SCHED-nightly-regression |
| 2026-03-31 09:07 | resource-verify | /resources verify | blocked | 1m 03s | BRF-SCHED-resource-verify |
```

## Audit Trail

Every schedule execution appends to `.nomark/schedules/log.jsonl`:

```json
{
  "ts": "<ISO8601>",
  "schedule_id": "<name>",
  "trigger_id": "<remote-trigger-id or cron-job-id>",
  "command": "<command>",
  "mechanism": "remote-trigger|cron-session|manual",
  "outcome": "success|failure|blocked",
  "duration_ms": 0,
  "brief_id": "BRF-SCHED-<name>",
  "error": null
}
```

CHARTER II.2 applies: outcome must reflect real execution result, not assumed success.

## Integration Points

### With /intake

Scheduled triggers produce briefs with `status: "template"`. When the trigger fires:
1. RemoteTrigger creates a new session
2. Session reads CLAUDE.md, finds the scheduled brief
3. `/intake --auto` claims it and routes through `/dispatch`

### With /nmship

After `/nmship` completes successfully:
1. If `post-deploy-health` preset is enabled, `/nmship` calls `/schedule run post-deploy-health`
2. Health check runs in the same session (not a separate trigger)
3. Result logged to schedule audit trail

### With Portfolio Sync

The `graph-portfolio-sync` hook automatically syncs `.nomark/schedules/` to the portfolio repo,
making schedule state visible to Cowork for cross-project governance dashboards.

## Rules

- Never schedule commands that modify CHARTER.md, NOMARK.md, or SOLUTION.md
- Never schedule destructive commands (rm, drop, force-push, terraform destroy)
- All scheduled executions follow CHARTER Article II — no fake data, no false completion
- Scheduled sessions have the same governance boundaries as interactive sessions
- Persistent schedules (RemoteTrigger) are preferred for governance loops
- Session schedules (CronCreate) are for temporary dev-time convenience only
- Log is append-only — never delete or modify historical entries
- Offset cron minutes from :00 and :30 to reduce fleet-wide API load spikes
