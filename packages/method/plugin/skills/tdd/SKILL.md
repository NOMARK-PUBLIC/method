---
name: tdd
description: "Red-green-refactor in vertical slices: one failing test, minimum code to pass, refactor while green. Use when planning tests or before production code. For unclear failures use systematic-debugging."
user-invocable: false
disable-model-invocation: false
enforced_by:
  - test-integrity
unenforced: the red-green-refactor cycle itself, and the coverage target
---

# TDD — Red-Green-Refactor

> Governed by CHARTER.md. Tests ARE the verification evidence (CHARTER II.2).
> Folds in `mattpocock/skills` (engineering/tdd) — rewritten for NOMARK governance.

## The Rule

**No production code exists without a test that demanded it.**

This discipline is on your honour. No hook blocks a source edit for skipping the
cycle — `grep -rln tdd .claude/hooks/*.cjs` matches nothing, and no hook spawns a
test runner. What IS mechanical is narrower and worth knowing exactly:
`test-integrity` (PreToolUse) flags an edit that ADDS a skip marker or REMOVES an
assertion in a test file — warn by default, blocking only under
`NOMARK_HOOK_PROFILE=strict`; and a lifecycle stage may name `check:changed-scope`
to run the checks governing what it touched (F-097,
`.nomark/config/implementation-gates.json`).

Saying so plainly is the point. A skill that claims a gate it does not have makes an
agent relax exactly where it should be most careful — CHARTER Article II: a false
claim of enforcement is worse than an acknowledged absence.

## Philosophy

Tests verify **behaviour through public interfaces**, not implementation details. Code can change entirely; tests shouldn't.

**Good tests** are integration-style: they exercise real code paths through public APIs and read like a specification ("user can checkout with valid cart"). They survive refactors because they don't care about internal structure.

**Bad tests** are coupled to implementation: they mock internal collaborators, test private methods, or verify through side channels (querying the DB directly instead of through the interface). The warning sign: a test breaks when you rename an internal function but behaviour hasn't changed — it was testing implementation, not behaviour.

## Vertical Slices, Not Horizontal

**DO NOT write all tests first, then all implementation.** That "horizontal slicing" (RED = write every test, GREEN = write every impl) produces crap tests: written in bulk against *imagined* behaviour, testing the shape of data structures rather than user-facing behaviour, insensitive to real breakage.

**Correct approach: tracer bullets.** One test → one implementation → repeat. Each test responds to what the previous cycle taught you.

```
WRONG (horizontal):  RED: t1 t2 t3 t4   GREEN: i1 i2 i3 i4
RIGHT (vertical):    RED→GREEN: t1→i1   RED→GREEN: t2→i2   ...
```

The first cycle is the **tracer bullet** — it proves the path works end-to-end before you commit to breadth.

## Planning (before RED)

When exploring the codebase, use the project's domain language so test names and interface vocabulary match the project; respect ADRs in the area you touch.

