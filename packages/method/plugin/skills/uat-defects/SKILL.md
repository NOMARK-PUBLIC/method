---
name: uat-defects
disable-model-invocation: true
description: "UAT Defects — Classify test failures, deduplicate, auto-triage, and route to Linear with full evidence and lifecycle management"
user-invocable: true
allowed-tools:
  - mcp__claude_ai_Linear__save_issue
  - mcp__claude_ai_Linear__list_issues
  - mcp__claude_ai_Linear__get_issue
  - mcp__claude_ai_Linear__get_issue_status
  - mcp__claude_ai_Linear__create_issue_label
  - mcp__claude_ai_Linear__list_issue_labels
  - Read
  - Write
  - Edit
  - Glob
  - Bash
  - Grep
---

# UAT Defects — Defect Management & Triage

Transforms test failures from `/uat run` into tracked, prioritised, deduplicated Linear issues with full evidence. Maintains a local defect registry synced with Linear. Filters flaky failures via 3-run confirmation. The bridge between "tests failed" and "someone fixes it."

**Use when:** After `/uat run` produces failures, on-demand to review defects, or automatically as part of the UAT pipeline.

ARGUMENTS: $ARGUMENTS

---

Each stage's templates and commands live in a reference file. Read only the
ones this task needs.

| Read | When |
|------|------|
| `references/01-issue-template.md` | {reproduction_command} |
| `references/02-layer-specific-evidence-sections.md` | API (Schemathesis/Business) |
| `references/03-phase-7-local-defect-registry.md` | After all defects are created/updated, write the local registry |
| `references/04-phase-9-display-commands.md` | --- |

## Command Interface

```
/uat-defects                              # Process latest run results → create/update defects
/uat-defects --run <run-id>               # Process a specific run
/uat-defects --sync                       # Sync local registry with Linear issue statuses
/uat-defects --list                       # Show open defects (alias: /uat defects)
/uat-defects --list --json                # Machine-readable defect list
/uat-defects --pending                    # Show pre-confirmation staging (suspected flaky)
/uat-defects --stale                      # Show defects OPEN > 30 days
```

Parse ARGUMENTS for flags. Default: process latest run.

---

## Phase 1: Ingest Failures

1. **Locate results:**
   - If `--run <run-id>`: read `.uat/results/<run-id>.json`
   - Otherwise: read most recent file in `.uat/results/` (by timestamp in filename)
   - If no results: `"No test results found. Run /uat run first."` STOP

2. **Extract failures:** From results JSON, collect the `failures` array.
   - Skip entries where `quarantined: true` (already handled by F-018 quarantine)
   - For each failure, extract:
     - `name`: full test name (file + describe + it)
     - `layer`: api-schemathesis | api-business | ui | visual | adversarial
     - `tags`: test tags (@p0, @smoke, @regression, @negative, etc.)
     - `error`: error message
     - `stackTrace`: full stack trace
     - `duration`: test duration
     - `evidence`: layer-specific evidence (request/response, screenshot, payload)

3. **Load existing state:**
   - Read `.uat/defects.json` (existing defects) or initialise empty registry
   - Read `.uat/defects-pending.json` (pre-confirmation staging) or initialise empty
   - Read `.uat/quarantine.json` (skip quarantined tests)

---

## Phase 2: Flaky vs Real Classification (3-Run Confirmation)

Before creating defects, confirm failures are real — not flaky noise.

### Algorithm

For each failure from Phase 1:

1. **Check quarantine:** If test name is in `.uat/quarantine.json` → SKIP (already quarantined)

2. **Check pending:** Look up test name in `.uat/defects-pending.json`:

   - **Not in pending:** Add as `"suspected"` with run count = 1
     ```json
     {
       "name": "api/auth.test.ts > should reject expired token",
       "signature": "<hash>",
       "status": "suspected",
       "runCount": 1,
       "firstSeen": "<ISO8601>",
       "lastSeen": "<ISO8601>",
       "runs": ["<run-id-1>"]
     }
     ```
     → Do NOT create defect yet. Log: `"Suspected failure (1/3): {name}"`

   - **In pending, runCount == 1:** Update to runCount = 2, status = `"candidate"`
     → Do NOT create defect yet. Log: `"Confirmed candidate (2/3): {name}"`

   - **In pending, runCount >= 2:** Update to runCount = 3+, status = `"confirmed"`
     → Proceed to Phase 3 (create defect). Log: `"Confirmed failure (3/3): {name} — creating defect"`
     → Remove from pending after defect creation

3. **Disappeared failures:** After processing current run, check pending entries:
   - If a pending entry's test passed in this run (not in failures list):
     - Decrement runCount
     - If runCount reaches 0: remove from pending, add to quarantine
     - Log: `"Suspected flaky: {name} — passed after previous failure"`

