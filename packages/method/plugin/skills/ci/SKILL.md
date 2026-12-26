---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: ci
description: "CI — Pipeline Generation & Management"
user-invocable: true
disable-model-invocation: true
allowed-tools:
  - Bash
  - Read
  - Write
  - Edit
  - Glob
  - Grep
  - Agent
  - Skill
  - WebFetch
  - WebSearch
  - TaskCreate
  - TaskUpdate
  - TaskGet
  - TaskList
  - SendMessage
---

# CI — Pipeline Generation & Management

Generate and maintain CI/CD pipeline configuration from project context. GitHub Actions first.

**Use when:** Setting up CI for a project, updating pipeline after governance changes, or auditing existing CI config.

ARGUMENTS: $ARGUMENTS

---

## Command Interface

```
/ci                    # Generate pipeline (interactive — asks before writing)
/ci --dry-run          # Preview generated config without writing
/ci status             # Show current CI config state
/ci diff               # Diff generated vs existing config
```

If ARGUMENTS matches a subcommand above, run only that subcommand. Otherwise, run the full generation flow.

---

## Phase 1: Read Project Context

Gather inputs that determine pipeline shape:

1. **SOLUTION.md** — active Features, their acceptance criteria
2. **Package config** — detect package manager and build/test/lint commands:
   - `package.json` → npm/yarn/pnpm scripts (build, test, lint, typecheck)
   - `Cargo.toml` → cargo build/test/clippy
   - `go.mod` → go build/test/vet
   - `pyproject.toml` / `requirements.txt` → pytest, ruff, mypy
   - `Makefile` → make targets
3. **`.adv/attestation.json`** — if ADV is set up, include attestation gate
4. **`.adv/` directory** — if emitted test files exist, include them in test stage
5. **Existing CI config** — check `.github/workflows/` for existing files
6. **`.nomark/deploy.json`** — if deploy config exists, include ship stage

**If no package config found:** STOP. Ask user what build/test commands to use.

---

## Phase 2: Generate Pipeline

Generate `.github/workflows/nomark-ci.yml` with these stages:

```yaml
name: NOMARK CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Setup
        # Detected from package config (e.g., setup-node, setup-python)
      - name: Install
        # Detected from package config (e.g., npm ci, pip install)
      - name: Build
        # Detected from package config (e.g., npm run build)

  test:
    needs: build
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Setup + Install
      - name: Unit Tests
        # Detected from package config (e.g., npm test)
      - name: ADV Emitted Tests
        # Only if .adv/ contains emitted test files
        # Run Jest files (CLI/API/Data) and agent-browser bash scripts (UI) from /adv emit-tests

  verify:
    needs: test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Setup + Install
      - name: Typecheck
        # Detected from package config
      - name: Lint
        # Detected from package config
      - name: Format Check
        # Detected from package config

  attest:
    needs: verify
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Check ADV Attestation
        run: |
          if [ -f ".adv/attestation.json" ]; then
            STATUS=$(jq -r '.status' .adv/attestation.json)
            if [ "$STATUS" != "GREEN" ]; then
              echo "::error::ADV attestation is $STATUS — deployment blocked"
              echo "Failed criteria:"
              jq -r '.criteria[] | select(.verdict != "PASS") | "  - \(.id): \(.verdict)"' .adv/attestation.json
              exit 1
            fi
            echo "ADV attestation: GREEN"
          else
            echo "::warning::No attestation file found — skipping ADV gate"
          fi

  ship:
    needs: attest
    if: github.ref == 'refs/heads/main' && github.event_name == 'push'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Deploy
        # Uses deploy pack from .nomark/deploy.json
        # Default: workflow_dispatch to deploy workflow
        run: |
          echo "Ship stage — configure via .nomark/deploy.json"
          echo "See /nmship for governed deployment"
```

### Generation Rules

- **Detect, don't guess** — only include commands found in package config
- **Skip stages with no commands** — if no lint command detected, omit lint step
- **ADV stages are conditional** — only include attest/ADV tests if `.adv/` exists
- **Ship stage is conditional** — only include if `.nomark/deploy.json` exists
- **Comments explain** — each step has a comment showing what was detected and why

---

## Phase 3: Diff & Approve

1. If `--dry-run`: display the generated YAML and stop
2. If existing CI config found at `.github/workflows/`:
   - Show diff between generated and existing
   - Ask: "Existing CI config detected. Options: (a) Replace, (b) Add alongside, (c) Cancel"
   - NEVER silently overwrite — CHARTER escalation boundary
3. If no existing config: show the generated YAML and ask for approval
4. On approval: write the file, report what was created

---

## Phase 4: Validation

After writing:

1. Check YAML is valid (basic structure check)
2. Report: "Generated `.github/workflows/nomark-ci.yml` with stages: [list]"
3. Remind: "Commit with `/commit` — CI config changes require owner approval per CHARTER"

---

## Status Subcommand

Show current CI state:

```
CI Configuration Status
━━━━━━━━━━━━━━━━━━━━━━
Config:      .github/workflows/nomark-ci.yml [EXISTS | MISSING]
Stages:      build, test, verify, attest, ship
ADV gate:    [ENABLED | DISABLED — no .adv/attestation.json]
Deploy pack: [CONFIGURED — vercel | NOT CONFIGURED]
Last run:    [check via gh run list]
```

---

## Rules

- NEVER write CI config without owner approval (CHARTER escalation)
- NEVER hardcode commands — detect from package config
- NEVER include secrets in generated config — reference GitHub Secrets
- Generated YAML must be valid — check structure before writing
- Always show what will be written before writing it
- If `--dry-run`, NEVER write to disk
