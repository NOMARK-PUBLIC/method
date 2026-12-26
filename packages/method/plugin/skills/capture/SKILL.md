---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: capture
description: "Capture — Type-Aware Instinct Creation"
user-invocable: true
disable-model-invocation: true
---

# Capture — Type-Aware Instinct Creation

Extract learnable patterns from the current session and store them as typed instincts with lineage tracking.

Replaces `/learn` as the primary instinct creation command. `learn` is now an alias for `capture`.

## When to Run

- Before `/clear` (Auto-Clear Protocol)
- After resolving a significant issue
- End of a productive session

## Process

1. **Scan** the current session for learnable patterns:
   - Debugging sequences that resolved an issue (problem → investigation → fix → verification)
   - Architectural decisions with stated rationale
   - Verification approaches that caught real failures
   - Anti-patterns encountered (what NOT to do)

2. **Relevance Gate** — for each candidate pattern:
   - Estimate the projected applied rate: how often will this pattern be relevant in future sessions?
   - If projected rate is **≤ 0.05** (less than 1 in 20 sessions), skip it. State why it was skipped.
   - Only patterns likely to recur pass this gate.

3. **Deduplication** — for each pattern that passes the relevance gate:
   - Read `tasks/instincts/index.json`
   - Check for existing instinct with same domain + overlapping tags
   - **If match exists:** increment `observations`, bump confidence by +0.2, append new evidence entry, update `updated` timestamp. Add `type: CAPTURE` to frontmatter if missing.
   - **If no match:** create new instinct in `tasks/instincts/pending/`

4. **Operator Confirmation (Level 2 Governance):**
   - Before writing ANY instinct file, present the candidate to the operator:
     - Pattern title
     - Trigger description
     - Projected relevance (estimated applied rate)
     - Whether this reinforces an existing instinct or creates a new one
   - Ask: "Capture this instinct? (y/n)"
   - Only proceed if confirmed. Skip silently if rejected.

5. **Write instinct file** using this format:

```markdown
---
id: inst-YYYYMMDD-NNN
type: CAPTURE
created: YYYY-MM-DDTHH:MM:SS+TZ
updated: YYYY-MM-DDTHH:MM:SS+TZ
confidence: 0.3
observations: 1
domain: [debugging|architecture|testing|performance|security|patterns]
tags: [specific, tech, tags]
source_session: YYYY-MM-DD
ttl_days: 30
status: pending
---

# Pattern: [concise pattern title]

## Trigger
[When does this pattern apply? What symptoms indicate it?]

## Action
[What to do. Specific, actionable steps.]

## Evidence
- YYYY-MM-DD: [What happened. Real session event with context.]
```

6. **Update `tasks/instincts/index.json`:**
   - Add/update entry in `instincts` object keyed by instinct ID
   - Each entry: `{ "type": "CAPTURE", "domain": "...", "tags": [...], "confidence": N, "observations": N, "status": "pending|proven|promoted", "file": "pending/inst-YYYYMMDD-NNN.md" }`
   - Update stats counts

7. **Append lineage entry** to `.nomark/instinct-lineage.md` under `## Entries`:
   - Compute version hash: first 7 characters of SHA-256 of the instinct file content
   - Format: `- id: <id> | v: <short-hash> | op: CAPTURE | parent: null | trigger: session-capture | summary: "<pattern title>" | ts: <ISO8601>`
   - For reinforcements of existing instincts, still append a CAPTURE entry with updated version hash

8. **If confidence crosses 0.7** after reinforcement:
   - Move file from `pending/` to `proven/`
   - Update index entry status and file path
   - Append to `tasks/lessons.md` under `## Proven Instincts` section

9. **Output** summary of instincts captured/reinforced, including lineage entries written.

## Confidence Scoring

| Event | Delta |
|---|---|
| First observation (capture) | +0.3 |
| Same pattern observed again | +0.2 |
| User confirms (`/learn-confirm`) | +0.3 |
| User rejects (`/learn-reject`) | -0.4 |
| 30 days without observation (decay) | -0.1 |

**Thresholds:**
- `< 0.3` — Expired. Pruned by `/prune`.
- `0.3 - 0.69` — Pending. Subject to 30-day TTL.
- `0.7 - 0.89` — Proven. Persists indefinitely. Added to lessons.md.
- `>= 0.9` — Promotion candidate. Eligible for `/evolve`.

## Rules

- CHARTER compliance: never fabricate evidence. Every instinct must trace to a real session event.
- Maximum 5 instincts per session. Forces prioritisation.
- Each instinct must have a concrete Evidence entry with date and context.
- Do not create instincts for one-off issues unlikely to recur (relevance gate enforces this).
- Prefer reinforcing existing instincts over creating new duplicates.
- Every write operation MUST append a lineage entry — no exceptions.

ARGUMENTS: $ARGUMENTS
