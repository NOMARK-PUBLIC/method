---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: derive
description: "Derive — Create Specialised Variant from Parent Instinct"
user-invocable: true
disable-model-invocation: true
---

# Derive — Create Specialised Variant from Parent Instinct

Create a new instinct that specialises an existing one for a narrower context. Parent remains unchanged — both coexist.

Use when a general instinct needs a domain-specific variant (e.g., "always verify sync" → "always verify sync for cowork harness specifically").

## Usage

`/derive <parent-instinct-id>`

Example: `/derive inst-20260331-001`

## Process

1. **Load parent instinct:**
   - Read `tasks/instincts/index.json` to find the parent entry
   - Read the parent instinct file
   - If parent ID not found, report error and stop

2. **Present parent and propose specialisation:**
   - Display the parent instinct content
   - Ask: "What specialisation do you want to derive?" (or use $ARGUMENTS if provided)
   - Propose a narrower trigger, more specific action, or domain-restricted variant

3. **Operator Confirmation (Level 2 Governance):**
   - Present the proposed derived instinct:
     - New ID, parent reference, specialised trigger/action
   - Ask: "Create this derived instinct? (y/n)"
   - Only proceed if confirmed

4. **Create derived instinct file** in `tasks/instincts/pending/`:

```markdown
---
id: inst-YYYYMMDD-NNN
type: DERIVE
parent: <parent-instinct-id>
created: YYYY-MM-DDTHH:MM:SS+TZ
updated: YYYY-MM-DDTHH:MM:SS+TZ
confidence: 0.3
observations: 1
domain: [same as parent or narrower]
tags: [parent tags + specialisation tags]
source_session: YYYY-MM-DD
ttl_days: 30
status: pending
---

# Pattern: [specialised pattern title]

## Trigger
[Narrower trigger than parent — when does THIS specific variant apply?]

## Action
[More specific action steps for this context]

## Evidence
- YYYY-MM-DD: [What happened that motivated this specialisation]

## Parent
- Derived from: <parent-id> — "<parent pattern title>"
```

5. **Update `tasks/instincts/index.json`:**
   - Add new entry for the derived instinct: `{ "type": "DERIVE", "parent": "<parent-id>", "domain": "...", "tags": [...], "confidence": 0.3, "observations": 1, "status": "pending", "file": "pending/inst-YYYYMMDD-NNN.md" }`
   - Update stats counts
   - Do NOT modify the parent entry

6. **Append lineage entries** to `.nomark/instinct-lineage.md` under `## Entries`:
   - For the new derived instinct:
     `- id: <new-id> | v: <short-hash> | op: DERIVE | parent: <parent-id> | trigger: operator-derive | summary: "<specialisation description>" | ts: <ISO8601>`
   - For the parent (noting derivation occurred):
     `- id: <parent-id> | v: <parent-hash> | op: DERIVE | parent: null | trigger: operator-derive | summary: "derived: <new-id>" | ts: <ISO8601>`

7. **Output** summary: new instinct ID, parent ID, specialisation description, lineage entries written.

## Rules

- Parent instinct is NEVER modified — derive creates a new instinct alongside it
- New instinct starts at confidence 0.3 regardless of parent's confidence
- Both parent and derived instinct get lineage entries
- The derived instinct must be strictly narrower than the parent (not a restatement)
- If the parent is wrong, use `/fix` instead of derive

ARGUMENTS: $ARGUMENTS
