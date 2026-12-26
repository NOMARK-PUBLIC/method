---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: verify
description: "Verify — 5-Layer Verification"
user-invocable: true
disable-model-invocation: true
---

# Verify — 5-Layer Verification

Run the full verification stack. **Read CLAUDE.md for project-specific commands — never hardcode.**

## Layers

| Layer | What | How |
|-------|------|-----|
| 1. Static analysis | Typecheck + format + lint | Project commands from CLAUDE.md |
| 2. Automated tests | Unit + integration | Project commands from CLAUDE.md |
| 3. Security scan | SIGIL + OWASP review | `/scan` |
| 4. Browser / manual | Visual confirmation (UI) or plan review (infra) | Manual check |
| 5. Simplification | Remove accidental complexity | `/simplify` |

## The Iron Law

Before claiming any layer passes:
1. Run the command fresh
2. Read the FULL output
3. Check exit codes AND warnings
4. Does output actually confirm the claim?

"Should pass" is not evidence. Pasted output is evidence.

## Process

1. Read CLAUDE.md to find verification commands
2. Run Layer 1. Show output.
3. Run Layer 2. Show output.
4. Run Layer 3 if applicable.
5. Note Layer 4 if applicable (flag for human if browser needed).
6. Run Layer 5: review changed files for unnecessary complexity.
7. Report: PASS (all layers) or FAIL (which layer, what failed).

## Evidence Capture

After verification completes (pass or fail), capture the evidence:

1. Identify the current story from progress.md (the IN PROGRESS story)
2. Write verification output to `.nomark/evidence/{story-id}.md`:

```markdown
# Verification Evidence: US-XXX

**Date:** YYYY-MM-DD
**Story:** US-XXX — [title]
**Result:** PASS | FAIL
**Layers:**

## Layer 1: Static Analysis
[command and output]

## Layer 2: Automated Tests
[command and output]

## Layer 3: Security Scan
[command and output or "N/A"]

## Layer 4: Browser/Manual
[notes or "N/A — no UI"]

## Layer 5: Simplification
[notes]
```

3. If the story has a `linear_id` in progress.md and result is PASS:
   - Call `save_issue` with the Linear issue ID
   - Update the issue description to append verification summary:
     `"\n\n---\n**Verification:** PASS (YYYY-MM-DD)\n[layer summary]"`
   - Transition the issue status to "In Review"

4. If result is FAIL:
   - Still write evidence file (captures what failed)
   - Do NOT update Linear status

Evidence files are git-committed with the next `/commit`.

## Rules

- Evidence files are append-only per story — if re-verified, add a new dated section
- Evidence is raw output, not summaries — the whole point is auditability
- Linear push only happens on PASS, never on FAIL
