---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: adv
description: "ADV — Acceptance-Driven Verification"
user-invocable: true
disable-model-invocation: true
---

# ADV — Acceptance-Driven Verification

Runtime automated testing that verifies a built application delivers what SOLUTION.md and its PRDs specify. Treats acceptance criteria as test definitions — parses the spec chain, operates the running app like a human/agent, and produces verdicts with evidence.

**Use when:** Validating features after build, pre-release verification, regression detection, CI gate enforcement.

**Runtime:** 5-15 minutes depending on criteria count and verification types.

ARGUMENTS: $ARGUMENTS

---

Each stage's templates and commands live in a reference file. Read only the
ones this task needs.

| Read | When |
|------|------|
| `references/01-output-adv-test-plan-json.md` | Phase 1: Extract: Output: `.adv/test-plan.json` |
| `references/02-also-generate-adv-test-plan-md-human-readable.md` | Phase 1: Extract: Also generate `.adv/test-plan.md` (human-readable): |
| `references/03-output-adv-report-json.md` | Phase 3: Report: Output: `.adv/report.json` |
| `references/04-output-adv-report-md.md` | Phase 3: Report: Output: `.adv/report.md` |
| `references/05-phase-4-remediate.md` | Goal: Convert failures into actionable stories for `/build` |
| `references/06-ci-attestation.md` | SLSA-inspired format for deployment gate consumption |
| `references/07-emit-tests.md` | `/adv emit-tests` generates runnable test files from the test plan |

## Command Interface

```
/adv                      # Full pipeline: extract → pre-flight → execute → report
/adv extract              # Parse spec chain into test plan only
/adv run                  # Execute test plan (requires extract)
/adv report               # Show latest report
/adv remediate            # Generate remediation PRD from failures
/adv status               # Show ADV state
/adv diff                 # Compare against previous run
/adv emit-tests           # Generate CI test files (Jest for CLI/API/Data + agent-browser bash flows for UI)
```

If ARGUMENTS matches a subcommand above, run only that subcommand. Otherwise, run the full pipeline.

---

## Phase 1: Extract

**Goal:** Parse the SOLUTION.md spec chain into a structured test plan. Every acceptance criterion becomes a testable item.

### Process

1. **Read SOLUTION.md** — locate the Feature Registry (Part IV). For each Feature with status DONE or IN PROGRESS:
   - Extract Feature ID, name, status
   - Extract each acceptance criterion line (lines matching `- [ ]` or `- [x]` under "Acceptance criteria")
   - Record whether criterion is already checked (`[x]`) or unchecked (`[ ]`)

2. **Read PRDs** — scan `tasks/prd-*.md` for user stories:
   - For each story (sections matching `### US-\d+:`):
     - Extract story ID, title, description
     - Extract acceptance criteria (lines matching `- [ ]` or `- [x]`)
     - Link to parent Feature via the PRD's Feature reference

