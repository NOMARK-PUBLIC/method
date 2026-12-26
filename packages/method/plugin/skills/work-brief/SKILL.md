---
name: work-brief
description: "Create a structured work brief for handoff between sessions or repos. Use when work needs to cross a session or repo boundary. Writes to local .nomark/briefs/ or portfolio work-queue/."
user-invocable: true
disable-model-invocation: true
---

# Work Brief — Structured Work Declaration

Creates a governed handoff document that any session can pick up without the operator re-typing intent.
The brief is the universal unit of cross-boundary coordination.

## Input

```
/work-brief --target <repo> --intent "<what needs doing>" [--priority urgent|normal|low] [--linear NOM-XX] [--type bugfix|feature|research|infra]
```

- `--target` — destination repo name (e.g., `sigil`, `example-app`, `self` for same repo)
- `--intent` — one sentence describing the work
- `--priority` — urgency level. Default: `normal`
- `--linear` — link to Linear issue if one exists
- `--type` — work type for routing classification. Default: inferred from intent

## Process

### Step 1: Gather Context

1. Read the intent — what needs to happen and why
2. If `--linear` provided, read the Linear issue for additional context
3. Check `.nomark/resources.json` — does the brief reference any infrastructure?
4. Check `SOLUTION.md` — does this relate to an existing Feature?

### Step 2: Define Acceptance Criteria

For each brief, define concrete acceptance criteria. Each criterion MUST be:
- **Testable** — a command or check that returns pass/fail
- **Specific** — not "works correctly" but "returns 200 on /api/auth with valid token"
- **Independent** — each criterion verifiable on its own

Present the criteria to the operator for approval before writing.

### Step 3: Set Governance Boundaries

Based on work type and target:

| Type | Max Scope | Requires Approval For |
|------|-----------|----------------------|
| `bugfix` | Fix only, no feature additions | Deploy, schema changes |
| `feature` | As defined in PRD | Architecture, new dependencies, deploy |
| `research` | Read-only, produce report | No code changes allowed |
| `infra` | Infrastructure only | All changes (CHARTER II.5) |

### Step 4: Write the Brief

Write to the appropriate location:

- **Same repo:** `.nomark/briefs/{date}-{slug}.json`
- **Cross-repo via portfolio:** `$NOMARK_PORTFOLIO_PATH/work-queue/{target}/{date}-{slug}.json`

Brief format:

```json
{
  "id": "BRF-{YYYY-MM-DD}-{slug}",
  "version": "1.0",
  "created_at": "ISO8601",
  "created_by": "session-id or reece",
  "source": {
    "repo": "{this repo name}",
    "session": "{session context}",
    "trigger": "{what prompted this brief}"
  },
  "target": {
    "repo": "{target repo}",
    "capability": "{backend|frontend|infra|research|fullstack}"
  },
  "intent": "{one sentence}",
  "type": "bugfix|feature|research|infra",
  "priority": "urgent|normal|low",
  "acceptance_criteria": [
    {
      "criterion": "{specific, testable statement}",
      "verification": "{command or check}"
    }
  ],
  "context": {
    "linear_id": "NOM-XX or null",
    "feature_ref": "F-XXX or null",
    "related_commits": [],
    "related_briefs": [],
    "notes": "{additional context for the executor}"
  },
  "governance": {
    "max_scope": "bugfix|feature|research|infra",
    "requires_approval": ["list of actions needing operator gate"],
    "charter_constraints": ["relevant CHARTER articles"]
  },
  "status": "pending",
  "claimed_by": null,
  "claimed_at": null,
  "completed_at": null,
  "completion_ref": null
}
```

### Step 5: Confirm

```
## Brief Created

**ID:** BRF-{date}-{slug}
**Target:** {repo} ({capability})
**Priority:** {priority}
**Location:** {file path}
**Acceptance criteria:** {count}

{if cross-repo: "Will be picked up by target repo on next /intake or scheduled trigger."}
{if same-repo: "Run /intake to start work, or it will auto-surface at next session start."}
```

## Portfolio Queue Structure

```
$NOMARK_PORTFOLIO_PATH/
  work-queue/
    sigil/
      2026-04-03-auth-fix.json       ← pending
      2026-04-02-api-update.json     ← claimed
    example-app/
      2026-04-03-content-refresh.json
    nomark/
      2026-04-03-docs-update.json
  completions/
    sigil/
      2026-04-02-api-update.json     ← done
```

## Rules

- Every brief MUST have at least one testable acceptance criterion
- Never write a brief without operator seeing the acceptance criteria
- Cross-repo briefs require `NOMARK_PORTFOLIO_PATH` to be set
- Brief IDs are date-prefixed for natural ordering
- A brief with `priority: urgent` should be flagged in the operator summary
- Never modify a brief after it's been claimed (create a new one instead)
- Briefs reference Linear issues but don't create them — use `/linear` for that