### Pending file

`.uat/defects-pending.json`:
```json
{
  "version": "1.0",
  "pending": [
    {
      "name": "...",
      "signature": "<hash>",
      "status": "suspected|candidate",
      "runCount": 1,
      "firstSeen": "ISO8601",
      "lastSeen": "ISO8601",
      "runs": ["run-id-1", "run-id-2"],
      "error": "...",
      "layer": "..."
    }
  ]
}
```

---

## Phase 3: Signature & Deduplication

For each confirmed failure (passed 3-run confirmation):

### Signature generation

Generate a deterministic signature for deduplication:

```
signature = SHA-256(normalize(error_message) + top_3_stack_frames + test_file_path)
```

**Normalisation rules** (strip dynamic content):
- Remove line numbers from stack traces: `:123:` → `:<LINE>:`
- Remove timestamps: `2026-04-03T...` → `<TIMESTAMP>`
- Remove UUIDs: `a1b2c3d4-...` → `<UUID>`
- Remove port numbers in URLs: `:3000/` → `:<PORT>/`
- Remove request IDs, correlation IDs
- Lowercase the entire string before hashing
- Strip trailing whitespace

**Top 3 stack frames:** Extract first 3 non-node_modules, non-framework frames from the stack trace. If fewer than 3 application frames, use what's available.

### Deduplication check

1. Look up `signature` in `.uat/defects.json`

2. **Match found (existing defect):**
   - Increment `occurrences` count
   - Update `lastSeen` timestamp
   - Append run-id to `runs` array
   - Update Linear issue: add comment with latest occurrence + evidence
   - Log: `"Matched to existing defect {defect_id} (NOM-{linear_id}) — {occurrences} occurrences"`
   - Do NOT create a new issue

3. **No match (new defect):**
   - Proceed to Phase 4 (create defect + Linear issue)

### Edge case: similar but distinct

Two failures are distinct if ANY of these differ:
- Test file path (different test = different defect)
- Top stack frame (different code path = different defect)
- HTTP endpoint (different API endpoint = different defect even if same error type)

Same error message + same endpoint + same stack = duplicate.
Same error message + different endpoint = distinct defects.

---

## Phase 4: Auto-Priority Assignment

For each new defect, assign priority based on test metadata:

### Priority matrix

| Test Tag | Base Priority | Linear Value |
|----------|--------------|-------------|
| `@p0` | Urgent | 1 |
| `@smoke` | High | 2 |
| `@regression` | Normal | 3 |
| `@visual` | Normal | 3 |
| `@negative` | Low | 4 |
| `@adversarial` | Low | 4 |
| (no tag) | Normal | 3 |

### Escalation rules

1. **Security escalation:** If the failure is from an adversarial test in these categories:
   - SQL injection, XSS, command injection, path traversal, auth bypass
   → Escalate to **High** (priority 2) regardless of tag

2. **Blast radius multiplier:** If the same signature matches 3+ distinct test names:
   → Escalate priority by 1 level (e.g., Normal → High)
   - This indicates the root cause affects multiple test paths

3. **Regression escalation:** If the test was passing in the previous run (from diff):
   → Escalate priority by 1 level + add `regression` label
   - Maximum escalation: Urgent (priority 1) — can't go higher

### Priority in defect record

```json
{
  "basePriority": 3,
  "escalations": ["blast-radius:5-tests", "regression"],
  "finalPriority": 1,
  "priorityName": "Urgent"
}
```

---

## Phase 5: Regression Detection

Compare current failures against the run-over-run diff from F-018:

1. Read the `diff` section of the results JSON
2. For each entry in `diff.newFailures`:
   - This test was passing before and is now failing → **regression**
   - Add `"regression": true` to the defect record
   - Escalate priority by 1 level
   - Add `regression` label to Linear issue
3. Report regression count:
   ```
   Regressions detected: 3 tests that were previously passing now fail
   ```

---

## Phase 6: Linear Issue Creation

For each new defect, create a Linear issue.

### Rate limiting

- Process defects in batches of 10
- After each batch: pause 60 seconds before next batch
- Log: `"Created 10/47 defects. Pausing for rate limit (60s)..."`

### Linear label setup

