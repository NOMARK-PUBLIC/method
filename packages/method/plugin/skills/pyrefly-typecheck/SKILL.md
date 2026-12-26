---
name: pyrefly-typecheck
description: "Runs pyrefly check, fixes every type error, and re-runs until clean. Use when a Python function or public API signature changes, or when the pyrefly typecheck stop hook fires."
user-invocable: true
disable-model-invocation: false
allowed-tools:
  - Bash
  - Read
  - Edit
---

# Pyrefly Type-Check Loop

Adapted from the Pyrefly agentic-loop pattern
(https://pyrefly.org/blog/pyrefly-agentic-loop/). Type checking is fast
enough to iterate, robust enough to catch real defects, and actionable
enough for an agent to fix — it sits in the sweet spot for the agentic
loop.

## When this runs

- **Auto-activates** when a Python function or public API signature changes
  — new/changed parameters, return types, removed arguments, refactored
  call sites. Signature changes are where type errors propagate.
- **User-invocable** via `/pyrefly-typecheck` for an on-demand sweep.
- **Enforced** independently by the `stop:pyrefly:typecheck` Stop hook
  (`.claude/hooks/pyrefly-typecheck.cjs`). The empirical comparison in
  `kinto0/pyrefly_hooks_demo` found skills and CLAUDE.md rules get skipped
  or only voluntarily honoured — the exit-2 Stop hook is the actual
  enforcement. This skill is the procedure; the hook is the gate.

## The loop

1. Run the checker at the project root:

   ```
   pyrefly check
   ```

2. If it exits non-zero, read **every** reported error. Do not fix the
   first one and re-run hopefully — read the whole list first.

3. Fix the underlying type problem. Correct the offending call, annotation,
   or signature. Do **not** silence errors with `# type: ignore`, `Any`,
   or `cast(...)` unless the type genuinely cannot be expressed and you
   leave a one-line reason. Suppression is not a fix.

4. Re-run `pyrefly check`. Repeat from step 2 until it exits 0.

5. Only when `pyrefly check` reports **0 errors** is the Python work done.
   Per the NOMARK Verification Protocol, the clean `pyrefly check` output
   is the DONE evidence — not "should type-check".

## Stop conditions

- **Clean:** `pyrefly check` exits 0 → done.
- **Escalate:** if the same error survives 2 genuine fix attempts, stop and
  write BLOCKED in progress.md with the error and what you tried (CHARTER
  Article II — escalate before looping). The Stop hook's retry valve gives
  up after 3 attempts per session and warns rather than blocks forever;
  do not treat that warning as "passed".

## Notes

- Inert outside Python projects: if there are no `.py` files / no Python
  project markers, or `pyrefly` is not installed, skip silently — NOMARK
  CODE drops into any project and must not block JS/TS/Go/etc. work.
- Install: `pip install pyrefly` (or `uv pip install pyrefly`). Config, if
  needed, lives in `pyrefly.toml` or `[tool.pyrefly]` in `pyproject.toml`.
- Pyrefly writes findings to stdout; the Stop hook redirects them to
  stderr and exits 2 so Claude reads and acts on them — that redirect is
  why the hook works where a bare command would not.

## Integration with NOMARK

| Component | Connection |
|---|---|
| `stop:pyrefly:typecheck` hook | Infrastructure-level enforcement at end of turn |
| Verification Protocol | `pyrefly check` exit 0 is the evidence for Python stories |
| NOMARK.md Layer 1 (Static Analysis) | Python type-check alongside tsc/lint/format |
| `/build`, `/tdd-green` | Run this loop before claiming a Python story DONE |
| CHARTER Article II | Escalate before looping; no fake "passes" |
