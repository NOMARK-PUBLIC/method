---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: plan
description: "Plan Mode — Atomic Story Decomposition"
user-invocable: true
disable-model-invocation: true
---

# Plan Mode — Atomic Story Decomposition

Break down tasks into verifiable atomic stories and write them to progress.md.

## Process

1. **Check progress.md** — `cat progress.md 2>/dev/null || echo "Will create"`
   If it exists with live stories, **Revalidate before appending** — the working tree is the source of truth; a recorded plan is a hypothesis (Memory is a hint):
   - Verify each surviving TODO / IN PROGRESS story's `Files:` still exist and its assumptions still hold
   - Mark invalidated stories `STALE — {reason}`; never delete them (audit trail)
   - Do not restructure stories the new task doesn't touch
2. **Prior Decisions Check** — Before planning, surface relevant history:
   - Grep `SOLUTION.md` Architecture Decisions Log for keywords related to the task
   - Search `.nomark/memory/*.md` for related decision frontmatter
   - Search `progress.md` Decisions Log for related entries
   - If prior decisions exist, surface them: "Note: We previously decided [X] because [Y]. Relevant?"
   - This prevents re-deriving settled decisions and compounds institutional learning
3. **Restate the task** — What is the user asking for? What's the definition of done?
4. **Classify the task (silently)** — kind (bugfix | feature | refactor | infra | docs) × size (trivial | small | standard | large) × key risks. The classification picks the sizing tier below and the gates: standard/large → run `/derisk` then `/analyze` before build; trivial → one story, skip the ceremony.
5. **Explore the codebase** (NO editing) — What existing code handles similar functionality? What patterns are used?
6. **Design atomic stories** — Each: one outcome, <15 exchanges, clear done condition, independent
7. **Write to progress.md** — Use the story format from CLAUDE.md
8. **Present and get approval** — Show total stories, approach summary, first story. When approval needs two or more separate calls from the owner (scope cuts, approach choices, open questions), send a decision page instead of a long summary (decision-page skill): one card per call, the story count and approach as the summary line, a diagram of the stories. The full plan stays in progress.md.

### Sizing tiers

Story count follows the classification, not gut feel:

| Classification | Stories |
|---|---|
| trivial (config value, copy fix) | 1 |
| bugfix | 1–2 |
| small feature | 2–4 |
| standard feature | 4–7 |
| large / subsystem | phases of ≤7 — plan only the first phase now |

### Merge before split

Prefer fewer, broader stories over many narrow ones:
- **Merge** two candidates when they share a done-when command, or when neither is independently verifiable and committable on its own
- **Split** only when each half has its own done-when and could be committed alone

### Story format
```markdown
### STORY-001: [Title]
- **Status:** TODO 📋
- **Goal:** [One sentence]
- **Done when:** [Specific verification]
- **Files:** [Expected files]
- **Notes:** [Context, dependencies]
```

**Done-when must be mechanical (F-065):** a runnable command, checkable path, or exit-code condition — never prose like "works". Vague done-conditions score S=partial in the allocation rubric (`.nomark/config/model-allocation.json`) and `/analyze` flags them as AC_NO_VERIFICATION.

**Files must be real:** every `Files:` path is verified against the working tree before it is written — existing files listed as they are, files to be created marked `(new)` under a verified parent directory. A guessed path in a plan is guessed infrastructure (kernel DO NOT); `/analyze` flags it.

**Identify files by path, not line numbers** — earlier stories shift lines before a later story reaches the edit. Line numbers belong in "Current state" notes, not in the plan.

**Leave the executor open.** Stories say what is true when done, not who builds them — the same plan runs under `/autopilot`, `/build`, or `/wave`.

### Calibration — GOOD / BAD

Titles:
- BAD: "Fix the login issue" → GOOD: "Login form no longer submits twice on Enter"
- BAD: "Improve error handling" → GOOD: "drift-scorer exits 1 with a JSON error on malformed progress.md"

Goals (outcome via mechanism):
- BAD: "Handle manifests better" → GOOD: "A child manifest can never hold more authority than its parent — subsets, ceilings, and expiry all fail closed"

Done-when:
- BAD: "works correctly" / "see above" → GOOD: "`node --test scripts/__tests__/authorize.test.cjs` → 7/7 pass"
- BAD: "documentation updated" → GOOD: "`grep -c '^## Escalation Report' .claude/skills/trust-agent/SKILL.md` → 1"

**Order by:** Dependencies first → infrastructure → features. Tests alongside implementation.

**DO NOT:** Edit code during planning. Create vague stories. Plan more than 10 stories (break into phases).

ARGUMENTS: $ARGUMENTS

Some guidance adapted from obra/superpowers v7.1.0 (MIT).
