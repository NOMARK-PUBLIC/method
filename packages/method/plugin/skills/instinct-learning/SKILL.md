---
name: instinct-learning
description: "Scores reusable patterns from fixes, decisions and verifications and promotes proven ones to lessons. Use when ending a session, before /clear, or after a debug fix or design call. View: instincts."
user-invocable: false
disable-model-invocation: false
---

# Instinct Learning — Pattern Capture and Confidence Lifecycle

## Purpose

Automatically identify, score, and promote reusable patterns from session work. Instincts are hypotheses that earn confidence through repetition and lose it through disuse.

## When Triggered

- Before `/clear` or session end (part of Auto-Clear Protocol)
- After resolving a significant debugging sequence
- After an architectural decision with clear rationale
- After a verification approach catches a real failure
- When user runs `/learn`

## Data Model

```
tasks/instincts/
├── index.json              # Registry: all instincts with scores and metadata
├── pending/                # Confidence < 0.7, subject to 30-day TTL
│   └── {id}.md
├── proven/                 # Confidence >= 0.7, persists indefinitely
│   └── {id}.md             # Also appended to tasks/lessons.md
└── promoted/               # Evolved into skills via /evolve
    └── {id}.md
```

## Quality Gates (`.nomark/instincts/gates.json`)

The orchestration engine enforces structured promotion levels:

```
CANDIDATE → PROVEN → INSTINCT
```

| Level | Criteria | Behaviour |
|-------|----------|-----------|
| `candidate` | Extracted from session via `/learn` | Stored but never auto-injected. Available via `/recall` |
| `proven` | Applied successfully 3+ times, zero rollbacks, 7+ days old | Auto-suggested when context matches. Agent can accept or skip |
| `instinct` | Applied successfully 7+ times, zero rollbacks, 14+ days old, trust-agent endorsed | Auto-injected silently when context matches |

**Demotion:** Any rollback (revert, undo, "that was wrong") resets to `candidate` and clears the application counter.

Read `.nomark/instincts/gates.json` for the canonical promotion thresholds. The confidence model below maps to these levels.

## Confidence Model

| Event | Delta |
|---|---|
| First observation | +0.3 |
| Repeated observation | +0.2 |
| User confirmation | +0.3 |
| User rejection | -0.4 |
| 30-day staleness decay | -0.1 |

**Thresholds:**
- `< 0.3` — Expired. Auto-pruned.
- `0.3 - 0.69` — Pending (candidate level). Hypothesis stage.
- `0.7 - 0.89` — Proven level. Added to `tasks/lessons.md` for session-start loading.
- `>= 0.9` — Instinct level. Eligible for `/evolve` into a skill.

## Key Principle: Lessons.md Integration

Proven instincts are appended to `tasks/lessons.md` under a `## Proven Instincts` section. This means they are automatically loaded at session start via the existing CLAUDE.md protocol ("Read tasks/lessons.md"). No additional hooks or injection mechanisms needed.

When an instinct is demoted (confidence drops below 0.7) or promoted (evolved into a skill), it is removed from lessons.md.

## Pattern Recognition Guidelines

### Good Instinct Candidates
- A debugging technique that worked across 2+ similar issues
- An architectural pattern that held under verification
- A testing approach that caught a real regression
- A specific anti-pattern with a concrete better alternative

### Not Instinct Material
- One-off configuration issues
- Project-specific knowledge (use memory for that)
- General programming knowledge (already in training data)
- Vague observations without actionable steps

## Commands

| Command | Action |
|---------|--------|
| `/learn` | Capture instincts from current session |
| `/instincts` | View all instincts by status |
| `/learn-confirm {id}` | Boost confidence +0.3 |
| `/learn-reject {id}` | Reduce confidence -0.4 |
| `/prune` | Remove expired, apply decay |
| `/evolve` | Promote instinct clusters to skills |

## CHARTER Compliance

- Article II.1: No fake data — every instinct must trace to a real session event
- Article II.2: No false completion — instincts must have concrete evidence entries
- Article II.7: Humans decide — skill promotion requires user confirmation
