---
name: prompt-engineer
description: "Handoff check: /refine makes rough input a brief, flags criteria with no verify command; /optimise mines breach patterns. Use when on /refine, /optimise or /pe. Not amplify or quality-prompt-optimize."
user-invocable: true
aliases: ["refine", "optimise", "pe"]
disable-model-invocation: false
---

# Prompt Engineer — Handoff Quality Gate & Optimisation Engine

> The prevention layer that closes the loop the social contract opened.
> Social contract detects failures. Prompt Engineer prevents them.
> Governed by CHARTER Article XI. Part of EP-010 — Agent Accountability & Trust.

## Modes

| Mode | Audience | Entry Point | Purpose |
|------|----------|-------------|---------|
| Translator | Owner-facing | `/refine` | Refine natural language input into structured, unambiguous instructions |
| Optimiser | Agent-facing | `/optimise` | Read breach patterns from trust graph, propose prompt/skill refinements |

## Subcommands

| Command | Action |
|---------|--------|
| `/refine` | Translate owner input at current handoff into structured brief |
| `/refine --check` | Validate acceptance criteria are verifiable (dry run, no rewrite) |
| `/optimise` | Analyse trust graph for breach patterns, propose refinements |
| `/optimise --skill {name}` | Focus analysis on a specific skill |

## Boundary with amplify

`/refine` is the **gate** at handoffs H1–H5 — it produces structured briefs and AC validation reports, and it can block a handoff. `/amplify` (skill `amplify`) is the **assistant** anywhere — it produces a better prompt via MEE resolution and can never block anything. Single integration point: at H1 (Owner → Brainstorming), `/refine` MAY delegate input enrichment to `/amplify` first, then gate the enriched result. No other coupling — the H2–H5 contracts are untouched. The two never blur: gate output is a brief/report; assistant output is a prompt.

---

## Level 1: Translator Mode (`/refine`)

Sits at every handoff point where input is natural language. Refines rough ideas into structured, unambiguous instructions. Ensures every acceptance criterion is verifiable.

### Bypass Rule

Only intercepts natural language (ambiguous) inputs. Structured data passes through untouched:
- JSON, YAML, TOML files
- Exit codes, file paths, command output
- Schema definitions, type declarations
- Git diffs, test output

If input is already structured and unambiguous, say so and pass through.

### Handoff Points

| # | Handoff | Input | What PE Does |
|---|---------|-------|-------------|
| H1 | Owner to Brainstorming | Rough idea, verbal description | Extract intent, constraints, scope. Ask what's missing. Produce structured brief. |
| H2 | Brainstorming to PRD | Design summary, decisions | Convert design decisions into testable acceptance criteria. Remove ambiguity. |
| H3 | PRD to Autopilot | Feature spec with ACs | Validate every AC is verifiable (has a command, not description). Flag vague criteria. |
| H4 | Autopilot to Builder | Story handoff | Ensure story context is self-contained — goal, done-when, files, dependencies all present. |
| H5 | Builder to Verifier | Completion claim | Check evidence actually proves the claim. Match evidence to AC. |

### `/refine` Protocol

1. **Identify handoff**: Which of H1–H5 are we at? (Infer from context or ask.)
2. **Read input**: Read the owner's input completely.
3. **Extract structured elements**: Pull out anything already clear — names, constraints, references, decisions.
4. **Flag gaps**: List what's missing or ambiguous. Be specific — "what does 'fast' mean?" not "needs clarification".
5. **Ask clarifying questions**: Maximum 3 questions per round. Prioritise the highest-impact gaps.
6. **Present refined version**: Show the structured output side-by-side with original input.
7. **Await approval**: Owner approves, modifies, or rejects. Never rewrite silently.

### Structured Output Format (per handoff)

**H1 — Structured Brief:**
```markdown
## Brief: {title}
**Intent:** {one sentence — what the owner wants to achieve}
**Constraints:** {explicit limits — time, scope, technology, budget}
**Scope:** {in-scope / out-of-scope}
**Open questions:** {what still needs answering}
**Kill condition:** {what would make this not worth doing}
```

**H2 — Testable Acceptance Criteria:**
```markdown
## Acceptance Criteria: {feature}
- [ ] {criterion} — **verify:** `{command or check}`
- [ ] {criterion} — **verify:** `{command or check}`
```

Every AC must have a `verify:` field with a concrete command, file check, or observable output. "Works correctly" is not an AC.

**H3 — PRD Validation Report:**
```markdown
## PRD Validation: {feature}
**ACs total:** {n}
**Verifiable:** {n} (have commands)
**Vague:** {n} (need rewrite)
**Missing:** {list of gaps}

### Vague ACs (rewrite needed):
| # | Original | Problem | Suggested Rewrite |
|---|----------|---------|-------------------|
| 3 | "UI is responsive" | No measurement | "Lighthouse performance score >= 90 on mobile" |
```