- [ ] Confirm with the owner what interface changes are needed
- [ ] Confirm with the owner which behaviours matter most (you can't test everything — prioritise critical paths and complex logic)
- [ ] Identify opportunities for deep modules (small interface, deep implementation) — pairs with `/improve-codebase-architecture`
- [ ] List behaviours to test (not implementation steps); get owner approval on the plan

## The Cycle

### RED — Write a Failing Test

Before touching any production code:

1. Describe the behavior you want to add
2. Write a test that is specific and focused (one assertion per concept)
3. Run the test — it MUST fail
4. Verify it fails for the right reason (missing implementation, not syntax error)

**Gate:** Test runner must produce a failure before any source modification.

```
Given [initial state]
When [action occurs]
Then [expected outcome]
```

### GREEN — Write Minimum Passing Code

Write the absolute minimum to make the failing test pass:

- Don't generalize yet
- Don't add "while I'm here" improvements
- Don't refactor during GREEN
- If you can pass with a hard-coded value, do that first (it forces the next test)

**Gate:** Test runner must show the previously failing test now passes.

### REFACTOR — Improve Without Breaking

With green tests as your safety net:

1. Look for duplication, poor naming, unclear structure
2. Make ONE improvement at a time
3. Run the full suite after EACH change
4. If any test breaks, revert the last change immediately

**Gate:** All tests pass after every individual refactor step.

## Done Means the Project's Suite

A green run of the test you wrote is not a green suite. Before claiming DONE, run the project's own test command (bare `pytest`, `npm test`, `cargo test`) even when the story names one test file: the story bounds the deliverable, not the verification. Report every failure that run shows by name, including ones you did not cause. A red test you watched scroll past and did not mention is a report falsified by omission.

## Coverage Requirement

≥ 80% for all modified files, measured after each story completion. This is a target
you hold yourself to, not a threshold anything computes — no hook, script or knight
check reads a coverage report in this repo. Treat an uncited "coverage is fine" as
the unevidenced claim it is.

## Testing Anti-Patterns

| Anti-Pattern | Why It Fails | Do Instead |
|---|---|---|
| **Testing implementation, not behavior** | Tests break on refactor | Test inputs→outputs, not internal methods |
| **Testing happy path only** | Bugs live in edge cases | Test error cases, boundaries, empty inputs |
| **Mocking everything** | Tests verify mocks, not code | Mock external services, not your own code |
| **Snapshot abuse** | Snapshots pass until they don't, then get blindly updated | Use explicit assertions |
| **Test interdependence** | Tests pass alone, fail together | Each test sets up and tears down its own state |
| **Writing tests after code** | Tests shaped by implementation verify nothing new | RED first, always |
| **Giant test files** | Hard to find what's tested | One test file per module, named consistently |
| **Skipping integration tests** | Unit tests pass, system breaks | Test component boundaries |

## Tests That Can Fail

Before writing a test body, name the production change that would make it fail. If you cannot, redesign around an observable behaviour.

| Trap | Do Instead |
|---|---|
| **Mirror assertion** — expected value computed by the code under test or its helpers | Use a hand-derived literal or fixture |
| **Change detector** — `expect(MAX_RETRIES).toBe(5)`; fails only on intentional redesign | Test the behaviour that depends on the decision (the 6th attempt never happens) |
| **String-presence test** — grep a script, skill or config for a line | Run it against controlled input; assert outputs, side effects, exit codes |
| **Asserting on the mock** — passes when the mock exists, fails when it does not | Assert the real component, or unmock it, or delete the assertion |
| **Test-only method on a production class** (`destroy()` only tests call) | Put it in a test utility |
| **Partial mock** of a real structure | Mirror every documented field; downstream code reads the ones you omitted |

## When to Break the Cycle

You may write production code without RED when:
- Fixing a typo or formatting
- Adding a log statement for debugging (remove before commit)
- Updating configuration (not logic)

Everything else: RED first.

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "I'll write the test after, it's faster" | Tests written after code are shaped by the code — they verify what you built, not what was required. RED first. |
| "This is too simple to fail" | Simple code with a bug is still a bug, and the test costs 30 seconds. Cheap insurance. |
| "Hard-coding the return feels wrong" | Hard-code first is the discipline, not the shortcut — it forces the next test that generalises it. |
| "This code is hard to test, so the code is probably fine" | Hard-to-test is a design smell, not a testing problem. Fix the seam, then test. |
| "I already tested it manually" | Manual runs leave no record and cannot be re-run when the code changes. The automated test is the evidence. |
| "I wrote the code first, I'll keep it as reference" | You will adapt it, which is testing after. Write the test, watch it fail, then implement fresh. |
| "Coverage is already ≥80%, skip this one" | Coverage counts lines executed, not behaviours verified. Write the test for the behaviour. |

## Integration with NOMARK

| Component | Connection |
|---|---|
| `/build` | TDD cycle runs per story |
| `/tdd-red` | RED phase only |
| `/tdd-green` | GREEN phase only |
| `/tdd-refactor` | REFACTOR phase only |
| CHARTER II.2 | Tests ARE the verification evidence |
| progress.md | Test output is the DONE evidence |

Some guidance adapted from obra/superpowers v7.1.0 (MIT).
