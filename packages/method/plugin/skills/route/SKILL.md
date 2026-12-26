---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: route
description: "Route — Command Router for NOMARK"
user-invocable: true
disable-model-invocation: true
---

# Route — Command Router for NOMARK

Analyze a task description and route to the right commands, skills, and agents.

## Usage

`/route {description}` — describe what you want to do in plain language.

ARGUMENTS: $ARGUMENTS

## Process

### 1. Classify Intent

| Intent | Signals |
|--------|---------|
| feature | "add", "create", "implement", "build", "new" |
| bugfix | "fix", "broken", "error", "crash", "doesn't work", "regression" |
| refactor | "refactor", "clean up", "simplify", "restructure", "rename" |
| research | "understand", "explore", "investigate", "how does", "why does" |
| review | "review", "check", "verify", "audit", "is this correct" |
| test | "test", "coverage", "spec", "assert", "TDD" |
| deploy | "deploy", "release", "ship", "push to prod" |
| learn | "learn", "pattern", "instinct", "what did we" |
| plan | "plan", "design", "architect", "roadmap", "strategy" |

### 2. Assess Scope

| Scope | Definition |
|-------|-----------|
| TRIVIAL | Single file change, < 5 minutes |
| SMALL | 1 story, 1-3 files, < 15 exchanges |
| MEDIUM | 2-5 stories, multiple files, needs a plan |
| LARGE | Full feature, needs PRD + stories |
| EPIC | Multiple features, needs SOLUTION.md update |

### 3. Route to Commands

Based on intent + scope, recommend a workflow:

**Feature (SMALL):**
```
1. /build          — execute directly as a single story
```

**Feature (MEDIUM):**
```
1. /think          — understand the problem space
2. /plan           — decompose into stories
3. /build          — execute story by story
4. /verify         — verify the feature
```

**Feature (LARGE/EPIC):**
```
1. /think          — deep analysis
2. /plan_feature   — create PRD with atomic stories
3. /plan_assessment — technical feasibility
4. /build          — execute per story
5. /eval define    — create eval suite
6. /eval ship      — ship decision
```

**Bugfix:**
```
1. /bugfix         — systematic debugging workflow
   (auto-activates systematic-debugging skill)
```

**Refactor:**
```
1. /think          — understand current state
2. /tdd-cycle      — refactor with test safety net
3. /verify         — confirm no regressions
```

**Research:**
```
1. /think          — structured analysis
   (loads contexts/research.md modal)
```

**Review:**
```
1. /verify         — verification protocol
2. /audit          — three-pass audit
   (loads contexts/review.md modal)
```

**Test:**
```
1. /tdd-red        — write failing tests
2. /tdd-green      — implement to pass
3. /tdd-refactor   — clean up
```

**Learn:**
```
1. /learn          — capture session instincts
2. /instincts      — view learned patterns
3. /memory search  — search past sessions
```

**Plan:**
```
1. /think          — brainstorm + invert
2. /plan_feature   — structured PRD
3. /board          — governance evaluation
```

### 4. Check for Missing Context

If 3+ of these are unknown, ask before routing:
- What project/feature is this for?
- What language/framework?
- Are there existing tests?
- What's the current state (new vs existing code)?
- Any constraints or deadlines?

### 5. Output

```
## Route: {intent} ({scope})

**Your task:** {user's description}

**Recommended workflow:**
1. {command} — {why}
2. {command} — {why}
...

**Relevant skills:** {auto-activated skills for this workflow}
**Estimated stories:** {N} (based on scope assessment)

Ready to start? Run the first command or adjust the plan.
```

## Rules

- Route, don't execute — this command recommends, the user decides
- Always show the reasoning behind scope assessment
- For LARGE/EPIC scope, recommend decomposition before execution
- If the description is too vague, ask one clarifying question (not five)
- Never skip `/think` for MEDIUM+ scope — planning prevents waste
