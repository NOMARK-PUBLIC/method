---
name: subagent-dispatch
description: "Parallel agent discipline: one scoped agent per independent domain, exact files, criteria, pinned model; lead re-runs each check. Use when 3+ independent tasks can run at once. Models: allocate."
user-invocable: false
disable-model-invocation: false
---

# Subagent Dispatch — Parallel Agent Discipline

## The Rule

**Dispatch one agent per independent problem domain. Let them work concurrently.**

## When to Deploy

- 3+ independent tasks with different root causes
- Multiple broken subsystems operating independently
- Each problem is understandable and verifiable in isolation
- No shared state between investigations

## When NOT to Deploy

- Failures are interconnected (fixing one may resolve others)
- Full system context needed for diagnosis
- Agents would compete for shared resources (same files, same config)
- Still in exploratory debugging — understand first, parallelize after
- Task requires sequential decision-making

## The Four-Step Pattern

### Step 1: Identify Independent Domains

Group work by affected area. Each domain must be:
- Self-contained — solvable without other domains
- Non-overlapping — no two agents touch the same files
- Verifiable — each has its own acceptance criteria

### Step 2: Create Focused Prompts

Each subagent receives a prompt that is:

```markdown
## Task
[One sentence: what to fix/build]

## Context
[The overall goal and any constraints that bind every agent (from the plan or PRD), then file paths, relevant code, error messages]

## Scope
[Exact files to modify. Nothing else.]

## Acceptance Criteria
[Specific, verifiable outcomes]

## Output Format
- Root cause (if debugging)
- Changes made (file:line)
- Verification evidence (command, exit status, log file path — not just the last output line)
- Deferred findings (anything noticed and not fixed)
```

**Rules:**
- Never inherit parent session context
- Include exact file paths and acceptance criteria
- Carry the plan's goal and global constraints into every prompt; an agent that sees only its slice misses requirements stated above it
- When the brief is cut from a plan, end it at the next plan-level heading — never include the plan author's notes on reviewing or handing off
- Require structured output
- "Fix all tests" fails. "Fix the 3 failures in `auth.test.ts`" succeeds.

### Step 3: Dispatch in Parallel

**Model allocation (F-065):** The tier table below is intuition; the authoritative pin
comes from the rubric. Before dispatching each agent (score per agent, not once per run), run
`node scripts/allocate.cjs score (--story <id> | --task "<one-line summary>") --record`
and pin the returned model+effort on the spawn — never spawn unpinned (the
allocation-guard hook enforces; `model:"inherit"` must be deliberate). After the
lead re-verifies the delegate's output, record
`node scripts/allocate.cjs outcome --allocation-id <id> --verified true|false`.
Rubric + catalog: `.nomark/config/model-allocation.json` (see `/allocate`).

If the working tree is on `main`/`master`, start a new branch before dispatching unless the owner said to commit there.

Launch all agents simultaneously, not sequentially. Use model tier matching:

| Task Complexity | Model |
|----------------|-------|
| Architecture decisions | Opus |
| Standard implementation | Sonnet |
| Mechanical/repetitive | Haiku |

### Step 4: Review and Integrate

After all agents complete:
1. **Anti-collusion re-verification (F-025):** Lead MUST independently re-run verification for each teammate's stories. Accepting teammate DONE without re-verification = S1 breach for lead. See social-contract Anti-Collusion Rules.
2. Check for file conflicts between agents
3. Run the full test suite (not just individual agent tests)
4. Review each agent's changes for consistency
5. Merge results, resolving any conflicts
6. Give any reviewer the full commit messages, not just subject lines — the why is in the body
7. Pass every agent's deferred findings back to the owner in full, and into the PR description when a PR follows; git history cannot recover them

## Anti-Patterns

| Anti-Pattern | Why It Fails |
|---|---|
| Dispatching before understanding | Agents solve the wrong problems |
| Overlapping file scopes | Merge conflicts and wasted work |
| Vague prompts ("fix everything") | Agents wander, produce inconsistent results |
| Using Opus for typo fixes | Token waste — match model to task |
| Sequential dispatch | Defeats the purpose of parallelization |

Some guidance adapted from obra/superpowers v7.1.0 (MIT).
