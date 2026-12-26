---
name: browser
description: "Drives real Chrome via agent-browser for owner tasks in web UIs: logins, dashboards, form fills, data extraction. Use when a task needs a UI with no API. Do NOT use for regression tests, use uat-run."
user-invocable: true
---

# Browser — Agent-Driven Web Interface Tool

Drives a real Chrome browser via the [`agent-browser`](https://agent-browser.dev) CLI to complete owner tasks in web interfaces — logging into client portals, filling forms, navigating dashboards, extracting data, downloading reports. Built for AI agents: compact accessibility-tree output (refs like `@e1`, `@e2`) instead of full DOM, so each action stays cheap on context.

**Use when:**
- Owner asks the session to perform a task in a real web UI ("log into the client's O365 portal and pull the report", "fill out this onboarding form", "screenshot the dashboard").
- A session needs to verify a deployed feature against a real environment that has no API.
- An agent needs to interact with a system that only exposes a UI (legacy admin panels, third-party SaaS).

**Don't use for:**
- Automated regression testing of code under development → use `/uat run` (which also drives agent-browser, but with deterministic test scripts and result aggregation).
- Anything that has a public API → call the API directly with `curl` or fetch. Browser drive is slower and more expensive.

ARGUMENTS: $ARGUMENTS

---

## Command Interface

```
/browser                                    # Show status — open sessions, current page
/browser open <url>                         # Open a URL in a new isolated session
/browser snapshot                           # Capture accessibility tree of current page
/browser click <ref>                        # Click element by ref (e.g., @e3)
/browser type <ref> "text"                  # Type into element
/browser screenshot <path>                  # Save screenshot to path
/browser close                              # Close current session
/browser do "<task>"                        # Free-form task — agent plans actions
```

`/browser do` is the high-level entry point. The CLI subcommands above are direct passthroughs to `agent-browser` for when you need fine control.

Parse ARGUMENTS for the first positional token (subcommand) and the remainder.

---

## Phase 1: Pre-flight

1. **Verify agent-browser is installed:**
   ```bash
   command -v agent-browser >/dev/null || {
     echo "agent-browser not installed. Install with: npm install -g agent-browser"
     exit 1
   }
   ```

2. **First-run check:** If this is the first invocation in the project, ensure Chrome is installed:
   ```bash
   agent-browser install   # Downloads Chrome if missing — idempotent
   ```

3. **Check for an active session.** `agent-browser status` lists open sessions. If none exists and the subcommand requires a session (`click`, `type`, `snapshot`, `screenshot`, `close`), report and stop.

4. **Resource graph check:** If the URL the owner provided is for client infrastructure, look it up in `.nomark/resources.json` first. Never hardcode client portal URLs from memory — they change.

---

## Phase 2: Subcommand dispatch

### `/browser open <url>`

```bash
agent-browser open "$URL"
```

Returns a session ID. Subsequent commands operate on the active session unless `--session <id>` is passed.

**Auth-required URLs:** If the URL requires login, follow with the credentials flow (Phase 4). Never embed credentials in the URL.

### `/browser snapshot`

```bash
agent-browser snapshot -i
```

Returns the accessibility tree with refs. Each interactive element gets `@e1`, `@e2`, etc. Token cost ~200–400 (vs 3000–5000 for full DOM). Use this output to choose what to click or type into.

For machine-readable output (when scripting):
```bash
agent-browser snapshot --json
```

### `/browser click <ref>`

```bash
agent-browser click "$REF"   # e.g. @e3
```

Refs are session-scoped — they're invalidated by navigation. Always re-snapshot after a click that changes the page.

### `/browser type <ref> "<text>"`

```bash
agent-browser type "$REF" "$TEXT"
```

For passwords or other secrets: read from environment, never inline.
```bash
agent-browser type "@e5" "$CLIENT_PORTAL_PASSWORD"
```

### `/browser screenshot <path>`

```bash
agent-browser screenshot "$PATH"
```

Use full-page mode where possible:
```bash
agent-browser screenshot --full-page "$PATH"
```

Save under `.browser/screenshots/{date}/` by default — never to repo root.

### `/browser close`

```bash
agent-browser close
```

Closes the active session. Run this at the end of every task — leaked sessions consume memory.

---

## Phase 3: `/browser do "<task>"` — high-level task execution

The free-form task interface. The agent plans and executes. Use when the owner gives a verbal instruction rather than a script.

### Pattern

```
/browser do "log into example.com with $CLIENT_USER and download the latest invoice as PDF"
```

### Execution loop

1. **Parse intent** — what page, what action, what success looks like.
2. **Resolve URL** — check `.nomark/resources.json` first.
3. **Open** — `agent-browser open <url>`.
4. **Snapshot** — read the accessibility tree.
5. **Decide** — pick the next action based on the tree.
6. **Act** — `click`, `type`, or `screenshot`.
7. **Re-snapshot** — confirm the action took effect.
8. **Loop** until success criterion met or step limit (default: 30 steps) hit.
9. **Report** — what was done, evidence (screenshot path, downloaded file path, extracted data).
10. **Close** — `agent-browser close`.

### Step-by-step rules (CHARTER Article II applies)

- **Re-snapshot after every navigation.** Refs are not stable across page loads.
- **Verify, don't assume.** After clicking submit, re-snapshot and check for the success state — never claim "submitted" without evidence.
- **Stop on stuck.** 2 failed attempts at the same action → stop and report. Don't loop blindly.
- **No fake data.** If extraction fails, report that — never fabricate values.
- **Close the session.** Even on failure.

### Step limit

Default 30 actions per task. If the task hasn't completed by then, stop, screenshot the current state, report what's left, and exit. Resuming is cheaper than running away.

---

## Phase 4: Authenticated flows

Owner tasks frequently require login. Pattern:

1. **Open the login page.**
2. **Read credentials from environment.** Never hardcode, never commit. The resource graph (`.nomark/resources.json`) names the env var; the value lives in `.env.local` or the OS keychain.
3. **Type and submit.**
4. **Verify auth state.** Look for the post-login landmark (e.g., a heading like "Dashboard", a sign-out link, an authenticated nav).
5. **Persist the session.** agent-browser supports isolated browser instances with separate auth — keep the session open across multiple tasks, close at end.

### Example: O365 client portal

```bash
PORTAL_URL=$(jq -r '.resources["client_acme_o365_portal"].value' .nomark/resources.json)

agent-browser open "$PORTAL_URL"
agent-browser snapshot -i

# Identify email field from snapshot — replace @eX with actual ref shown
agent-browser type "@e2" "$ACME_O365_USER"
agent-browser click "@e3"   # Next button

agent-browser snapshot -i
agent-browser type "@e2" "$ACME_O365_PASSWORD"
agent-browser click "@e3"   # Sign in

agent-browser snapshot -i | grep -q "Dashboard" || {
  echo "Login failed — Dashboard not visible after sign-in"
  agent-browser screenshot ".browser/screenshots/login-failure-$(date +%s).png"
  agent-browser close
  exit 1
}
```

### Multi-factor auth (MFA)

If the portal requires MFA via email/SMS, the session must pause and ask the owner for the code. Never store MFA codes — they expire fast and storage defeats the purpose. The session reads the code from the owner via `AskUserQuestion`, types it, continues.

---

## Phase 5: Output and artifacts

Every `/browser do` task produces:

| Artifact | Path |
|----------|------|
| Action log | `.browser/logs/{task-slug}-{timestamp}.log` |
| Screenshots | `.browser/screenshots/{task-slug}/` |
| Downloaded files | `.browser/downloads/{task-slug}/` |
| Extracted data | `.browser/data/{task-slug}.json` |

The action log includes every command sent, every snapshot summary, every decision rationale. This is the audit trail — required by CHARTER Article II for any owner-facing task.

Add `.browser/` to `.gitignore` unless the owner explicitly wants artifacts versioned (e.g., compliance evidence).

---

## Phase 6: Reporting back

After the task completes, report:

```
## Browser task complete

**Task:** "log into example.com and download the latest invoice"
**Steps:** 7 actions
**Duration:** 32s
**Result:** SUCCESS

### Artifacts
- Screenshot of dashboard: .browser/screenshots/invoice-fetch/dashboard.png
- Downloaded invoice: .browser/downloads/invoice-fetch/invoice-2026-04-12.pdf
- Action log: .browser/logs/invoice-fetch-1715342100.log

### What I did
1. Opened example.com/login
2. Typed username + password from $EXAMPLE_USER / $EXAMPLE_PASSWORD
3. Verified Dashboard heading visible
4. Clicked "Invoices" nav link
5. Clicked the most recent invoice row
6. Clicked "Download PDF"
7. Confirmed download to .browser/downloads/...
```

If FAILED:

```
## Browser task failed

**Task:** "..."
**Failed at:** Step 4 (clicking @e7 — element not found after navigation)
**Last successful step:** Step 3 (verified Dashboard visible)

### Evidence
- Screenshot of failure state: .browser/screenshots/invoice-fetch/step-4-failure.png
- Action log: .browser/logs/invoice-fetch-1715342100.log

### Hypothesis
Page layout may have changed since last successful run. Re-run to refresh refs, or update the task instructions.
```

---

## Relationship to /uat run

Both this skill and `/uat run` ultimately invoke `agent-browser` against a Chrome session. The split:

| Concern | `/browser` | `/uat run` |
|---------|------------|------------|
| Goal | Complete a real-world task for the owner | Verify code under development passes acceptance |
| Determinism | Best-effort, agent plans on the fly | Deterministic — pre-written test scripts |
| Output | Owner-facing artifacts (downloaded file, extracted data) | Test results JSON, defect tracking |
| Failure mode | Stop and report | Mark test failed, continue suite |
| Frequency | On-demand, owner-triggered | Scheduled (CI, nightly), gate on every PR |

Use `/browser` for "I need this thing done in a UI right now." Use `/uat run` for "make sure the code I just wrote still works."

---

## Rules

- **Authorization required for client systems.** Before touching a client's portal, confirm the owner has authorized the session for that system. Log the authorization in the action log.
- **No credential leakage.** Credentials only via env vars, never in arguments, never in logs, never in commit messages. Pre-existing hooks already redact `*_PASSWORD`, `*_TOKEN`, `*_KEY` patterns.
- **Resource graph first.** Any client URL → check `.nomark/resources.json`. Add new clients to the graph before using them.
- **Audit trail mandatory.** Every owner-facing browser task writes a complete action log. CHARTER Article II — no fabrication, no false completion.
- **Close sessions.** Always close at end. Long-lived sessions become security risks (cookies, auth state).
- **Never act on unverified state.** If a snapshot returns unexpected content (login wall when expecting dashboard, error page when expecting form), stop and report — don't push through.
- **Owner over speed.** If a step is ambiguous, ask the owner. Better to pause for a question than to do the wrong thing in their account.
- **No background sessions for owner work.** `/browser do` runs foreground. Background only for `/uat run` deterministic suites where failure modes are bounded.
