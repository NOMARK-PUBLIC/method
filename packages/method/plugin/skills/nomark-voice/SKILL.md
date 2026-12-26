---
name: nomark-voice
description: "Enforces NOMARK voice on external copy: strips banned words and AI tells, applies heading and CTA rules, emits PASS or FAIL. Use when writing marketing copy, landing pages, public READMEs, proposals."
user-invocable: false
disable-model-invocation: false
---

# NOMARK Voice — Brand Copy Enforcement

> Apply NOMARK voice and style rules to all external-facing content.
> Canonical source: /NOMARK_Voice_Style_Guide.md

## When This Skill Activates

- Writing marketing copy, landing pages, or product descriptions
- Creating README content for public repos
- Drafting blog posts, case studies, or social content
- Writing proposals, pitch decks, or client-facing docs
- Any output the user labels "NOMARK voice" or "use NOMARK style"
- Content-facing agent skills fire (content-marketer, seo-content-writer, docs-architect)

## Composition with reece-translation

For any external-facing copy authored by or for Reece, the `reece-translation` skill runs **first** — it shapes the idea (Mechanism → Consequence → Story) so it lands and is repeatable. This skill (nomark-voice) runs **second** as the brand-style floor: banned words, formatting, pillars, and the external-copy chain gate. Order is fixed: translate for memorability, then enforce voice. Never skip the translation pass on idea-bearing copy just because the voice rules clear.

## Voice Rules

**Say what it is. Nothing more.** Cut every word that doesn't carry meaning.

**Lead with the outcome.** Not what we do, what the reader gets.

**Active voice. Always.** "We deliver outcomes" not "outcomes are delivered."

**Numbers over adjectives.** "Reduced reporting time by 40%" beats "significantly faster reporting."

**Short sentences as default.** Long sentences for nuance only.

**No exclamation marks.**

## Banned Words

Never use: revolutionary, game-changing, cutting-edge, world-class, innovative, seamless, powerful, robust, scalable (unless with a number), leverage (verb), unlock, transform (unless literal), journey, ecosystem, holistic, streamline, empower.

Never open with: "At NOMARK...", "We believe that...", "Our mission is to...", "In today's world...", "It's no secret that..."

Never close with: "Get in touch to learn more about how we can help you achieve your goals"

## Banned Formatting

These signal AI-generated copy. Avoid them.

- Arrow symbols (-> =>), em dashes (--)
- Bullet points as default structure — write prose first
- Starting bullets with a bolded label then a colon
- Three-word bold headers with one-line explanations repeated six times
- Numbered lists for non-sequential content
- Tables for content that reads fine as prose
- Excessive bold or headers for every paragraph

## Human-First Writing

Write the way a sharp person talks. Not casual, not sloppy, but natural.

Vary sentence length. Let a short sentence land. Then explain if you need to.

No throat-clearing — get to the point in the first sentence. No mirroring — don't restate what the reader said. No false warmth — competence is the warmth.

Read it aloud. If you stumble, the sentence is broken. If it sounds like a press release, it's not done.

## Structural Rules

- Headings: direct statement or sharp question, no gerunds ("Results, delivered" not "Delivering Results")
- Paragraphs: 3 sentences max, one idea each
- Lists: only for 3+ genuinely discrete items
- CTAs: imperative, specific, one per block ("Book a call" not "Get in touch to learn more")

## Message Pillars

Apply as a lens. Every piece of copy anchors to at least one.

| Pillar | In copy |
|--------|---------|
| Quiet Execution | Show, don't tell. Results first. Process invisible. |
| Structured for Action | Move toward a decision. No theory for its own sake. |
| Designed to Scale | Imply longevity. No "quick fix" language. |
| Leadership Without Ego | "You" over "we". Outcomes over approach. |

## Integrity

No fake data — label illustrative content [EXAMPLE] or [ESTIMATE]. No false completion — "should work" is not evidence. No confabulation — uncertain language beats invented precision. Claim only what you can defend without a disclaimer.

## The One-Line Test

Before finalising: would a competent, busy executive roll their eyes at this? If yes, cut it or rewrite it.

## Calibration

| Before | After |
|--------|-------|
| We leverage our world-class expertise to deliver innovative solutions. | We solve the problem. |
| Our seamless platform empowers teams to unlock their potential. | Your team moves faster. Less friction, more output. |
| Get in touch today to learn more about how we can help you achieve your goals. | Book a call. |
| Our data shows significant performance improvements across all metrics. | Response time dropped 40%. Error rate halved. |

## Typed Gate Emission (Chain Protocol)

When this skill runs as a chain gate, it is the external-copy gate — chains with `blast_radius.reach: external` MUST include it (enforced by `chains/schema/chain.schema.json`); internal-only chains never invoke it. The one-line test above is for judgment — the verdict is the typed result written to `chains/runs/{chain_run_id}/gates/{gate_id}.json`, conforming to `chains/schema/gate-result.schema.json`:

```json
{
  "gate": "external-copy",
  "status": "FAIL",
  "evidence": [
    {
      "type": "command_output",
      "ref": "grep -inE 'revolutionary|game-changing|seamless|leverage|unlock|empower' <artifact>",
      "summary": "<actual matches with line numbers, or 'no matches'>",
      "captured_at": "<ISO-8601>"
    },
    {
      "type": "file_ref",
      "ref": "<repo-relative path of the copy artifact reviewed>",
      "summary": "<which voice/structure rules were checked and the result>",
      "captured_at": "<ISO-8601>"
    }
  ],
  "timestamp": "<ISO-8601>",
  "chain_run_id": "run-...",
  "reason": "banned word 'seamless' at line 12; opener violates 'Never open with' rule"
}
```

Rules:

- `FAIL` on any banned word, banned opener/closer, banned formatting pattern, or an unlabeled fake-data claim (Integrity section) in the artifact. Name each violation with its location in `reason`.
- Evidence must include a mechanical banned-word scan of the actual artifact (`command_output`) plus the rule-by-rule review (`file_ref`). A verdict without the scan is "looks good" — not a verdict.
- Fail-closed: if the artifact cannot be read or the scan cannot run, emit `FAIL`. The runner (`chains/ledger/chain_ledger.py#evaluate_gate_emission`) treats an absent, unparseable, or schema-invalid emission as `FAIL` — silence never passes.
- Data-driven floor: the mechanical checks for this gate live in `chains/gates/external-copy.control.json` (schema `chains/schema/gate-control.schema.json`) and are executed by `chains/ledger/gate_runner.py` — the runner computes the verdict from check results. This skill's judgment sits ON TOP of that floor and may downgrade a mechanical PASS to FAIL with reasons, but can never overrule a failing check.
