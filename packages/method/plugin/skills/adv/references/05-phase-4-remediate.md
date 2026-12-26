# Phase 4: Remediate

**Goal:** Convert failures into actionable stories for `/build`.

### Process

1. **Collect failures:** all FAIL and DEGRADED verdicts from report
2. **Classify priority** using CHARTER order:
   - **P0 — Security:** criterion relates to auth, secrets, access control, data integrity
   - **P1 — Architecture:** criterion relates to structure, patterns, missing components
   - **P2 — Health:** criterion relates to tests, coverage, dependencies
   - **P3 — Cosmetic:** criterion relates to docs, naming, display
3. **Generate stories** in NOMARK format:

```markdown
### ADV-REM-001: Fix [specific thing] — [Feature] [Criterion ID]
- **Status:** TODO
- **Priority:** P0 | P1 | P2 | P3
- **Source:** .adv/report.md — [criterion ID]
- **Feature:** [Feature ID] — [Feature name]
- **Criterion:** "[criterion text]"
- **Expected:** [what should happen based on criterion]
- **Actual:** [what the evidence shows happened]
- **Evidence:** [path to evidence file]
- **Goal:** [One sentence — what's true when this is done]
- **Done when:** Re-run `/adv run` and criterion [ID] verdicts PASS
- **Files:** [files likely involved based on criterion]
```

4. **Group if related:** multiple failing criteria in the same Feature/area → single story if still atomic
5. **Phase if large:** >20 stories splits into phases (P0+P1 first)

### Output: `.adv/remediation-prd.md`

```markdown
# ADV Remediation Plan — [YYYY-MM-DD]

## Summary
- **Total stories:** [count]
- **P0 (security):** [count]
- **P1 (architecture):** [count]
- **P2 (health):** [count]
- **P3 (cosmetic):** [count]
- **Source:** .adv/report.json ([date])

## Stories

### ADV-REM-001: ...
[story format as above]
```

### Loading into progress.md

After user approves:
1. Read current `progress.md`
2. Add remediation stories (Phase 1 first if phased)
3. Stories are ready for `/build`

---

---

Reference for the `adv` skill.