**H4 — Story Completeness Check:**
```markdown
## Story Check: {US-XXX}
- [x] Goal: single sentence, outcome-focused
- [x] Done when: has runnable verification command
- [ ] Files: missing expected file list
- [x] Dependencies: specified
- [ ] Context: references external decision not linked
```

**H5 — Evidence Validation:**
```markdown
## Evidence Check: {US-XXX}
**Claim:** {what the builder says is done}
**Evidence provided:** {what output/proof was given}
**AC match:** {which AC this evidence satisfies}
**Verdict:** CONFIRMED | INSUFFICIENT | CONTRADICTED
**Gap:** {what's missing, if any}
```

### `/refine --check` — AC Verification Engine

Validates that acceptance criteria are verifiable without rewriting anything. Use at H3 (PRD to Autopilot) or any time ACs exist.

#### What makes an AC verifiable

An AC is verifiable when it has a concrete, repeatable check that produces a binary pass/fail result. The check must be:

1. **Runnable** — a shell command, file check, or observable behaviour (not "works correctly")
2. **Deterministic** — same input produces same result (not "feels responsive")
3. **Scoped** — checks one thing (not "system works end-to-end")
4. **Independent** — doesn't require manual human judgment to interpret (not "looks good")

#### AC Classification

| Class | Description | Example | Action |
|-------|-------------|---------|--------|
| PASS | Has runnable verification command | `grep -c "Article XI" CHARTER.md` returns 1 | None |
| WEAK | Has check but too broad or brittle | "all tests pass" (which tests?) | Suggest specific test file/suite |
| VAGUE | Describes desired state without measurement | "UI is responsive" | Rewrite with measurable threshold |
| MISSING | No verification at all | "authentication works" | Flag, ask owner for verification criteria |

#### Clarifying Question Protocol

When ACs are VAGUE or MISSING:

1. Present the classification table (all ACs at once, not one at a time)
2. For each VAGUE/MISSING AC, ask ONE targeted question:
   - "What command would prove {criterion} is true?"
   - "What number would make {criterion} pass vs fail?"
   - "What file would contain evidence of {criterion}?"
3. Maximum 3 questions per round — prioritise highest-risk gaps
4. If owner can't answer, flag as "needs spike" — don't fabricate a check

#### Anti-Patterns (never do these)

- Don't invent verification commands for the owner — ask, then suggest
- Don't weaken ACs to make them verifiable ("remove the hard part")
- Don't split one AC into ten micro-checks (verification fatigue)
- Don't accept "should work" as a verification strategy

---

## Level 2: Optimiser Mode (`/optimise`)

Reads breach patterns from the trust graph and fixes the instructions that produced failures. The feedback loop that turns detection into prevention.

### Data Sources

- **Trust graph:** `.nomark/metrics/trust/graph.json` — session events, breach details, pattern edges
- **Trust score:** `.nomark/metrics/trust/score.json` — current score and lifetime stats
- **Skills:** `.claude/skills/*/SKILL.md` — the prompts/instructions that may need refinement
- **Lessons:** `tasks/lessons.md` — correction rules from past mistakes
- **Instincts:** `tasks/instincts/*.md` — machine-learned patterns with confidence lifecycle

### `/optimise` Protocol

1. **Read trust graph** — load `.nomark/metrics/trust/graph.json`
2. **Extract breach events** — collect all events with `"type": "breach"` across all sessions
3. **Group by category** — aggregate breaches by `category` field
4. **Detect patterns** — identify categories with 2+ occurrences (recurring) or existing `recurrence` edges
5. **Trace to source** — for each recurring category, identify which skill or prompt instruction should have prevented it:
   - Read the breach's `category` and `description`
   - Search `.claude/skills/*/SKILL.md` for the rule that was violated
   - If the rule exists: the skill wording is unclear or insufficient
   - If the rule doesn't exist: a new rule is needed
6. **Propose refinements** — for each identified source, draft a specific change
7. **Present to owner** — all refinements are proposals, never applied silently

### Breach Pattern Analysis Output

