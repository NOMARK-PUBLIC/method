---
name: derisk
description: "Resolves ambiguity in a written spec, PRD or brief with markers and up to 5 questions. Use when about to decompose a spec into stories, or on derisk this, what's ambiguous here, clarify the spec."
user-invocable: true
disable-model-invocation: false
argument-hint: "[spec/PRD/brief to derisk]"
---

# Derisk — Spec & Brief Ambiguity Gate

> Governed by CHARTER.md. F-061 (EP-017). Source: spec-kit `/speckit.clarify` — renamed (`clarify` is NOMARK's UX-copy skill) and generalised to PRDs and cowork briefs.

`/derisk` operates on an **already-written** spec. It is not ideation. It is the gate that closes under-specification before decomposition, so the build doesn't discover the question halfway through.

Distinct from its neighbours:
- `brainstorming` — open design refinement (THINK). `/derisk` assumes the design exists.
- `shape` — UX discovery *interview* for a new feature. `/derisk` is a surgical scan + bounded Q&A on an existing artifact.
- `refine` — translates NL input into a structured brief. `/derisk` finds the holes in a brief that already exists.

The output of `/derisk` is consumed by `/analyze`, which treats any unresolved `[NEEDS CLARIFICATION]` marker as a CRITICAL blocker.

## The `[NEEDS CLARIFICATION]` convention

A first-class, trackable marker — not an ephemeral conversation.

```
[NEEDS CLARIFICATION: <the specific question>]
```

- Inserted inline at the exact point of ambiguity (in the PRD, the SOLUTION.md Feature draft, or the brief).
- A marker is **resolved** only by removing it and recording the answer in `## Clarifications`.
- `analyze-consistency.cjs` counts unresolved markers; any remaining → BLOCK.
- `plan_feature` / `prd` emit a marker (rather than guessing) whenever a critical field cannot be resolved from available sources.

## Process

### 1. Scan against the ambiguity taxonomy

Read the spec/PRD/brief. For each axis, decide: resolved, defaultable (state the default inline), or critical-ask.

**Code / product axes:**
1. **Scope boundary** — what's explicitly in vs. out? Any "etc." / "and more" hiding undefined work?
2. **Data model** — entities, fields, types, relationships, persistence. Any field whose shape is implied but unstated?
3. **Error & edge behaviour** — what happens on failure, empty input, concurrency, limits?
4. **Non-functional targets** — performance, scale, security/PII, accessibility — only where they actually matter.
5. **Dependencies & integration** — external APIs, contracts, auth, infra (must resolve to `.nomark/resources.json`).
6. **Definition of done** — for each requirement, what concrete check proves it? (No verification command ⇒ ambiguous.)

**Cowork / brief axes (additional):**
7. **Audience** — who is this *for* (named persona, not "stakeholders")?
8. **Channel & format** — where does it land, what shape?
9. **Success metric** — how do we know it worked?
10. **Tone & constraints** — voice, length, must-include / must-avoid, deadline.

### 2. Insert markers

At each unresolved point, insert `[NEEDS CLARIFICATION: <question>]` inline. This makes the gap visible in the artifact itself.

### 3. Ask — bounded, highest-impact only (MEE discipline)

Rank the markers by build-impact. Ask the owner the **top 5 at most** (fewer is better — never ask what you can infer from SOLUTION.md, prior sessions, the resource graph, or stable preferences). Prefer `AskUserQuestion` with concrete options over open prompts. Never fabricate an answer to clear a marker.

### 4. Record & resolve

For every answered marker, **remove the marker** and append to a `## Clarifications` section in the artifact:

```markdown
## Clarifications

### 2026-05-25
- **Q (scope):** Does "export" include CSV, or JSON only? → **JSON only**; CSV is out of scope for v1.
- **Q (data model):** Is `userId` a UUID or the email? → **UUID**; email is a separate indexed column.
```

Markers that the owner explicitly defers become a recorded assumption in `## Clarifications` ("deferred — assuming X") **and** a story note, not a silent guess.

### 5. Verify zero unresolved markers

```bash
node scripts/analyze-consistency.cjs --spec <artifact.md> --require "<headings>"   # cowork brief
# or, for a PRD:
node scripts/analyze-consistency.cjs --prd <prd.json>
```

`/derisk` is done only when this reports **zero** `UNRESOLVED_MARKER` findings. That is the evidence.

## Integrity rules

- Bounded questioning: ≤5 questions. If more than 5 critical ambiguities exist, the spec isn't ready for derisk — send it back to `brainstorming`/`shape`.
- Never resolve a marker by guessing. Inference from a cited source is fine; fabrication is an Article II breach.
- Every removed marker leaves a trace in `## Clarifications`. No silent deletions.

## Integration

- **Operates on:** `tasks/prd-*.json` / `tasks/prd-*.md` (code), SOLUTION.md Feature drafts, `briefs/*.md` (cowork).
- **Feeds:** `/analyze` (which enforces zero unresolved markers), `/plan_feature` (decompose only after derisk), `/build`.
- **Pairs with:** `plan_feature`, `prd`, `shape`, `brainstorming`.

Artifact to derisk: $ARGUMENTS
