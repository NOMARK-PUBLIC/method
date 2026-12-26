---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: eval
description: "Eval — Persistent Verification Framework"
user-invocable: true
disable-model-invocation: true
---

# Eval — Persistent Verification Framework

Define, run, and track rerunnable verification suites with pass rate tracking over time.

## Data Architecture

```
tasks/evals/
├── {name}.md              # Eval definition (capability + regression checks)
└── {name}.log.jsonl       # Run history (PASS/FAIL with timestamps)
```

## Subcommands

### define {name} — Create Eval Definition

Create `tasks/evals/{name}.md` with this structure:

```markdown
# Eval: {name}

**Feature:** {F-XXX from SOLUTION.md}
**Created:** YYYY-MM-DD

## Capability Evals
Tests that the feature WORKS. Pass@3 > 90% required to ship.

### CAP-001: {title}
**Check:** {specific command to run or condition to verify}
**Expected:** {expected output or state}

### CAP-002: {title}
**Check:** {command}
**Expected:** {output}

## Regression Evals
Tests that nothing BROKE. Pass^3 = 100% required to ship (must pass 3 consecutive times).

### REG-001: {title}
**Check:** {command}
**Expected:** {output}
```

### run {name} — Execute All Checks

1. Read `tasks/evals/{name}.md`
2. For each check (CAP-xxx and REG-xxx):
   - Run the check command
   - Compare output against expected
   - Record PASS or FAIL
3. Append run result to `tasks/evals/{name}.log.jsonl`:
   ```json
   {"timestamp": "...", "checks": {"CAP-001": "PASS", "CAP-002": "FAIL", "REG-001": "PASS"}, "summary": {"total": 3, "passed": 2, "failed": 1}}
   ```
4. Display results:

```
## Eval Run: {name} — YYYY-MM-DD HH:MM

| Check   | Result | Details |
|---------|--------|---------|
| CAP-001 | ✓ PASS |         |
| CAP-002 | ✗ FAIL | Expected X, got Y |
| REG-001 | ✓ PASS |         |

Result: 2/3 passed (66.7%)
```

### report {name} — Historical Analysis

1. Read `tasks/evals/{name}.log.jsonl`
2. Calculate:
   - **pass@1**: % of runs where all checks pass on first try
   - **pass@3**: % of checks that pass at least once in 3 consecutive runs
   - **pass^3**: % of checks that pass ALL of 3 consecutive runs (regression requirement)
   - **Trend**: last 5 runs pass rate
3. Display:

```
## Eval Report: {name}

Runs: 10 | Last run: YYYY-MM-DD

| Metric  | Capability | Regression |
|---------|-----------|------------|
| pass@1  | 80%       | 100%       |
| pass@3  | 95%       | 100%       |
| pass^3  | —         | 100%       |

Ship readiness: NEEDS WORK (capability pass@3 < 90%)
```

### ship {name} — Ship Decision

1. Run `report` logic
2. Apply thresholds:
   - **SHIP**: capability pass@3 > 90% AND regression pass^3 = 100%
   - **NEEDS WORK**: capability pass@3 <= 90% OR regression pass^3 < 100%
   - **BLOCKED**: fewer than 3 runs recorded
3. Output clear verdict with reasoning

### clean — Prune Old Logs

1. For each eval in `tasks/evals/`:
   - Keep last 10 runs in `.log.jsonl`
   - Delete older entries
2. Report: "Cleaned N old entries across M evals"

## Rules

- Eval definitions are markdown — human-readable and version-controlled
- Log files are append-only JSONL — never edit, only append or prune
- Each check must have a runnable command and expected output
- Never auto-create evals — always via `define` with user input
- Ship decisions are advisory — human makes final call

ARGUMENTS: $ARGUMENTS
