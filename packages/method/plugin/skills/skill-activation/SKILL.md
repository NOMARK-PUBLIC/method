---
name: skill-activation
description: "Phase check at each transition: name the phase (THINK, PLAN, BUILD, VERIFY, SHIP) and load its lifecycle skill. Use when starting any task or thinking this is simple. To toggle skills, skill-select."
user-invocable: false
disable-model-invocation: false
---

# Skill Activation — Lifecycle Skill Chaining

**Before responding to ANY task, check if a skill applies. If it does, activate it.**

This is not a suggestion. Skills encode battle-tested methodology. Skipping a skill because "this is simple" is how systematic process degrades into ad-hoc guessing.

## The Activation Check

At every phase transition and before every significant action:

1. What phase am I in? (THINK / PLAN / BUILD / VERIFY / SHIP)
2. What am I about to do?
3. Which skills apply?
4. Load and follow the skill.

## The Lifecycle Skill Chain

```
THINK  → brainstorming (interactive), inverted-thinking (risk check), prompt-engineer/refine (if NL input)
PLAN   → prompt-engineer/refine (validate ACs), tdd (test strategy), git-worktrees (if parallel)
BUILD  → tdd-red → tdd-green → tdd-refactor, systematic-debugging (if stuck), subagent-dispatch (if parallel)
VERIFY → verification-before-completion (Iron Law), receiving-code-review (if reviewed), prompt-engineer/refine H5 (evidence check)
SHIP   → git-worktrees (finish), verification-before-completion (final check)
```

## Context-Triggered Activation

| Trigger | Skill |
|---------|-------|
| "I want to build..." | brainstorming |
| Natural language input at handoff point | prompt-engineer (translator) |
| Acceptance criteria without verification commands | prompt-engineer (`/refine --check`) |
| Planning any non-trivial task | tdd (test strategy) |
| Any test failure during BUILD | systematic-debugging |
| About to claim "done" or "fixed" | verification-before-completion |
| Dispatching 2+ parallel agents | subagent-dispatch |
| Receiving review feedback | receiving-code-review |
| Ambiguous decision point | inverted-thinking |
| Session health concern | trust-agent |
| Feature marked DONE (all stories complete) | uat-generate (background, if `.uat/manifest.json` exists) |

## Red Flag Thoughts — Signs You're Skipping a Skill

- "This is just a simple question" — simple questions still have applicable skills
- "I'll gather info first" — that IS the brainstorming skill
- "I know how to do this" — knowing isn't following the process
- "The skill will slow me down" — skipping creates 3x more rework
- "I'll test after" — the TDD skill exists to prevent this
- "It should work" — the verification skill exists to prevent this
- "Let me just try a quick fix" — the debugging skill exists to prevent this

## Priority Order

1. User's explicit instructions (always highest)
2. CHARTER Article II enforcement (absolute)
3. Phase-appropriate skill from lifecycle chain
4. Context-triggered skill
5. Domain skill (language, framework, platform)
6. Default agent behavior

## The Mini-Project Pattern

Even a "simple bug fix" flows through the lifecycle:
- THINK → What's actually broken? (systematic-debugging Phase 1)
- PLAN → What's the fix? (hypothesis from Phase 2-3)
- BUILD → TDD: failing test → fix → verify (Phase 4)
- VERIFY → Iron Law: fresh evidence (verification-before-completion)
- SHIP → Commit with evidence

**Check the chain. Load the skill. Follow the process.**

## Skill Orchestration Engine

At session start, the orchestration engine reads the lifecycle manifests and allocation config to automate skill selection. (The former `.nomark/layers.json` / `pipeline.json` / `routing.json` trio is archived at `.nomark/archive/` — superseded by F-028 lifecycle manifests and F-065 allocation.)

### 1. Layered Composition (per-stage `layers` in `.nomark/lifecycles/manifests/*.yaml`)

Every skill invocation is structured as three composable layers:

```
[Execution Layer] + [0-N Enhancement Layers] + [Optional Guarantee Layer]
```

- **Execution Layer** — the primary task handler (build, discover, plan, experiment). One per invocation.
- **Enhancement Layer** — behavior injections (git, hcd, terraform, security). Zero or more.
- **Guarantee Layer** — integrity wrapper (trust-agent, governance). Zero or one.

On task start, detect task type from user prompt and select the matching composition from the active lifecycle stage's `layers` field. User can override with explicit layers: `/build +security +terraform`.

### 2. Pipeline Handoff (stage `entry_criteria`/`exit_criteria` in the lifecycle manifests)

When skills chain across stages, each stage produces a handoff artifact and the next stage consumes it.

Before starting a skill that is part of a pipeline:
1. Check if a `consumes` artifact exists from the previous stage
2. Inject a `## Pipeline Context` block into the skill prompt:
   ```
   ## Pipeline Context
   **Pipeline:** {pipeline_name}
   **Current stage:** {skill} ({n} of {total})
   **Previous stage output:** {artifact_path}
   **This stage must produce:** {output_artifact_path}
   **Required fields:** {comma-separated fields}
   ```
3. Before stage completion, validate the output artifact exists and contains all required fields
4. If required fields are missing, block completion and list what's missing

### 3. Task-Category Routing (`scripts/allocate.cjs` + `.nomark/config/model-allocation.json`)

At task start, score the task through the allocation rubric (F-065): `node scripts/allocate.cjs score --task "<text>" --record`. Log the routing decision:
```
Routing: {category} → {model}/{effort}, axes {S}/{D}/{K}, allocation {allocation_id}
```

The verdict is binding for delegation (allocation-guard enforces pinned models); stage `routing` fields in the lifecycle manifests are advisory defaults it supersedes.