On first run (or when labels don't exist), create these labels:

| Label | Color | Description |
|-------|-------|-------------|
| `uat-generated` | `#6B7280` | Auto-generated by UAT defect pipeline |
| `adversarial` | `#EF4444` | From adversarial/negative testing |
| `regression` | `#F59E0B` | Previously passing test now failing |
| `visual` | `#8B5CF6` | Visual or copy alignment failure |
| `api` | `#3B82F6` | API layer failure |
| `ui` | `#10B981` | UI layer failure |
| `flaky` | `#9CA3AF` | Known flaky test (quarantined) |

Check existing labels with `list_issue_labels` before creating. Skip if already exists.

### Reproduction command generation

Based on test layer and runner:

| Layer | Reproduction Command |
|-------|---------------------|
| API (Vitest) | `npx vitest run {test_file} -t "{test_name}"` |
| API (Jest) | `npx jest {test_file} -t "{test_name}"` |
| API (pytest) | `python -m pytest {test_file}::{test_name}` |
| API (Schemathesis) | `schemathesis run {openapi_url} --endpoint {path} --method {method}` |
| UI (Playwright) | `npx playwright test {test_file} --grep "{test_name}"` |
| Adversarial | `npx vitest run {test_file} -t "{test_name}"` |

---

## Phase 8: Defect Lifecycle

### State transitions

```
OPEN ──────────── /uat fix starts ──────────► IN PROGRESS
  │                                               │
  │ (stale: >30 days)                            │ (fix merged + test passes)
  ▼                                               ▼
STALE ◄──── review ────►  OPEN              FIXED
                                                  │
                                          (3 consecutive passes in regression suite)
                                                  ▼
                                              VERIFIED
```

### Automated transitions

| Trigger | From | To | How |
|---------|------|----|-----|
| `/uat fix <defect-id>` starts | OPEN | IN PROGRESS | F-020 calls update |
| Fix merged + linked test passes | IN PROGRESS | FIXED | Detected on next /uat run |
| 3 consecutive passes of linked test | FIXED | VERIFIED | Counted across runs |
| >30 days OPEN without activity | OPEN | flagged STALE | Checked on `/uat-defects --stale` |

### Linear status sync

On `--sync`:
1. For each defect in `.uat/defects.json`:
   - Call `get_issue_status` with `linearId`
   - If Linear status changed (e.g., manually moved to "In Progress"):
     - Update local registry to match
   - If local status changed (e.g., FIXED via automated detection):
     - Update Linear issue status to match
2. Log: `"Synced 15 defects. 2 status changes from Linear, 1 from local."`

### FIXED detection

On each `/uat run` completion, before creating new defects:
1. For each defect with status `IN PROGRESS` or `OPEN`:
   - Check if the linked test passed in this run
   - If passed: transition to `FIXED`, update Linear
   - Increment `consecutivePasses` counter
2. For each defect with status `FIXED`:
   - If linked test passed: increment `consecutivePasses`
   - If `consecutivePasses >= 3`: transition to `VERIFIED`, update Linear
   - If linked test failed again: revert to `OPEN`, reset counter, add `regression` label

---

## Phase 10: Output & Integration

### Console output after processing

```
## UAT Defect Processing Complete

Run: 2026-04-04T02-03-22-b4c5d6
Failures: 12 | Quarantined (skipped): 3 | Pending (not yet confirmed): 5

| Action | Count | Details |
|--------|-------|---------|
| New defects created | 2 | DEF-015 (NOM-370), DEF-016 (NOM-371) |
| Existing defects updated | 3 | DEF-001 (5th occurrence), DEF-003, DEF-008 |
| Fixed (test now passes) | 1 | DEF-004 → FIXED |
| Regressions detected | 1 | DEF-015 (was passing, now failing) |
| Flaky (removed from pending) | 2 | api/timeout, ui/chart |

Defect registry: .uat/defects.json (15 total, 12 open)
```

### Integration points

| Upstream | What It Provides |
|----------|-----------------|
| F-018 `/uat run` | `.uat/results/<run-id>.json` with failures array |
| F-018 quarantine | `.uat/quarantine.json` — skip quarantined tests |
| F-018 run-over-run diff | `diff.newFailures` for regression detection |

| Downstream | What It Consumes |
|------------|-----------------|
| F-020 `/uat fix` | Reads `.uat/defects.json` for defect details + repro |
| F-021 quality gate | Reads defect count + priority for ship/no-ship decision |

### Auto-trigger

After `/uat run` completes with failures, skill-activation should suggest:
```
Test failures detected. Run /uat-defects to create/update defect issues?
```

If running via scheduled trigger (`/schedule`), auto-invoke without prompting.

---

## Rules

- Never create a defect for a quarantined test — quarantine exists for a reason
- Never create a defect before 3-run confirmation — reduces flaky noise by >80%
- Never create duplicate issues — always check signature first
- Deduplication signatures must be deterministic — same input → same hash always
- Rate limit Linear API calls — max 10 issues per batch, 60s pause between batches
- Evidence in Linear issues must reference actual file paths, not inline large binaries
- Defect registry is append-only for history — status changes are new history entries
- CHARTER II.2 applies — defect counts must reflect real test output, never fabricated
- When in doubt about deduplication, create a new defect (false positives worse than false duplicates)
