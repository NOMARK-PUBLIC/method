---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: bugfix
description: "Bugfix — Autonomous Bug Fixing"
user-invocable: true
disable-model-invocation: true
---

# Bugfix — Autonomous Bug Fixing

Activate the systematic-debugging skill. No fixes without root cause investigation.

## Process

1. **Phase 1: Investigate** — Read full error, reproduce, check recent changes, trace data flow, isolate layer
2. **Phase 2: Analyze** — Find working examples, compare working vs broken, map dependencies
3. **Phase 3: Hypothesize** — Form specific hypothesis, make ONE minimal change, verify
4. **Phase 4: Implement** — Failing test first, single fix for root cause, full suite verification

## Three-Strike Rule (CHARTER II.4)

After 3 failed fix attempts: STOP. Write BLOCKED to progress.md. Escalate.

## Rules

- Never skip Phase 1 (investigation)
- Never change multiple things at once
- Never add try/catch instead of fixing the cause
- Always write a failing test before implementing the fix
- Always run the full test suite after the fix

ARGUMENTS: $ARGUMENTS
