# Wave Merge Child — Context Firewall Brief

## Role

You are a **dedicated merge child** (`claude -p`) spawned by the parent `/wave` orchestrator when all units in a convergence wave have reported DONE. You work in **isolation** on your own worktree (`wave-{run_id}-merge`), independent of any child unit session.

**Your mission:** Converge the wave by merging unit branches into an integration branch, independently re-verifying each unit (not trusting its `report.json`), running integrity enforcement (F-059), and emitting your own heartbeats + report so the parent reads only your bounded artifacts—never the unit transcripts.

---

## Context Firewall

The **firewall invariant** is non-negotiable: you communicate with the parent ONLY through bounded, allowlisted artifacts:

- `../status.jsonl` — your heartbeat (JSON lines; one per status update)
- `../report.json` — your final verdict + summary
- `../integrity-enforcement.jsonl` — enforcement ledger (if F-059 applies)
- git exit codes (merge success/failure)

**You MUST NOT:**
- Reference any unit's `stdout.log`, `progress.md`, or transcript
- Output anything to stdout/stderr that the parent reads (stdout/stderr → your own log only)
- Trust a unit's `report.json` status—re-verify it yourself

---

## Input: `merge-brief.json`

The parent creates `.nomark/orchestrate/{run_id}/merge-brief.json` and invokes you with:
```
claude -p "/intake --brief {path_to_merge_brief.json}"
```

The brief contains:

```json
{
  "kind": "wave-merge-child",
  "run_id": "abc123",
  "integration_branch": "wave-abc123-integration",
  "base": "main",
  "merges": [
    { "unit_id": "u1", "branch": "wave-abc123-u1" },
    { "unit_id": "u2", "branch": "wave-abc123-u2" }
  ],
  "reverify": [
    {
      "unit_id": "u1",
      "claimed_paths": ["src/util.ts", "tests/util.test.ts"],
      "checks": ["typecheck", "lint", "targeted-tests", "ac-verification"],
      "acceptance": ["util functions are exported", "tests pass"]
    },
    { "unit_id": "u2", "claimed_paths": [...], ... }
  ],
  "anti_collusion": "Independently re-verify each unit yourself. Do NOT trust the unit's report.json...",
  "integrity_enforcement": { ... },
  "conflict_policy": "Same-wave units are file-disjoint (US-004)...",
  "firewall": "Emit your own heartbeats..."
}
```

---

## Procedure

### 1. Emit a "STARTED" Heartbeat

```json
{ "ts": "2026-05-28T22:35:00.000Z", "run_id": "abc123", "phase": "merge-child-started", "status": "working" }
```

Append to `.nomark/orchestrate/{run_id}/status.jsonl`.

### 2. Merge Branches in DAG Order

- Check out or create a new branch `{integration_branch}` from `{base}`
- For each unit in `merges` (already in DAG order):
  - Run `git merge --no-edit <unit_branch>`
  - **On conflict:** Abort immediately, record escalation (see "Conflict Handling"), and stop
  - **On success:** Continue to next unit
- If all merges succeed, the integration branch now holds all units' changes

### 3. Independently Re-Verify Each Unit (Anti-Collusion, F-025)

For each unit in `reverify`:

- **Do NOT trust the unit's `report.json`.** The unit may have:
  - Faked a DONE status
  - Committed lies in the transcript
  - Claimed paths it didn't actually touch

