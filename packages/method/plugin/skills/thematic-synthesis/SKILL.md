---
name: thematic-synthesis
disable-model-invocation: true
description: >
  Rigorous qualitative research synthesis — turn raw interview transcripts, notes, or
  synthetic-interview outputs into an evidence-backed report through a five-phase reflexive
  thematic-analysis pipeline (familiarization → coding → themes → synthesis → report). Use
  when the user has interview data and wants a research report, a codebook, data-driven
  personas, prioritized findings, or insight statements — phrased as "synthesize these
  interviews", "analyze these transcripts", "turn this research into a report", "build a
  codebook", "thematic analysis", "what are the themes in", or after /discover produces
  synthetic interviews that need structured synthesis. NOT for cross-tool context search
  (that is /synthesize) and NOT for planning a study (that is the empathy-engine / discovery).
user-invocable: true
argument-hint: "<research question, or path to interview materials>"
---

# Thematic Synthesis

Transform raw qualitative data into an evidence-backed research report through a disciplined,
multi-phase pipeline. This is the heavyweight SYNTHESIS engine — the rigorous counterpart to
`empathy-engine`'s single-pass insight extraction.

> Ported from the MIT-licensed `cookiy-ai/user-research-skill` synthesis pipeline and adapted
> to NOMARK conventions. Attribution and license: [`ATTRIBUTION.md`](ATTRIBUTION.md).
> Fully local — no external platform, account, or cost.

## Where this sits in NOMARK

| | empathy-engine (DISCOVER) | **thematic-synthesis (this skill)** |
|---|---|---|
| Input | The product idea / research frame | Interview transcripts, notes, or synthetic-interview outputs |
| Method | Construct personas, run synthetic interviews, **single-pass** insight extraction | **Five-phase** reflexive thematic analysis with codebook + quality gates |
| Output | INS-XXX insights, HMW, persona panel | Codebook, themes, data-driven personas, prioritized findings, report |
| Confidence | Capped MED (synthetic) | `real` → may reach HIGH; `synthetic` → capped MED |

Two entry points:
- **Standalone** on real interview data you bring (e.g. customer calls, Granola transcripts).
  This is the path that can earn **HIGH** confidence — real-world data points.
- **Called by empathy-engine Step 6** to give synthetic-interview transcripts the same
  rigorous codebook/theme treatment. Provenance is `synthetic`, so every output is capped MED.

## Integrity — the provenance ceiling (CHARTER Article II)

The single most important rule. The pipeline's groundedness gate ("traceable to ≥2 interviews")
proves a claim is **grounded in the dataset**, not that it is **real-world true**. Those are
different axes. Never let synthetic agreement masquerade as real-world corroboration.

- `provenance: real` — transcripts from real humans → findings may reach HIGH.
- `provenance: synthetic` — empathy-engine personas / simulated interviews → **every** finding,
  theme, persona, and insight is capped at **MED**, no matter how many "interviews" agree.
- `provenance: mixed` — a finding exceeds MED only on the strength of its REAL data points,
  which must be named; synthetic agreement alone cannot lift it.

Record `provenance` in `config.md`. Every phase file reads it and enforces the ceiling.

## Prerequisites — gather before starting

1. **Research objective.** The core question(s); what decision this informs; the audience for
   the report; and the **research goal type** (sets the prioritization framework):

   | Research goal | Prioritization framework |
   |---|---|
   | Tactical usability fixes | Criticality (Severity × Frequency) |
   | Market gaps & innovation | Opportunity Scoring (Importance vs Satisfaction) |
   | MVP / sprint scoping | Impact/Effort Matrix |
   | High-risk discovery | Hypothesis Canvas (Risk vs Value) |
   | Product strategy | Opportunity Solution Tree |

2. **Interview / discussion guide** (if one exists) — seeds deductive "start list" codes.
3. **Raw materials** — transcripts, notes, or summaries. Confirm count + location.
4. **Provenance** — `real`, `synthetic`, or `mixed`. If unstated: ask. If invoked by
   empathy-engine, it is `synthetic`.

If any of 1–4 is missing and not inferable, ask — do not guess (CHARTER Article II).

## Configuration — write `config.md` first

Write `.nomark/research/synthesis/{slug}/config.md` recording:
- `provenance:` real | synthetic | mixed
- **Coding depth:** Full Codebook (theory-building, multi-coder, compliance) vs Lightweight Tags
  (exploratory, rapid, non-interview data)
- **Coding approach:** Deductive / Inductive / **Hybrid** (default — start list + emergent codes)
- **Persona type:** Behavioral / Attitudinal / Goal-Based / Narrative / Ecosystem / Proto / System
- **Prioritization framework:** from the table above
- **Audience:** product / executive / design / academic / mixed

