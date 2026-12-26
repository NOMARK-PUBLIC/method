---
name: knight
description: "Declarative agent control plane for the KITT ledger: entry context, step policy and exit convergence from knight.yml. Use when the repo ships knight.yml or the owner asks to run work under knight."
hooks:
  SessionStart:
    - hooks:
        - type: command
          command: "${CLAUDE_SKILL_DIR}/knight hook SessionStart"
          timeout: 60
          statusMessage: "knight: loading invariants"
  UserPromptSubmit:
    - hooks:
        - type: command
          command: "${CLAUDE_SKILL_DIR}/knight hook UserPromptSubmit"
          timeout: 30
  PreToolUse:
    - matcher: "Bash|Write|Edit|NotebookEdit"
      hooks:
        - type: command
          command: "${CLAUDE_SKILL_DIR}/knight hook PreToolUse"
          timeout: 20
  PostToolUse:
    - matcher: "Write|Edit"
      hooks:
        - type: command
          command: "${CLAUDE_SKILL_DIR}/knight hook PostToolUse"
          timeout: 120
  Stop:
    - hooks:
        - type: command
          command: "${CLAUDE_SKILL_DIR}/knight hook Stop"
          timeout: 900
          statusMessage: "knight: running exit gate"
  SubagentStop:
    - hooks:
        - type: command
          command: "${CLAUDE_SKILL_DIR}/knight hook SubagentStop"
          timeout: 900
---

# knight — KITT harness control plane

Everything is in `knight.yml`. This file only wires events to the shim.

- **breadth** — session effort, workflow opt-in, size guideline, token budget
- **entry** — invariants and live repo state injected as `additionalContext`
- **step** — `PreToolUse` denials, `PostToolUse` context injection
- **exit** — the convergence predicate; the turn cannot end until it is green

To change behaviour, edit `knight.yml`. Do not edit this frontmatter.

Two interchangeable shims read the same `knight.yml` with identical
semantics: the python `knight` in this directory (what this skill's
frontmatter wires — portable) and the node port `hooks/knight-hook.cjs`
(what the nomark harness settings wire — folds into `hook-dispatch.cjs` for
SessionStart/PreToolUse/PostToolUse, standalone with a 120s timeout for the
Stop/SubagentStop exit gate).

"Identical" is enforced, not asserted:
`scripts/__tests__/knight-differential.test.cjs` drives both shims through
their CLIs on the same payloads and compares verdicts, with and without a
YAML parser. It runs in CircleCI `repository-gates` and fails rather than
skips when python3 is missing there.

Neither shim requires a YAML parser. PyYAML and js-yaml are preferred, but a
fresh container has neither, and a gate that fails closed on a missing
dependency denies every tool and blocks every turn — an outage, not a guard.
When the parser is absent both shims read `knight.lock.json`, the same spec
pre-parsed and committed beside `knight.yml`, refusing it unless its recorded
sha256 matches the file on disk. Regenerate it with
`node scripts/knight-lock.cjs write` after any `knight.yml` edit; CI checks
freshness on bare node.