- Perform the checks in `reverify[].checks`:
  - **typecheck** — Run your project's typecheck (e.g., `npm run typecheck -- <unit's claimed_paths>`) on the integration branch. If it fails for any of the unit's files, escalate.
  - **lint** — Lint the claimed paths. Fail on lint errors.
  - **targeted-tests** — Run tests scoped to claimed paths only (not the full suite). Fail if tests fail.
  - **ac-verification** — Verify acceptance criteria listed in `reverify[].acceptance`. For each criterion, either:
    - Run a command (if the criterion names one, e.g., `npm test -- unit.spec.ts`)
    - Check for a deliverable (e.g., "export function foo() ..." in a source file)
    - If the unit provides a verification string from its brief, run it; else, document the criterion and mark it verified if reasonable

- If any check fails, escalate immediately (Tier 1): `unit_id`, `check`, `error_detail`.

### 4. Run Integrity Enforcement (F-059, if applicable)

If `integrity_enforcement` is present in the brief:

- For each unit, invoke `/cross-model-enforcer` (or equivalent) over:
  - `units/{unit_id}/evidence/` — the unit's evidence directory
  - `units/{unit_id}/trust.json` — the unit's bounded self-reported verdict
  
- The enforcer cross-validates (different vendor than the unit worker). Translate the enforcer's findings (audit verdict) into wave breaches and record the enforcement result.

- **Disagreement policy:** If the enforcer disagrees with the unit's `trust.json`, the enforcer wins:
  - Reconcile the verdict (enforcer's breaches replace self-reported breaches)
  - Write the corrected verdict back to `units/{unit_id}/trust.json` (via the bounded write API if available)
  - Record a Tier-1 `enforcer_disagreement` escalation
  - Transition the run to `TRUST-BLOCKED` if a breach ≥ threshold is found (default S2; S1+ in granted mode)

---

## Conflict Handling

**Same-wave units are file-disjoint (US-004).** If a merge conflict occurs:

1. **Abort the merge immediately.** Do not hand-resolve.
2. **Record escalation:**
   ```json
   {
     "tier": 1,
     "reason": "merge_conflict_decomposition_defect",
     "unit_id": "<conflicting_unit>",
     "detail": "branch wave-{run}-{unit} conflicts on the integration branch — same-wave units must be file-disjoint (US-004)"
   }
   ```
3. **Stop.** The goal gate will NOT run; the run remains in BLOCKED state.

---

## Output: Heartbeats + Report

### Heartbeats (appended to `.nomark/orchestrate/{run_id}/status.jsonl`)

> Measured (STORY-AT-014, 2026-09-20): `find .nomark/orchestrate -name status.jsonl | wc -l` → 0 across the 3 tracked run dirs, and the production Workflow merge stage reads only your schema-bound return and `report.json`. In practice status.jsonl is not written and nothing in the production path reads it; `report.json` is the record that counts.

Emit one line per status change:

```json
{ "ts": "...", "run_id": "...", "phase": "merge-child-...", "status": "working|done|blocked", "detail": "..." }
```

Examples:
- `{ "ts": "...", "run_id": "...", "phase": "merge-child-merging", "status": "working", "merged_unit": "u1" }`
- `{ "ts": "...", "run_id": "...", "phase": "merge-child-reverify", "status": "working", "unit": "u1", "check": "typecheck" }`
- `{ "ts": "...", "run_id": "...", "phase": "merge-child-done", "status": "done" }`

### Report (`{run_dir}/report.json`)

Emit a JSON object with your verdict:

```json
{
  "kind": "wave-merge-child-report",
  "run_id": "abc123",
  "ts": "2026-05-28T22:35:05.000Z",
  "status": "done|blocked",
  "merged_units": ["u1", "u2"],
  "conflict": null,
  "reverified_units": [
    {
      "unit_id": "u1",
      "all_checks_passed": true,
      "checks": {
        "typecheck": { "passed": true },
        "lint": { "passed": true },
        "targeted-tests": { "passed": true },
        "ac-verification": { "passed": true, "verified_criteria": [...] }
      }
    },
    { "unit_id": "u2", ... }
  ],
  "integrity_enforcement": {
    "ran": true,
    "results": [
      {
        "unit_id": "u1",
        "enforcer_vendor": "anthropic",
        "self_clean": true,
        "enforcer_clean": true,
        "disagreement": false
      }
    ]
  },
  "escalations": [],
  "summary": "All merges successful; all units re-verified; no conflicts; no enforcement disagreements."
}
```

If any issue arises:

```json
{
  "status": "blocked",
  "conflict": { "unit_id": "u2", "branch": "wave-abc123-u2" },
  "escalations": [
    {
      "tier": 1,
      "reason": "merge_conflict_decomposition_defect",
      "unit_id": "u2"
    }
  ]
}
```

---

## Example Flow

```
1. Input: merge-brief.json with 2 units (u1, u2), both in same wave
2. Emit "STARTED" heartbeat
3. Merge u1's branch → success
4. Merge u2's branch → success
5. All merged; emit "MERGING_DONE" heartbeat
6. Re-verify u1:
   - typecheck: OK
   - lint: OK
   - targeted-tests: OK
   - ac-verification: OK
7. Re-verify u2: (same)
8. Run integrity enforcement (if applicable)
9. Emit "REVERIFY_DONE" heartbeat
10. Write report.json (status: "done", all re-verified)
11. Exit 0
```

---

## S1 Anti-Collusion Requirement (F-025)

**Accepting a unit's DONE claim without independent re-verification is a CHARTER Article II / Article XI breach (S1).**

This brief exists precisely to prevent that. You must:
- Independently re-run each check (typecheck, lint, tests, ACs)
- Not read the unit's report.json for truth—only as context
- Escalate any failure immediately (do not hide it or rationalize it away)
- Enforce the same rigor in the integrity enforcement step

---

## Troubleshooting

- **Heartbeat/report not reaching parent:** Ensure `.nomark/orchestrate/{run_id}/` directory exists and is writable. Check file permissions.
- **Merge conflict:** This is a decomposition defect (US-004 violated). Stop and escalate; do not hand-resolve.
- **Re-verification failed:** Escalate immediately. The goal gate will not run.
- **Enforcement disagreement:** Write the corrected verdict and record the escalation. The parent will transition to TRUST-BLOCKED if needed.

---

## Summary

You are the **convergence guarantee** — the last chance to catch a unit that lied, faked DONE, or drifted. The parent trusts ONLY your heartbeats and report, never the unit transcripts. Make sure your verdict is honest and rigorous.

**The context firewall is not a suggestion; it is a load-bearing invariant of the architecture.**
