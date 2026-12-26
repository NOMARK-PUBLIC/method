---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: assess
description: "Assess — Technical Feasibility Analysis"
user-invocable: true
disable-model-invocation: true
---

# Assess — Technical Feasibility Analysis

Create a technical assessment before building. Identifies risks, dependencies, and implementation strategy.

## When to Use

- Before building a complex feature (3+ stories)
- When SOLUTION.md has open technical questions
- When a Feature touches multiple systems or has unclear dependencies
- After `/prd` and before `/build`

ARGUMENTS: $ARGUMENTS

## Process

### 1. Identify Scope

Read the PRD or Feature entry from SOLUTION.md. What's being assessed?

### 2. Analyze Technical Requirements

- What services/infrastructure are required?
- What integration points exist with other systems?
- What are the security and compliance requirements?
- What are the performance and scalability needs?

### 3. Risk Assessment

For each risk:

| Risk | Probability | Impact | Mitigation |
|------|------------|--------|------------|
| [Description] | High/Med/Low | High/Med/Low | [Specific steps] |

Categories: complexity, integration, security, performance, dependencies.

### 4. Dependencies

| Dependency | Status | Blocker? |
|-----------|--------|----------|
| [System/service] | Ready / Not ready | Yes/No — [what's needed] |

### 5. Implementation Strategy

Break into phases:
- Phase 1: Foundation (infrastructure, schemas)
- Phase 2: Core (main functionality)
- Phase 3: Integration (connecting systems)

### 6. Generate Assessment

Save to `docs/assessments/{feature-slug}-assessment.md`:

```markdown
# Technical Assessment: {Feature Name}

**Feature:** {F-XXX}
**Date:** {date}
**Complexity:** Low / Medium / High
**Risk Level:** Low / Medium / High

## Requirements
[What's needed technically]

## Risks
[Risk table]

## Dependencies
[Dependency table]

## Implementation Strategy
[Phased approach]

## Success Criteria
- [ ] [Specific, verifiable criterion]

## Recommendation
[Proceed / Proceed with caution / Block until [condition]]
```

## Integration

- Feeds into `/prd` — informs story breakdown and acceptance criteria
- References SOLUTION.md fixed specs — assessment must not contradict them
- CHARTER II.7 — if assessment reveals irreversible architectural decisions, escalate to owner