3. **Cross-reference progress.md** — check story completion status:
   - Stories marked DONE in progress.md: their criteria are verification targets (confirm they still pass)
   - Stories marked TODO/BLOCKED: their criteria are expected gaps (flag but don't fail)

4. **Classify each criterion** by verification type:

   | Type | Detection Heuristics | Examples |
   |------|---------------------|----------|
   | `CLI` | Contains command names, "run", "execute", "output", exit codes, file existence checks | "typecheck passes", "npm test succeeds", "file exists at X" |
   | `API` | Contains HTTP verbs, URLs, status codes, endpoints, request/response | "GET /api/users returns 200", "POST creates resource" |
   | `UI` | Contains "button", "page", "display", "shows", "visible", "click", browser terms | "login page shows form", "button triggers modal" |
   | `Data` | Contains "database", "stored", "persisted", "query", "record", schema terms | "user record created in DB", "migration applied" |
   | `Manual` | Cannot be automated — subjective, requires human judgment | "feels responsive", "good user experience" |

   **When ambiguous:** prefer CLI > API > Data > UI > Manual (most automatable first).

5. **Flag UNVERIFIABLE criteria:**
   - Vague: "works correctly", "handles errors", "is performant" — no concrete check
   - Subjective: "good design", "intuitive interface"
   - For each, note: "UNVERIFIABLE — criterion is not specific enough to test. Recommend rewriting as: [suggestion]"

6. **Generate stable criterion IDs:**
   - Feature-level: `{FeatureId}-AC-{padded-index}` (e.g., `F-001-AC-01`)
   - Story-level: `{StoryId}-AC-{padded-index}` (e.g., `US-001-AC-01`)
   - IDs are positional — stable across runs as long as criteria order doesn't change

### Gate

Present test plan summary to user:
```
ADV Extract complete.
[X] criteria extracted from [Y] Features and [Z] stories.
Types: [CLI: N] [API: N] [UI: N] [Data: N] [Manual: N]
Unverifiable: [N] (will be reported, not tested)

Review .adv/test-plan.md for full details.
Proceed to pre-flight and execution?
```

**Do not proceed to Phase 2 without user approval.**

---

## Phase 2: Pre-Flight and Execute

### Pre-Flight

**Goal:** Detect app stack, verify dev environment, gate on traceability chain.

#### Traceability Gate

Before anything else, check the spec chain integrity:

1. **No SOLUTION.md** (missing or blank template):
   - Announce: "No SOLUTION.md found. Cannot verify against specs. Running `/audit` to establish baseline."
   - Trigger `/audit` automatically
   - After audit completes and SOLUTION.md exists, restart ADV

2. **SOLUTION.md exists but no `.audit/` directory:**
   - Announce: "SOLUTION.md found but repo has never been audited. Recommend running `/audit` first for comprehensive baseline."
   - Ask user: "Run audit first, or proceed with ADV only?"
   - If user chooses audit: trigger `/audit`, then restart ADV
   - If user chooses proceed: continue (ADV works without audit)

3. **Both exist:** proceed normally

#### Stack Detection

Detect the application type by scanning for manifest files:

| File | Stack | Start Command (default) | Entry Points |
|------|-------|------------------------|--------------|
| `package.json` | Node.js / TypeScript | `npm run dev` or `npm start` | Check `scripts` for dev/start, check for `port` in config |
| `Cargo.toml` | Rust | `cargo run` | Binary name from `[[bin]]` or package name |
| `go.mod` | Go | `go run .` | Check for `main.go`, HTTP listeners |
| `requirements.txt` / `pyproject.toml` | Python | `python -m flask run` or `uvicorn` | Check for Flask/FastAPI/Django patterns |
| `Gemfile` | Ruby | `bundle exec rails s` or `ruby app.rb` | Check for Rails, Sinatra patterns |
| `index.html` (root) | Static site | `npx serve .` | Root URL |
| `docker-compose.yml` | Docker | `docker compose up` | Service ports from compose file |

#### Environment Check

1. **Check if app is running:**
   - Try common ports (3000, 4000, 5000, 8000, 8080) with a quick TCP check
   - Check for running processes matching detected stack
   - If running: note the URL/port

2. **If not running:**
   - Show detected start command
   - Ask: "App not detected on common ports. Start with `[command]`? Or provide the URL/command."
   - On confirm: launch via Bash `run_in_background` (non-blocking)
   - Poll the expected port every 2 seconds, up to 30 seconds
   - If port responds: proceed with detected URL
   - If timeout: report "App failed to start within 30s. Check logs and retry."
   - Do NOT use tmux or external process managers — `run_in_background` is sufficient

3. **Identify entry points:**
   - API: base URL (e.g., `http://localhost:3000/api`)
   - CLI: binary path or command
   - UI: root URL (e.g., `http://localhost:3000`)

#### Pre-Flight Report

Present to user:
```
ADV Pre-Flight
Stack: Node.js (TypeScript) — detected from package.json
App: Running on http://localhost:3000
Entry points:
  - API: http://localhost:3000/api
  - UI: http://localhost:3000
  - CLI: npx tsx src/cli.ts

Test plan: [X] criteria to verify
  - CLI: [N] (will execute commands)
  - API: [N] (will make HTTP requests)
  - UI: [N] (will capture screenshots)
  - Data: [N] (will query database)
  - Manual: [N] (will skip, flag for human)

Proceed with execution?
```

**Gate: Do not execute without user approval.**

### Execute

**Goal:** Operate the running app, verify each criterion, collect evidence.

#### Execution Order

Process criteria in this order:
1. CLI criteria (fastest, no external dependencies)
2. Data criteria (database state checks)
3. API criteria (HTTP requests)
4. UI criteria (browser interaction, slowest)
5. Manual criteria (skip, flag)

#### Strategy: CLI

For each CLI-type criterion:

1. **Derive command** from criterion text:
   - "typecheck passes" → run the project's typecheck command (from CLAUDE.md or package.json scripts)
   - "file exists at X" → `test -f X`
   - "npm test succeeds" → `npm test`
   - "output contains X" → run command, grep for X
   - If command cannot be derived: flag as UNVERIFIABLE with reason

2. **Execute:**
   - Run command with timeout (default: 30 seconds, configurable)
   - Capture stdout, stderr, exit code

3. **Save evidence:**
   - Write to `.adv/evidence/{criterion-id}.txt`:
   ```
   # Evidence: {criterion-id}
   # Criterion: {text}
   # Command: {command}
   # Exit code: {code}
   # Timestamp: {ISO timestamp}

   ## STDOUT
   {stdout}

   ## STDERR
   {stderr}
   ```

4. **Verdict:**
   - PASS: exit code 0 AND expected output present (if specified)
   - FAIL: non-zero exit code OR expected output missing
   - DEGRADED: exit code 0 but warnings present, or partial output match

#### Strategy: API

For each API-type criterion:

1. **Derive request** from criterion text:
   - "GET /api/users returns 200" → `GET {base_url}/api/users`, expect status 200
   - "POST creates resource" → `POST {base_url}/resource` with sample body
   - If request cannot be derived: flag as UNVERIFIABLE

2. **Execute:**
   - Use `curl` or equivalent
   - Include auth headers if detected (from env vars, config)
   - Timeout: 30 seconds

3. **Save evidence:**
   - Write to `.adv/evidence/{criterion-id}.json`:
   ```json
   {
     "criterionId": "{id}",
     "criterion": "{text}",
     "timestamp": "{ISO}",
     "request": { "method": "GET", "url": "{url}", "headers": {}, "body": null },
     "response": { "status": 200, "headers": {}, "body": {} },
     "elapsed_ms": 42
   }
   ```

4. **Verdict:**
   - PASS: expected status code AND body assertions met
   - FAIL: wrong status code OR body assertions fail
   - DEGRADED: correct status but unexpected warnings or partial response

#### Strategy: UI

For each UI-type criterion:

1. **Check browser automation availability:**
   - Look for agent-browser: `command -v agent-browser`
   - If available: use agent-browser for interaction + screenshot
   - If not available: attempt screenshot via other means, or fall back

2. **If agent-browser available:**
   - `agent-browser open {URL}`
   - `agent-browser snapshot -i` to get the accessibility tree
   - Resolve refs by role+name (e.g., button "submit", textbox "email")
   - Perform described interaction (`agent-browser click @e3`, `agent-browser type @e2 "value"`)
   - `agent-browser screenshot .adv/evidence/{criterion-id}.png`
   - Capture the action log to `.adv/evidence/{criterion-id}.log`
   - `agent-browser close`

3. **If no browser automation:**
   - Flag as SKIPPED: "No browser automation available. Install agent-browser for UI verification: `npm install -g agent-browser && agent-browser install`"
   - If a URL is accessible and agent can assess the page via fetch + DOM inspection: attempt that

4. **Agent assessment:**
   - Read the screenshot or DOM content
   - Compare against criterion text
   - Produce verdict with reasoning

5. **Verdict:**
   - PASS: criterion visually/structurally confirmed
   - FAIL: criterion clearly not met
   - DEGRADED: partially met (e.g., element exists but wrong state)
   - SKIPPED: no verification possible

#### Strategy: Data

For each Data-type criterion:

1. **Detect database:**
   - Check for: `.env` (DATABASE_URL), `prisma/schema.prisma`, `knexfile`, `ormconfig`, `alembic.ini`, `database.yml`
   - Determine type: PostgreSQL, SQLite, MongoDB, file-based

2. **Derive query:**
   - "user record created in DB" → `SELECT count(*) FROM users`
   - "migration applied" → check migration status command
   - "schema has column X" → inspect schema

3. **Execute and evidence:**
   - Run query/command
   - Save results to `.adv/evidence/{criterion-id}.txt`

4. **Verdict:**
   - PASS: expected state confirmed
   - FAIL: state doesn't match
   - DEGRADED: partial match
   - SKIPPED: cannot connect to database

#### Handling Manual Criteria

- Do not attempt to verify
- Record as SKIPPED with reason: "Manual verification required — criterion is subjective or requires human judgment"
- Include in report with flag for human review

### State Tracking

Maintain `.adv/state.json` throughout execution:

```json
{
  "version": "1.0",
  "started": "2026-03-28T10:00:00Z",
  "phases": {
    "extract": { "status": "done", "completed": "2026-03-28T10:00:30Z" },
    "preflight": { "status": "done", "stack": "nodejs", "app_url": "http://localhost:3000" },
    "execute": { "status": "in_progress", "completed": 28, "remaining": 14, "current_type": "API" },
    "report": { "status": "pending" },
    "remediate": { "status": "pending" }
  },
  "criteria_total": 42,
  "verdicts": { "PASS": 20, "FAIL": 5, "DEGRADED": 2, "UNVERIFIABLE": 3, "SKIPPED": 1, "PENDING": 11 }
}
```

---

## Phase 3: Report

**Goal:** Produce comprehensive report with per-criterion verdicts, evidence links, and diff against previous run.

### Diff Subcommand

`/adv diff` reads the current and previous report.json and shows only the delta section.

Previous reports are preserved with date suffix when a new run begins:
- `.adv/report.json` → `.adv/report-2026-03-28.json`
- `.adv/report.md` → `.adv/report-2026-03-28.md`

---

## Linear Integration

**Optional.** Skipped entirely if no Linear MCP is configured or user declines.

### During Extract

For each acceptance criterion in the test plan:
- Create a Linear issue with type appropriate for tests
- Label: `adv-test`
- Title: `[ADV] {criterion ID}: {criterion text (truncated)}`
- Description: includes Feature link, criterion type, source file
- Link to parent Feature issue if it exists in Linear

### During Report

Update Linear issues based on verdicts:

| Verdict | Linear Action |
|---------|--------------|
| PASS | Close test issue, add label `adv-pass`, comment with evidence summary |
| FAIL | Keep test open. Create new Bug issue linked to test. Labels: `adv-bug`, `adv-fail`. Priority: Urgent/High based on CHARTER classification |
| DEGRADED | Keep test open. Create Bug with `adv-bug`, `adv-degraded`. Priority: Medium |
| UNVERIFIABLE | Keep test open, add `adv-unverifiable`. Comment: reason + suggested rewrite |
| SKIPPED | Keep test open, add `adv-manual`. Comment: requires human verification |

### Bug Issue Format

```
Title: [BUG] {criterion ID}: {short description of failure}
Description:
  Feature: {Feature ID} — {name}
  Criterion: {text}
  Expected: {from criterion}
  Actual: {from evidence}
  Evidence: {link or summary}
  ADV Report: {date}
Labels: adv-bug, adv-fail | adv-degraded
Priority: {mapped from CHARTER classification}
```

### Remediation Story References

When remediation stories are generated, they include the Linear bug issue ID:
- `**Linear:** NOM-XX (adv-bug)`

---

## Rules

- **Never skip Extract.** No execution without a test plan.
- **Never auto-proceed past gates.** User must approve after extract and pre-flight.
- **Never produce a verdict without evidence.** Iron Law — same as `/verify`.
- **Never include secrets in evidence files.** Redact sensitive values, report patterns only.
- **Preserve previous runs.** Date-suffix old reports before overwriting. Diff depends on history.
- **Remediation stories must be atomic.** One verifiable outcome, clear done condition.
- **Linear integration is optional.** Full pipeline works without it.
- **Attestation gate is strict.** Any FAIL = gate fails. No exceptions.
- **Traceability gate enforced.** No SOLUTION.md = no ADV (trigger audit instead).
- **Emit-tests are regenerable.** Manual edits will be overwritten on next emit. Fork to a separate directory if customizing.
