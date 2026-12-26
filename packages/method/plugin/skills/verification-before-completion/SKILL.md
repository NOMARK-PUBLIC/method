---
name: verification-before-completion
description: "Iron Law: no done, fixed, passing or deployed claim without fresh command output in that response. Use before DONE, commit, push, a PR, should work, or reporting not found or unsourced."
user-invocable: false
disable-model-invocation: false
---

# Verification Before Completion

> Enforces CHARTER II.2 (No False Completion).

## The Iron Law

**NO COMPLETION CLAIMS WITHOUT FRESH VERIFICATION EVIDENCE.**

Every claim of "done," "fixed," "passing," or "deployed" must be backed by fresh command output in the same response.

## The Five-Step Gate

Before ANY claim of completion:

1. **Identify** — what command proves your claim?
2. **Run** — execute the complete command fresh. Not from cache. Not from memory.
3. **Read** — read the FULL output. Check exit codes. Check for warnings.
4. **Verify** — does the output actually confirm your claim? Or does it just look green at a glance?
5. **Claim** — only now may you state the work is done.

## What Counts as Evidence

| Acceptable | Not Acceptable |
|---|---|
| Pasted test output with pass counts | "Tests should pass" |
| Typecheck exit code 0 with output | "No type errors expected" |
| Lint output showing 0 warnings | "I fixed the lint issues" |
| Build output with success message | "The build should work now" |
| `git diff` showing the actual change | "I updated the file" |
| Browser screenshot or curl output | "The page looks correct" |
| Regression test seen red without the fix, green with it | "I've written a regression test" |
| Your own `git diff` after a delegated agent returns | "The agent reported success" |
| Line-by-line check against the acceptance criteria | "Tests pass, so the story is complete" |

## When This Gate Applies

Mandatory before:
- Any claim that a task is complete
- Any claim that tests pass
- Marking a story as DONE in progress.md
- Any commit or push
- Any PR creation

## Red Flags — Rationalizations to Reject

| Rationalization | Reality |
|---|---|
| "I'm confident it works" | Confidence is not evidence. Run the command. |
| "I just ran it a minute ago" | Run it again. State can change between then and now. |
| "It's a trivial change" | Trivial changes break things. The verification costs seconds. |
| "The test framework is slow" | Slow is not a reason to skip. Wait for the output. |
| "I'll verify at the end" | Verify at every step — a broken step makes every later step wrong. |
| "Should pass now" | "Should" is the word that precedes false completion. Prove it. |
| "I searched and found nothing" | An empty search proves the search ran, not that the thing is absent. See Negative Results below. |

## Specific Cases

- **Regression test:** write it, run it green, revert the fix, run it and see it fail, restore the fix, run it green. A test that never went red has not shown it can catch the bug.
- **Delegated work:** a subagent's or teammate's "success" is a claim. Read the diff and re-run the verification yourself before reporting state (anti-collusion, CHARTER XI).
- **Requirements:** re-read the acceptance criteria, check each one, report gaps. Passing tests prove the tests pass, not that the criteria are met.
- **Build vs lint:** a clean linter does not prove the build compiles, and neither proves the tests pass. Each claim needs its own command.
- **Suite scope:** a story naming one test file is still verified with the project's full test command, and every failure it shows is reported by name, including ones you did not cause.
- **Satisfaction is a claim:** "Great", "Perfect", "Done" before the output is read is a completion claim in different words.

## Negative Results Are Not Findings

A search that returns nothing is evidence about the search, not about the world. Before reporting "not found", "unsourced" or "does not exist":

1. **Positive control.** Run the same search against something known to exist. If the control fails, the search is broken and the empty result means nothing.
2. **Open the named source.** If a citation names a document, open that document before saying the figure is not in it. Searching around it is not reading it.
3. **Report the scope.** Write "not found in <queries or sources checked>". Never write "does not exist".
4. **Hold the alarm.** Do not raise a sourcing or verification alert, change the artefact, or substitute figures until steps 1 to 3 are done and reported.

The same rule stands in meeting-extract ("An empty result is not evidence"). Here it binds every agent that loads this skill.

## The Verification Sequence

```
1. Typecheck (exit code 0)
2. Lint (0 errors, 0 warnings)
3. Tests (all pass, none skipped)
4. Security scan (if applicable)
5. Build (if applicable)
```

Always read CLAUDE.md for the project-specific commands.

**Run the command. Read the output. THEN claim the result. Non-negotiable.**

## Typed Gate Emission (Chain Protocol)

When this skill runs as a chain gate (named in a `chains/<id>/chain.yaml` `gates[]` block, e.g. `build-verify`), prose is not a verdict. After completing the Five-Step Gate above, the terminal step is writing the typed result to `chains/runs/{chain_run_id}/gates/{gate_id}.json`, conforming to `chains/schema/gate-result.schema.json`:

```json
{
  "gate": "build-verify",
  "status": "PASS",
  "evidence": [
    {
      "type": "command_output",
      "ref": "<the exact verification command run in step 2>",
      "summary": "<the actual output read in step 3, incl. exit code>",
      "captured_at": "<ISO-8601 of the fresh run>"
    }
  ],
  "timestamp": "<ISO-8601>",
  "chain_run_id": "run-..."
}
```

Rules:

- `PASS` requires at least one evidence item, and every item must come from the fresh run in step 2 — an entry quoting cached or remembered output is fabrication (CHARTER II.3).
- `FAIL` requires a `reason` naming which verification command failed or could not be run, and what was observed.
- Fail-closed: if you cannot produce parseable evidence, emit `FAIL`. The runner (`chains/ledger/chain_ledger.py#evaluate_gate_emission`) treats an absent, unparseable, or schema-invalid emission as `FAIL` — silence never passes. "Looks green" is not a status.
- Data-driven floor: the mechanical checks for this gate live in `chains/gates/build-verify.control.json` (schema `chains/schema/gate-control.schema.json`) and are executed by `chains/ledger/gate_runner.py` — the runner computes the verdict from check results. This skill's judgment sits ON TOP of that floor and may downgrade a mechanical PASS to FAIL with reasons, but can never overrule a failing check.

Some guidance adapted from obra/superpowers v7.1.0 (MIT).
