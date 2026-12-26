---
name: uat-fix
description: "Fixes confirmed UAT defects with root cause analysis, minimal fixes, regression runs and a PR. Use when /uat defects confirms failures, for /uat-fix on a DEF or NOM id, or to fix all open defects."
user-invocable: true
allowed-tools:
  - mcp__claude_ai_Linear__save_issue
  - mcp__claude_ai_Linear__get_issue
  - mcp__claude_ai_Linear__get_issue_status
  - Read
  - Write
  - Edit
  - Glob
  - Grep
  - Bash
  - Agent
---

# UAT Fix — Autonomous Bug Remediation

Transforms confirmed defects into fixes. Reads the failing test, analyses root cause, generates the minimal fix, verifies against the test, runs regression, and creates a PR. Human approval required before merge. CHARTER-compliant: 2 failed attempts = BLOCKED.

**Use when:** After `/uat defects` confirms failures, to fix specific defects or batch-fix all open defects.

ARGUMENTS: $ARGUMENTS

---

## Command Interface

```
/uat-fix <defect-id>                     # Fix specific defect (DEF-XXX or NOM-XXX)
/uat-fix --all                           # Fix all OPEN defects in priority order
/uat-fix --dry-run <defect-id>           # Analyse and plan fix without applying
/uat-fix --status                        # Show remediation progress
```

Parse ARGUMENTS for defect ID or flags. No default — must specify target.

---

## Phase 1: Remediation Story Generation

For each target defect:

1. **Load defect:** Read `.uat/defects.json`, find by `id` (DEF-XXX) or `linearId` (NOM-XXX)
   - If not found: `"Defect {id} not found. Run /uat defects --list to see open defects."` STOP
   - If status != OPEN: `"Defect {id} is {status}, not OPEN. Only OPEN defects can be fixed."` STOP

2. **Generate remediation story:**
   ```markdown
   ### REM-{defect-id}: Fix {defect title}
   - **Status:** TODO
   - **Defect:** {defect-id} (Linear: {linearId})
   - **Goal:** Failing test passes, no regressions introduced
   - **Done when:** `{reproduction_command}` passes AND `--regression` suite passes
   - **Files:** {affected files from stack trace}
   - **Root cause:** {from Phase 2}
   - **Confidence:** HIGH | MED | LOW
   - **Attempts:** 0/2
   - **Notes:** {fix approach from Phase 2}
   ```

3. **Link to Linear:** Update defect issue with comment: "Remediation story generated. Starting fix."

---

## Phase 2: Root Cause Analysis

For each defect, analyse the failure context to identify root cause.

### Analysis steps

1. **Read the failing test:**
   - Open test file at the line referenced in defect
   - Understand what the test expects (assertion, expected value, expected behavior)

2. **Read the error:**
   - Parse error message for: expected vs actual, assertion type, error class
   - Parse stack trace for: originating function, call chain, framework frames

3. **Trace to source code:**

   **API failures:**
   - From stack trace → identify the endpoint handler function
   - Read the handler, trace through middleware → service → data layer
   - Identify: missing validation, wrong query, incorrect response mapping, auth gap

   **UI failures:**
   - From test → identify the page/component under test
   - Read the component source, event handlers, data bindings
   - Identify: missing element, wrong selector, state management issue, async timing

   **Adversarial failures:**
   - From payload → identify which input the test attacked
   - Read the handler that processes that input
   - Identify: missing sanitisation, no input validation, insufficient error handling, auth bypass

4. **Formulate hypothesis:**
   ```
   Root cause: {function/module} does not {expected behavior} when {condition}.
   Specifically: {what line/logic is wrong or missing}.
   Fix approach: {what to change — add validation, fix query, handle edge case, etc.}
   ```

5. **Assign confidence:**
   - **HIGH:** Clear stack trace points to exact function, error is obvious (missing null check, wrong operator, etc.)
   - **MED:** Stack trace points to area but root cause requires inference (timing issue, state corruption, race condition)
   - **LOW:** Stack trace is unclear or crosses multiple modules (integration issue, configuration problem)

