---
name: orchestrate
description: "Alias of /wave — the multi-session orchestrator (F-058). Runs ONE owner goal WIDE across many concurrent worktree-isolated Workflow agents under the Context Firewall, converging via a merge child and a mandatory non-skippable goal gate. Invoke with /orchestrate \"<goal>\" (identical to /wave \"<goal>\")."
user-invocable: true
disable-model-invocation: true
allowed-tools:
  - Bash
  - Read
  - Write
  - Edit
  - Glob
  - Grep
  - Monitor
  - Agent
---

# /orchestrate — alias of /wave

`/orchestrate "<goal>"` is identical to `/wave "<goal>"`. Follow the full procedure, phases, invariants (the Context Firewall), and escalation boundaries documented in **`.claude/skills/wave/SKILL.md`**.

```
/orchestrate "<goal>" [--attended | --high-agency "<approval>" --authorize <manifest>] [--max-workers N] [--dry-run]
```

All behaviour, CLI flags, scripts (`scripts/wave-*.cjs`), and run artifacts (`.nomark/orchestrate/{run_id}/`) are defined by the `wave` skill. This entry exists only so `/orchestrate` resolves to the same orchestration.
