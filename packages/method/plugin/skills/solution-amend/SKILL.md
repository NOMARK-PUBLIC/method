---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: solution-amend
description: "Solution Amend — Controlled Specification Amendment"
user-invocable: true
disable-model-invocation: true
---

# Solution Amend — Controlled Specification Amendment

Amend locked specifications in SOLUTION.md. References CHARTER II.7 (Humans Decide Architecture).

## Process

1. **Identify** — Which specification is being amended? (Must be a Fixed Specification from Part II)
2. **Justify** — Written justification: why does this need to change? What new information triggered this?
3. **Impact Analysis** — What breaks if this changes?
   - Which features depend on this spec?
   - Which stories need re-planning?
   - Which code needs modification?
   - What's the reversibility? (CHARTER II.6)
4. **Present to Owner** — Show: current spec, proposed change, justification, impact analysis
5. **Wait for Confirmation** — Owner must explicitly approve. Agent cannot proceed without approval.
6. **Apply** — Update SOLUTION.md Part II Fixed Specifications table
7. **Log** — Add entry to SOLUTION.md Amendment Log with date, change, rationale, and owner

## Rules

- NEVER modify Fixed Specifications without owner approval
- NEVER skip the impact analysis
- Variable Specifications (Part II) can be proposed without this process — they're already flagged as evolving
- Architecture Decisions Log entries require this process if they're irreversible (CHARTER II.7)
- If the amendment affects auth, schema, or CI/CD: CHARTER II.5 applies on top

ARGUMENTS: $ARGUMENTS