---

## Phase 3: Fix Implementation

### Pre-fix setup

1. **Create branch:** `git checkout -b fix/uat-{defect-id}`
2. **Mark IN PROGRESS:** Update defect status in `.uat/defects.json` and Linear
3. **Increment attempt counter:** `attempts += 1`

### Fix protocol

Follow the minimal change principle: smallest edit that resolves the failure.

1. **Navigate to source:** Open the file(s) identified in root cause analysis
2. **Apply fix:** Make the minimum code change
   - Add missing validation
   - Fix incorrect logic
   - Add missing error handling
   - Fix wrong query or response mapping
   - Add missing sanitisation

3. **Rules:**
   - Do NOT modify test files — the test is the specification
   - Do NOT refactor surrounding code — fix only the defect
   - Do NOT add features — correctness only
   - Do NOT change database schema without escalation (CHARTER II.5)
   - Do NOT change auth logic without escalation (CHARTER II.5)

4. **Run the failing test:**
   ```bash
   {reproduction_command}  # From defect evidence
   ```
   - **PASS:** Proceed to Phase 4 (regression verification)
   - **FAIL:** Analyse why. Adjust fix. Retry (max 2 total attempts)

### On fix failure (attempt 2)

If the fix fails after 2 attempts:
1. Revert all changes: `git checkout -- .`
2. Return to original branch: `git checkout -`
3. Delete fix branch: `git branch -D fix/uat-{defect-id}`
4. Mark BLOCKED (Phase 5)

---

## Phase 4: Regression Verification

After the specific failing test passes:

1. **Fast gate (smoke):**
   ```bash
   # Run smoke tests first for quick feedback
   /uat run --smoke
   ```
   - If smoke fails with NEW failures (not pre-existing): fix causes regression → revert

2. **Full regression:**
   ```bash
   /uat run --regression
   ```
   - Compare results against pre-fix baseline
   - If any previously-passing test now fails: **fix causes regression**
     - Revert: `git checkout -- .`
     - Log: "Fix for {defect-id} causes regression in {test name}"
     - Count as failed attempt
     - If attempt 2: BLOCKED

3. **Evidence capture:**
   - Save regression results to fix evidence
   - Include in PR description

---

## Phase 5: CHARTER-Compliant Escalation

### Attempt tracking

In `.uat/defects.json`, each defect has:
```json
{
  "remediation": {
    "attempts": 2,
    "history": [
      {
        "attempt": 1,
        "timestamp": "ISO8601",
        "approach": "Added null check in handleAuth()",
        "result": "FAIL — test still fails, token validation logic deeper than expected",
        "filesChanged": ["src/auth/handler.ts:47"]
      },
      {
        "attempt": 2,
        "timestamp": "ISO8601",
        "approach": "Rewrote token validation to check expiry before signature",
        "result": "FAIL — fix causes regression in user.test.ts > should create user",
        "filesChanged": ["src/auth/tokenValidator.ts:12"]
      }
    ],
    "status": "BLOCKED",
    "blockedReason": "Fix causes regression. Token validation and user creation share state. Manual investigation needed."
  }
}
```

### BLOCKED protocol

1. Revert all changes, delete fix branch
2. Update defect status to BLOCKED in `.uat/defects.json`
3. Update Linear issue:
   - Status → "Backlog"
   - Comment: "Automated fix blocked after 2 attempts. {blockedReason}. Attempts: {history summary}. Manual investigation needed."
4. Report to operator:
   ```
   BLOCKED: Defect {id} ({title})
   Attempts: 2/2
   Last approach: {approach}
   Failure: {result}
   Recommendation: {what manual investigation should look at}
   ```
5. No further automatic fix attempts until operator clears BLOCKED status

---

## Phase 6: PR Creation & Commit

After fix passes both the failing test and regression suite:

1. **Commit:**
   ```bash
   git add {changed-files}
   git commit -m "fix: [UAT-{defect-id}] — {defect title}"
   ```