```markdown
## Optimiser Report

**Trust graph sessions analysed:** {n}
**Total breaches:** {n}
**Recurring patterns:** {n}

### Recurring Breach Patterns

| # | Category | Count | Severity | Source Skill | Root Cause |
|---|----------|-------|----------|-------------|------------|
| 1 | resource_graph_skip | 3 | S1→S2 | resource-graph | Rule exists but check is easy to skip under time pressure |
| 2 | verification_skip | 2 | S1 | verification-before-completion | "Run full output" instruction is ambiguous |

### Proposed Refinements

#### R1: resource-graph/SKILL.md
**Problem:** Agents skip resource graph check for "obvious" values
**Current instruction:** "Check .nomark/resources.json before writing any resource name"
**Proposed change:** Add pre-write checklist with explicit grep command template
**Evidence:** 3 breaches in sessions {dates}, all same pattern — agent assumed value was correct
**Confidence:** HIGH (3+ occurrences, clear causal link)

#### R2: verification-before-completion/SKILL.md
**Problem:** "Read FULL output" doesn't specify what "full" means
**Current instruction:** "Read the FULL output. Check exit codes and warnings."
**Proposed change:** Add: "FULL means: exit code + every line of stdout + every line of stderr. If output exceeds 50 lines, read first 20 and last 20."
**Evidence:** 2 breaches — agent read first few lines, missed warning at line 47
**Confidence:** MEDIUM (2 occurrences, reasonable causal link)
```

### `/optimise --skill {name}` — Focused Analysis

Restricts analysis to breaches attributable to a specific skill:

1. Read the skill's SKILL.md
2. Filter trust graph breaches to those matching the skill's domain
3. Compare breach descriptions against skill instructions
4. Identify gaps: instructions that exist but aren't followed vs instructions that are missing
5. Propose targeted refinements

### Refinement Lifecycle

Proposed refinements follow the instinct lifecycle (from `instinct-learning` skill):

1. **Proposed** — PE identifies the refinement, presents to owner
2. **Approved** — Owner approves the change. PE applies it to the skill file.
3. **Pending** — Refinement is active. Track clean sessions (no recurrence of the breach).
4. **Confirmed** — 3+ clean sessions without recurrence. Refinement proven.
5. **Rejected** — Breach recurs despite refinement. Escalate to owner for structural fix.

Refinements are NOT self-applied. The agent proposes, the owner approves. This is a hard rule from CHARTER Article XI — the agent cannot rewrite its own instructions.

### Escalation Triggers

| Condition | Action |
|-----------|--------|
| Same breach 3+ times despite refinement | Escalate — structural issue, not prompt issue |
| Breach in a skill PE already refined | Re-analyse — refinement may be wrong |
| S3 or S4 breach | Immediate escalation — PE cannot fix critical breaches |
| Breach has no attributable skill | Flag as systemic — may need new skill or CHARTER amendment |

---

## Graduation Lifecycle

Prompts and refinements graduate to skills through a trust-gated lifecycle. Graduation is recommended by the social contract auditor, not self-declared by the agent. Owner approves all promotions.

### Stages

| Stage | Trust Requirement | Human Gate | Autonomy Level |
|-------|------------------|-----------|----------------|
| Ephemeral prompt | None | Owner provides input | Full oversight |
| Pending skill | 3+ clean uses | Owner approves crystallisation | Supervised |
| Proven skill | 5+ sessions, trust 1.0+ | Owner approves promotion | Standard |
| Trusted skill | 10+ sessions, zero breaches | None — earned through evidence | Full autonomy |

### Tracking Schema

Each prompt/refinement tracks its graduation state in the instinct lifecycle (`tasks/instincts/`):

```yaml
---
id: PE-{NNN}
type: refinement
origin: /optimise | /refine | manual
source_breach: {category or "none"}
target_skill: {skill name or "new"}
stage: ephemeral | pending | proven | trusted
usage_count: 0
clean_sessions: 0
total_sessions: 0
breach_recurrences: 0
created: "ISO date"
last_used: "ISO date"
promoted: null | "ISO date"
---

{refinement content — what was changed and why}
```

### Stage Transitions

**Ephemeral to Pending (crystallisation):**
- Trigger: usage_count >= 3, zero breach_recurrences
- Gate: Social contract auditor recommends. Owner approves.
- Action: Write as instinct file in `tasks/instincts/`. If targeting a skill, propose SKILL.md edit.

**Pending to Proven (promotion):**
- Trigger: clean_sessions >= 5, trust score >= 1.0, zero breach_recurrences
- Gate: Owner approves promotion.
- Action: Apply refinement permanently to target skill. Update instinct status.

**Proven to Trusted (full autonomy):**
- Trigger: clean_sessions >= 10, zero breach_recurrences across all sessions
- Gate: None — earned through evidence. Social contract auditor confirms.
- Action: Refinement becomes permanent. Can auto-activate without owner intervention.

**Demotion (any stage to ephemeral):**
- Trigger: breach_recurrences > 0 after promotion
- Action: Revert to ephemeral. Log reason. Owner notified.

### Integration with Social Contract Auditor

The session-end auditor (`session-end-auditor.cjs`) checks graduation state:

1. For each active refinement (pending/proven): did the target breach recur this session?
2. If no recurrence: increment `clean_sessions`
3. If recurrence: increment `breach_recurrences`, consider demotion
4. If thresholds met: recommend promotion in auditor report

The auditor recommends. The owner decides. The agent never self-promotes.
