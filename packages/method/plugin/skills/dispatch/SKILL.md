---
name: dispatch
description: "Routes work to direct execution, a subagent fork, an Agent Team or a cross-repo brief, with model and effort from allocate. Use when a task needs classifying before execution or on route this work."
user-invocable: true
disable-model-invocation: false
---

# Dispatch — Intelligent Work Routing

Classifies incoming work and routes it to the correct execution path.
The operator doesn't choose the mechanism — dispatch does, based on the work.

## When This Activates

- User describes a task without specifying how to execute it
- `/intake` picks up a brief and needs routing
- A scheduled trigger delivers work from the portfolio queue
- Another skill needs to hand off work it can't handle

## Input

```
/dispatch <description or brief-path> [--high-agency "<approval>"]
```

- Plain text description: dispatch classifies and routes
- Path to `.json` brief file: dispatch reads and routes
- No argument: reads progress.md for next pending work item
- `--high-agency` — CHARTER Article XII.3 opt-in (see below)

## CHARTER Article XII — `--high-agency` pathway

When dispatch routes work that performs external-action tool calls (Linear, Slack, Supabase migrations, Stripe live, Vercel deploy, etc.) WITHOUT an immediately-preceding owner instruction referencing the effect, CHARTER Article XII.2 requires the call to be covered by an active `--high-agency` grant.

Required arguments when `--high-agency` is present: `--reason`, `--approval` (owner-signed per `.nomark/config/owner-signature.json`), `--expiry` (max 24h), `--scope` (tool name globs).

Validation/write/lookup: `scripts/high-agency-grant.cjs`. Audit trail: `.nomark/audit/high-agency-grants.jsonl`. Self-granted entries fail validation. Operating under an expired or fabricated grant is an S4 breach (CHARTER XI.1).

Reference: CHARTER Article XII; `scripts/high-agency-grant.cjs`.

## The Routing Decision

### Step 1: Classify + Allocate (F-065)

Score the work through the allocation rubric (supersedes the retired `routing.json` keyword match, archived at `.nomark/archive/`):

```
node scripts/allocate.cjs score --task "<description>" --record
# or, when the work is an existing story: --story US-XXX --record
```

Log the verdict:

```
Dispatch: allocated {model}/{effort} — axes {S}/{D}/{K}, category {category}, allocation {allocation_id}
```

A verdict with `action: "derisk-first"` routes to `/derisk` before any execution. After the routed work completes and the lead re-verifies it, record `node scripts/allocate.cjs outcome --allocation-id <id> --verified true|false`.

### Step 2: Assess Complexity

| Signal | Trivial | Moderate | Complex | Cross-repo |
|--------|---------|----------|---------|------------|
| Files affected | 1-2 | 3-5 | 6+ | Different repo |
| Stories needed | 0-1 | 2-4 | 5+ | N/A |
| Dependencies | None | Sequential | DAG | Cross-system |
| Scope | Single function | Single module | Multi-module | Multi-repo |
| Risk | Low | Medium | High | Coordination |

### Step 3: Route

| Complexity | Route | Mechanism |
|-----------|-------|-----------|
| **Trivial** | Direct execution | Handle in current session. No decomposition needed. |
| **Moderate** | Subagent fork | `context: fork` with appropriate skill. Single story, isolated. |
| **Complex** | `/autopilot` | Full PRD-to-done pipeline. Decompose into stories first. |
| **Complex + parallel** | `/autopilot --parallel` | Agent Teams for independent story batches. |
| **Cross-repo** | `/work-brief` | Write a brief to portfolio queue for target repo. |
| **Ambiguous** | Escalate | Present options to operator. Don't guess. |

### Step 4: Execute the Route

**Direct execution:**
```
Start implementing. Use TDD if code changes. Use verification-before-completion.
```

**Subagent fork:**
```
Spawn subagent with:
- Task description from classification
- Model + effort pinned from the Step 1 allocation verdict (never unpinned — allocation-guard enforces)
- Relevant skill for the task (use the current stage’s skills when a lifecycle is active)
- Tools permitted for this task by the host and any required grant
Report result back to main session; lead re-verifies, then records the allocation outcome.
```

**Autopilot:**
```
1. Check if a PRD exists for this work
   - YES → /autopilot <prd-path>
   - NO → generate one: /prd <feature-name>, then /autopilot
2. Present plan for approval (autopilot Gate 1)
```

**Cross-repo brief:**
```
1. Identify target repo from work description
2. /work-brief --target <repo> --intent "<description>"
3. Report: "Brief written to portfolio. Target repo will pick up on next intake."
```

**Escalation:**
```
Present to operator:
  "This work could be handled as:
   a) {option 1} — {tradeoff}
   b) {option 2} — {tradeoff}
   c) {option 3} — {tradeoff}
   Which approach?"
```

## Integration with Pipeline

If the work is part of an active lifecycle (check `node scripts/lifecycle-engine.cjs status` and the manifests in `.nomark/lifecycles/manifests/`):
1. Identify the current pipeline stage
2. Check if the previous stage's artifact exists
3. Route to the skill for the current stage
4. Inject pipeline context into the execution

## Dispatch Log

Every routing decision is logged to `.nomark/artifacts/dispatch-log.jsonl`:

```json
{"ts": "ISO8601", "input": "description or brief-id", "category": "...", "complexity": "...", "route": "...", "reason": "...", "risk_level": "low|medium|high", "verification_path": "<command or gate that will verify the routed work>"}
```

`risk_level` and `verification_path` are both required for new entries — they complete the Valid Decision Contract (HR-015) by recording the routing decision's risk and how the routed work will be verified, not just its purpose.

This feeds back into instinct learning — patterns in routing decisions become instincts.

## Rules

- Never route cross-repo work as in-session — different repo means portfolio brief
- Never route complex work as trivial — if >2 files, it's at least moderate
- Never auto-select autopilot --parallel without operator approval (costs 3-4x tokens)
- If classification confidence is low, present options instead of guessing
- Always log the routing decision before executing
