---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: tdd-feature
description: "TDD-driven feature workflow: plan_feature, plan_assessment, team-build with verify loop"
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

<!-- @anti-hack-prompt:begin -->

Please implement <function_name> for me. Please write a high quality, general purpose solution. If the task is unreasonable or infeasible, or if any of the tests are incorrect, please tell me. Do not hard code any test cases. Please tell me if the problem is unreasonable instead of hard coding test cases!

This instruction is enforced by CHARTER Article II (No Fake Data, No False Completion, No Confabulation) and the Verification Protocol. "Should work" is not evidence. If the only path to a passing test is hard-coding, special-casing, or test-environment inspection, STOP and report the contradiction instead.

<!-- @anti-hack-prompt:end -->

# TDD Feature Workflow

Full TDD-driven feature delivery pipeline. Runs `plan_feature` → `plan_assessment` → `team-build` with a continuous `verify` loop after each build cycle.

## When to Use

- Delivering a new subsystem feature end-to-end
- You want TDD discipline enforced from planning through execution
- Feature spans multiple components and needs parallel team execution

**Don't use for:** Hotfixes, single-file changes, or exploratory spikes — use `/bugfix` or `/build` directly.

## The Pipeline

```
/plan_feature <subsystem>
      ↓
/plan_assessment <subsystem>
      ↓
/team-build                    ← parallel story execution
      ↓
/verify                        ← 5-layer verification
      ↓
[PASS] → /simplify → /commit → /pr
[FAIL] → fix → /verify again
```

## Process

### Phase 1: Feature PRD (`/plan_feature`)

1. Read `CLAUDE.md` and `tasks/lessons.md`
2. Read existing codebase patterns for the target subsystem
3. Break feature into atomic stories (each < 3 files, one context window)
4. Order stories: Schema → Infrastructure → Backend → Frontend → Tests
5. Output: `tasks/prd-{feature}.json` with all stories, acceptance criteria, and verification commands per story

**TDD requirement for each story:**
- Acceptance criteria MUST include the test command that proves the story works
- Story is not complete until test passes — `passes: false` until then

### Phase 2: Technical Assessment (`/plan_assessment`)

1. Analyze feature complexity, risks, and dependencies
2. Identify services, integration points, security boundaries
3. Flag security requirements relevant to each story
4. Output: `tasks/assessment-{feature}.md`

Assessment informs team-build by:
- Highlighting which stories need security-reviewer escalation
- Identifying sequential dependencies between stories
- Confirming acceptance criteria are testable

### Phase 3: Team Build with TDD (`/team-build`)

**Model allocation (F-065):** Before spawning each teammate (score per story, not once per run), run
`node scripts/allocate.cjs score (--story <id> | --task "<one-line summary>") --record`
and pin the returned model+effort on the spawn — never spawn unpinned (the
allocation-guard hook enforces; `model:"inherit"` must be deliberate). After the
lead re-verifies the teammate's output, record
`node scripts/allocate.cjs outcome --allocation-id <id> --verified true|false`.
Rubric + catalog: `.nomark/config/model-allocation.json` (see `/allocate`).

Each teammate follows Red-Green-Refactor discipline:

```
RED   → Write the failing test first (from acceptance criteria)
GREEN → Implement minimum code to pass the test
REFACTOR → Clean up without breaking tests
VERIFY → Run full layer check before marking passes: true
```

**Team NOMARK + TDD Protocol:**

Before starting each story:
1. Read `tasks/lessons.md` — follow ALL correction rules
2. Read `CLAUDE.md` — use project verification commands
3. Read `progress.md` Codebase Patterns section

For each story:
4. Write failing test(s) matching the acceptance criteria → confirm RED
5. Implement minimum code → confirm GREEN
6. Refactor → confirm tests still GREEN
7. Run project verification: `npm run test:unit && npm run type-check && npm run lint`
8. Only mark `passes: true` when ALL tests pass AND verification is GREEN

### Phase 4: Verify Loop

After `team-build` completes, run `/verify`:

**Pass criteria (all must be true):**
- [ ] Typecheck passes
- [ ] Lint passes
- [ ] Unit tests pass (≥ 80% coverage)
- [ ] Integration tests pass
- [ ] SIGIL risk score < 26
- [ ] No Claude Critical/High security findings
- [ ] Secrets detection CLEAN
- [ ] Browser verification passes (for UI stories)

**If any fail:**
```
1. Report specific failure + file + line
2. Do NOT commit
3. Fix issue
4. Re-run /verify
5. Loop until all pass
```

**If all pass:**
```
1. Run /simplify — remove accidental complexity
2. Run /verify again (simplify must not break anything)
3. Run /commit — conventional commit per story
4. Run /pr — PR with test evidence
```

## Story Template (TDD-ready)

```json
{
  "id": "US-001",
  "title": "Story title",
  "description": "As a <role>, I want <capability> so that <outcome>",
  "acceptanceCriteria": [
    "Unit test: npm run test:unit -- --testPathPattern=<story-file> passes",
    "Coverage: ≥ 80% for modified files",
    "TypeScript: npm run type-check exits 0",
    "Lint: npm run lint exits 0",
    "Integration: npm run test:integration passes for <endpoint>",
    "Security: SIGIL scan score < 26"
  ],
  "tddSteps": {
    "red": "Write test in tests/unit/<story>.test.ts — should fail",
    "green": "Implement minimum code in services/<service>/<file>.ts",
    "refactor": "Clean implementation, extract helpers if needed"
  },
  "files": ["services/<service>/<file>.ts", "tests/unit/<story>.test.ts"],
  "priority": 1,
  "passes": false
}
```

## Escalation During Build

| Discovery | Escalate To | Action |
|-----------|-------------|--------|
| Security concern | security-reviewer | Spawn as additional teammate |
| Architecture question | code-architect | Consult before continuing |
| Test flakiness > 5% | tdd-specialist | Diagnose and fix before marking passes |
| Coverage < 80% | qa-verifier | Add missing test cases |

## Stop Conditions

**All stories complete + verify PASS:**
```
→ Run /simplify
→ Run /verify (confirm simplify didn't break)
→ Run /commit
→ Run /pr
→ Output: "TDD FEATURE COMPLETE - X/Y stories, all verified"
```

**Stories blocked or verify FAIL:**
```
→ Output: "BLOCKED: <reason>"
→ Do NOT mark passes: true
→ Do NOT commit
→ Return to build loop
```

**Re-plan trigger:**
```
3+ stories blocked by same root cause
→ STOP. Return to /plan_feature. Re-plan with new knowledge.
```

## Rules

- NEVER mark `passes: true` without a passing test
- EVERY story needs a test written BEFORE implementation (RED first)
- EVERY teammate reads `lessons.md` FIRST
- Use project verification commands from `CLAUDE.md` — NOT hardcoded npm defaults
- `/verify` must pass before `/commit`
- `/simplify` must run before `/pr`
- Coverage must be ≥ 80% for all modified files


## State Contract (Resumable)

This workflow uses `.nomark/state/{workflow-name}.json` for pause/resume across sessions or `/clear`.

- **Write state** after each step completion
- **Read state** on resume to pick up where you left off
- **Delete state** on workflow completion (success or failure)
- Schema: `.nomark/state/schema.json`

State is opt-in. If the workflow completes in a single session without interruption, state files are still written for audit trail but cleaned up at the end.
