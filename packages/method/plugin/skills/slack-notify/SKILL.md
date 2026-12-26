---
name: slack-notify
description: "Sends one verb-driven Slack action card (REVIEW, DECIDE, APPROVE, UNBLOCK, SHIP) per notifiable event. Use when asked to /slack or notify the owner of a completion, breach or trust gate to act on."
user-invocable: true
aliases: ["slack", "notify"]
disable-model-invocation: false
---

# Action Cards — Slack Notification Surface

> Every message declares what the owner must DO. No passive reports.
> Mobile-first: one screen, active verb, three triage options.

## Core Principle

If a notification doesn't map to a verb, it doesn't get sent. The system digests its own reporting and only surfaces actions.

## Channel Routing

Read `.nomark/n8n/config/channel-routing.json` for channel IDs. If a channel ID is null, use the `interim_channel` (currently #nomark-cos).

## Verb Taxonomy

Read `.nomark/n8n/config/action-cards.json` for the full taxonomy. Quick reference:

| Verb | Colour | When to use |
|------|--------|-------------|
| REVIEW | :red_circle: | PR ready, audit findings, draft to proof |
| DECIDE | :red_circle: | Pick between options, scope change, conflict |
| APPROVE | :red_circle: | Trust gate, deploy, expense |
| UNBLOCK | :red_circle: | Provide creds, grant access, answer question |
| REPLY | :large_yellow_circle: | Client email, Slack thread, PR comment |
| CALL | :large_yellow_circle: | Schedule/make voice or video call |
| WRITE | :large_yellow_circle: | Draft doc, proposal, SOW, brief |
| BUILD | :large_yellow_circle: | Implement, configure, design |
| SCHEDULE | :large_yellow_circle: | Book time, plan session |
| SHIP | :large_green_circle: | Done — awareness only, no action |

## Action Card Format

Every notification uses this structure:

```
{emoji} *{VERB}*  {object — what the verb acts on}
→ {specific action to take, or "No action needed"}
:stopwatch: ~{time}  ·  {project}  ·  {linear_ref}
```

Red/yellow cards include triage buttons. Green SHIP cards have no buttons.

### Sending an Action Card

Use Slack MCP `slack_send_message` with Block Kit payload:

```json
{
  "channel": "{channel_id from routing config}",
  "blocks": [
    {
      "type": "section",
      "text": {
        "type": "mrkdwn",
        "text": "{emoji} *{VERB}*  {object}\n→ {action_line}\n:stopwatch: ~{time}  ·  {project}  ·  `{linear_ref}`"
      }
    },
    {
      "type": "actions",
      "elements": [
        { "type": "button", "text": { "type": "plain_text", "text": ":white_check_mark: Done" }, "action_id": "action_card_done", "value": "{card_id}" },
        { "type": "button", "text": { "type": "plain_text", "text": ":wave: Delegate" }, "action_id": "action_card_delegate", "value": "{card_id}" },
        { "type": "button", "text": { "type": "plain_text", "text": ":calendar: Schedule" }, "action_id": "action_card_schedule", "value": "{card_id}" }
      ]
    }
  ]
}
```

For SHIP cards, omit the `actions` block entirely.

### Card ID Convention

`{project}-{linear_ref}-{timestamp}` — e.g. `example-app-NOM-202-20260407T1400`

## Notification Type → Verb Mapping

### Lifecycle Stage Completion → SHIP

```
:large_green_circle: *SHIP*  {stage} complete — `{lifecycle}/{instance}`
→ No action needed
·  {project}  ·  Next: {next_stage or "DONE"}
```

### Trust Gate / Approval Request → APPROVE

```
:red_circle: *APPROVE*  {stage} gate — `{lifecycle}/{instance}`
→ `/approve {id}` or `/reject {id} {reason}`
:stopwatch: ~1 min  ·  {project}  ·  {linear_ref}
```

### Story BLOCKED → UNBLOCK

```
:red_circle: *UNBLOCK*  {story_id} — {reason}
→ {specific action: provide X, grant access to Y, answer Z}
:stopwatch: ~{estimate}  ·  {project}  ·  {linear_ref}
```

### Autopilot Complete → SHIP or REVIEW

If all stories passed:
```
:large_green_circle: *SHIP*  {feature_name} complete — {done}/{total} stories
→ No action needed. PR ready at {pr_link}
·  {project}  ·  {linear_ref}
```

If partial (some blocked):
```
:red_circle: *REVIEW*  {feature_name} partial — {done}/{total}, {blocked} blocked
→ Review blockers and decide: fix, re-plan, or ship partial
:stopwatch: ~5 min  ·  {project}  ·  {linear_ref}
```

### Trust Breach Detected → REVIEW

Only for S2+ severity:
```
:red_circle: *REVIEW*  trust breach {severity} in {session_id}
→ Check audit report: {evidence_path}
:stopwatch: ~3 min  ·  {project}
```

S0-S1 breaches go to digest only, not real-time cards.

### Relay Continuation → SHIP

```
:large_green_circle: *SHIP*  relay spawned — {feature} depth {n}
→ No action needed. Successor running.
·  {project}
```

### Dispatch Brief Blocked → DECIDE

```
:red_circle: *DECIDE*  {linear_ref} dispatch blocked
→ Add feature entry to SOLUTION.md with acceptance criteria
:stopwatch: ~10 min  ·  {project}  ·  {linear_ref}
```

### Client Deliverable Ready → REVIEW

```
:red_circle: *REVIEW*  {deliverable_name} ready for client
→ Proof and send, or request changes
:stopwatch: ~{estimate}  ·  {project}  ·  {linear_ref}
```

### Meeting Follow-up Needed → REPLY

```
:large_yellow_circle: *REPLY*  follow up from {meeting_name}
→ Send {what} to {who}
:stopwatch: ~{estimate}  ·  {project}
```

## What Does NOT Get Sent

These stay in files and digests — never real-time cards:

- Session start/end observations
- Drift score reports
- Instinct captures/promotions
- Cost tracking updates
- Graph updates
- S0-S1 trust events
- Routine progress.md updates

## Subcommands

| Command | Action |
|---------|--------|
| `/slack {verb} "{object}" --project {p} --linear {ref} --time {est}` | Send action card with specified verb |
| `/slack status` | Post summary of active red/yellow cards |
| `/slack digest` | Trigger immediate daily digest (outside cron) |

### Quick Examples

```
/slack REVIEW "pr #47 — bulk correction validation" --project example-app --linear NOM-202 --time "5 min"
/slack UNBLOCK "US-218 — needs Slack app OAuth config" --project nomark --time "15 min"
/slack SHIP "F-051 action cards deployed"  --project nomark
```

## Integration

- **n8n workflows** handle automated notifications (lifecycle completion, relay events, scheduled digests)
- **This skill** handles notifications from Claude Code sessions (report completion, blocked stories, trust events)
- Both use the same verb taxonomy from `.nomark/n8n/config/action-cards.json`
- Both use the same Block Kit card format
- Channel routing shared via `.nomark/n8n/config/channel-routing.json`

## Mobile Formatting Rules (preserved)

- Whole card visible without scrolling on iPhone
- No tables — card format only
- One emoji per card (the colour dot)
- Monospace for IDs and commands: `` `NOM-202` ``
- Bold for verb only: `*REVIEW*`
- Arrow line for the action: `→ do this thing`