2. **Create PR:**
   ```bash
   gh pr create --title "fix: [UAT-{defect-id}] — {defect title}" --body "$(cat <<'EOF'
   ## Defect Fix

   **Defect:** {defect-id} (Linear: {linearUrl})
   **Priority:** {priority}
   **Layer:** {layer}

   ## Root Cause

   {root cause analysis}

   ## Fix

   {what was changed and why}

   ## Verification

   ### Failing Test
   - **Test:** `{test name}`
   - **Command:** `{reproduction_command}`
   - **Result:** PASS

   ### Regression Suite
   - **Scope:** --regression
   - **Result:** {pass_rate}% ({total} tests, {passed} passed, {failed} failed)
   - **New failures:** 0

   ## Evidence

   {test output summary}

   ---
   *Auto-generated by NOMARK UAT Fix Pipeline (F-020)*
   EOF
   )"
   ```

3. **Update Linear:**
   - Add PR link to defect issue
   - Transition to "In Progress" (awaiting review)

4. **Update local registry:**
   - Defect status → FIXED
   - Add PR URL to defect record

5. **Return to main branch:**
   ```bash
   git checkout main
   ```

---

## Phase 7: Batch Mode (`--all`)

When `--all` is specified:

1. Load all OPEN defects from `.uat/defects.json`, sorted by priority (Urgent first)
2. For each defect, sequentially:
   a. Run Phase 1–6
   b. Report progress: `"Fixed {n}/{total} defects ({blocked} blocked, {remaining} remaining)"`
   c. If BLOCKED: skip to next defect
3. After all defects processed:
   ```
   ## Batch Remediation Complete

   | Defect | Priority | Result | PR |
   |--------|----------|--------|-----|
   | DEF-001 | Urgent | FIXED | #47 |
   | DEF-002 | High | FIXED | #48 |
   | DEF-003 | High | BLOCKED | — (causes regression) |
   | DEF-004 | Normal | FIXED | #49 |

   Fixed: 3/4 | Blocked: 1 | PRs created: 3
   ```

**Sequential only** — no parallel fixes. Multiple fixes touching the same file would create merge conflicts.

---

## Phase 8: Linear Lifecycle Transitions

| Event | Linear Transition | Details |
|-------|------------------|---------|
| Fix starts | → In Progress | Comment: "Automated fix started" |
| PR created | stays In Progress | Link PR to issue |
| PR merged | → Done | Comment: "Fix merged. Verification pending." |
| BLOCKED | → Backlog | Comment: blocked reason + attempt history |
| Verified (3 passes) | → Done | Comment: "Fix verified — 3 consecutive passes" |

---

## Dry Run Mode

`/uat-fix --dry-run <defect-id>`:

1. Run Phase 1 (story generation) and Phase 2 (root cause analysis)
2. Display the analysis WITHOUT applying any changes:
   ```
   ## Dry Run: DEF-001

   **Root cause:** handleAuth() in src/auth/handler.ts:47 does not check
   token expiry before validating signature. Expired tokens pass signature
   check and are accepted.

   **Confidence:** HIGH
   **Affected files:** src/auth/handler.ts, src/auth/tokenValidator.ts
   **Fix approach:** Add expiry check before signature validation in tokenValidator.validate()
   **Estimated complexity:** Simple (1 file, ~5 lines)

   Run `/uat-fix DEF-001` to apply this fix.
   ```

---

## Rules

- Never modify test files — tests are the specification, fix the code
- Never auto-merge PRs — human approval always required
- Never exceed 2 fix attempts — CHARTER II.4 is absolute
- Never change database schema without escalation — CHARTER II.5
- Never change auth logic without escalation — CHARTER II.5
- Never refactor beyond the minimal fix — correctness only
- Always run regression after fix — even if the specific test passes
- Always create a separate branch per fix — prevent cross-contamination
- Fix attempts are logged — every approach and result tracked for audit
- BLOCKED defects stay blocked until operator explicitly clears them