`{slug}` is a kebab-case slug of the research question or epic (e.g. `onboarding-churn`).

## Output location

All artifacts go under `.nomark/research/synthesis/{slug}/` (NOT a generic `analysis/`).
The phase files use `analysis/` in their text; their NOMARK header remaps it to this root.

```
.nomark/research/synthesis/{slug}/
├── config.md
├── phase1-familiarization/   (memos, consolidated observations, summary)
├── phase2-coding/            (codebook, changelog, coded-excerpts/, summary)
├── phase3-themes/            (themes, frequency-matrix, co-occurrence, code-map, patterns)
├── phase4-synthesis/         (findings, personas/, opportunities, recommendations, evidence-bank)
└── final-report.md
```

## The five phases

| Phase | File | Strategy | Purpose |
|---|---|---|---|
| 1 | `phases/phase1-familiarization.md` | Parallel batches (~15 each) | Deep reading, memos |
| 2 | `phases/phase2-coding.md` | Sequential batches (~5 each) | Iterative codebook |
| 3 | `phases/phase3-themes.md` | Single agent | Codes → themes, patterns |
| 4 | `phases/phase4-synthesis.md` | Single agent | Findings, personas, opportunities |
| 5 | `phases/phase5-report.md` | Single agent | Final report |

Each phase reads the previous phase's summary. Load the phase file as the sub-agent's
instructions. Quality gates are embedded in each phase — the agent self-corrects before writing.

## Running it — scale to N

**Small N (≤ ~8 interviews — the usual solo-consultant case): run single-pass, in-context.**
Do not fan out. Work through all five phases yourself sequentially, reading each phase file as
your own instructions and writing each phase's artifacts before moving on. This is faster and
keeps full context.

**Model allocation (F-065):** Before spawning each fan-out agent below (score per agent, not
once per run), run
`node scripts/allocate.cjs score (--story <id> | --task "<one-line summary>") --record`
and pin the returned model+effort on the spawn — never spawn unpinned (the
allocation-guard hook enforces; `model:"inherit"` must be deliberate). After you re-verify
the delegate's output, record
`node scripts/allocate.cjs outcome --allocation-id <id> --verified true|false`.
Rubric + catalog: `.nomark/config/model-allocation.json` (see `/allocate`).

**Large N (9+ interviews): fan out via the `Agent` tool / `subagent-dispatch`.**
- Phase 1: spawn `ceil(N/15)` agents in parallel, each loading `phase1-familiarization.md` +
  its ~15 files + `config.md` + research overview. Then one consolidation agent writes
  `phase1-summary.md`.
- Phase 2: spawn `ceil(N/5)` agents **sequentially** (each inherits the prior agent's codebook).
- Phases 3–5: one agent each, loading the phase file + the prior summary + named artifacts.

If you bound coverage anywhere (sampling, top-N interviews, skipped batches), **say so** in the
report's limitations — silent truncation reads as "we covered everything" when we didn't.

Use the in-harness `Agent` tool for fan-out. Do NOT reach for the `Workflow` tool unless the
owner has explicitly opted into multi-agent orchestration.

## NOMARK integration — after Phase 5

The generic pipeline stops at `final-report.md`. NOMARK keeps provenance, so also:

1. **Promote findings to insights.** For each Tier-1/Tier-2 finding, write an `INS-XXX` insight
   in `[Who] needs [what] because [why]` form, carrying its confidence (subject to the
   provenance ceiling) and citing the finding's evidence. Append to
   `.nomark/research/insights.md` (shared with `/discover`).
2. **Preserve the chain.** Each insight links Person/participant → Insight, extending the
   traceability chain Person → Insight → Epic → Feature → Story (`.nomark/graph.json`).
3. **Propose SOLUTION.md updates (owner approves):**
   - Part I "Who It Serves" — persona entries with evidence basis + confidence.
   - Part I.5 Insight Registry — the new `INS-XXX` entries.
   - Part I.5 DISCOVER / Synthesis Run Log — a dated entry (date, slug, N, provenance,
     confidence ceiling, report path).
4. **Hand off.** Findings + opportunities feed THINK (brainstorming) and PLAN (story ACs).

## What this skill does NOT do

- Recruit or interview anyone (no participants — bring your own data).
- Lift synthetic findings to HIGH confidence (the provenance ceiling forbids it).
- Make product decisions (it surfaces needs; the owner decides solutions).
- Run automatically (owner invokes it, or empathy-engine calls it).
