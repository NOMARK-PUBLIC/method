---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: simplify
description: "Simplify — Code Simplification"
user-invocable: true
disable-model-invocation: true
---

# Simplify — Code Simplification

Review recently changed code for unnecessary complexity. Simplify without changing behavior.

## Process

1. **Identify changed files** — `git diff --name-only HEAD~3` or from progress.md
2. **Read each file** — look for:
   - Unnecessary abstractions (one-time-use helpers, premature generalization)
   - Dead code (unused imports, unreachable branches, commented-out code)
   - Over-engineering (config for things that won't change, excessive error handling)
   - Duplication (copy-paste that should be a function)
   - Overly complex logic (nested ternaries, long chains)
3. **Simplify one change at a time** — make the change, run tests
4. **If tests break** — revert immediately, that change wasn't safe
5. **Report** what was simplified and why

## Rules

- Do NOT add features
- Do NOT refactor architecture
- Do NOT change public APIs
- Do NOT add comments, docstrings, or type annotations to code you didn't change
- Run tests after EVERY individual change
