---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: costs
description: "Costs — spend and verified-outcome rate per model, read from the ledgers"
user-invocable: true
disable-model-invocation: true
---

# Costs — spend and verified-outcome rate per model

Run the reader. Do not read the ledgers by hand and do not price anything yourself:

```bash
node scripts/cost-report.cjs            # human table
node scripts/cost-report.cjs --json     # same figures, machine-readable
```

Paste its output. Every figure traces to a ledger line, and `sources` in the JSON
names the two files, how many records each yielded, and what was excluded and why.

**If that path does not exist, stop and say so.** `cost-report.cjs` ships with the
repo harness AND with the plugin: the build seeds its script closure from the
components it ships, so this reader travels with this skill. If it is missing anyway
the install is damaged — report that the reader is unavailable and that spend is
therefore UNKNOWN here. Do NOT fall back to reading
`.nomark/metrics/costs.jsonl` by hand: that path produced the wrong number this skill
was rewritten to stop producing — summing a cumulative column and pricing it from
rates quoted in prose.

## Why it is a script and not instructions

An earlier version of this file told the agent to read `.nomark/metrics/costs.jsonl`
itself and quoted rates inline — "Opus $15/$75/M". The catalog
(`.nomark/config/model-allocation.json`) says $5/$25 for `claude-opus-5`. A rate quoted
from a skill file is a rate nobody re-derived, and it was wrong by 3x. Rates live in the
catalog; `cost-report.cjs` is the only thing that reads them.

It also gets three things right that a hand-read cannot:

- `session_cost` records are **cumulative**, so summing the column double-counts. The
  reader keeps the last per session.
- Both cost producers write to one ledger. Where both wrote for one session, the
  cumulative snapshot wins and the superseded per-turn records are named in a note.
- Spend joins to model *choice* through `allocations.jsonl` on `session_id`. Without it
  the quality columns read `n/a` — unknown, never `0`.

## Reading the output

- `n/a` in the `allocs` / `verified` / `rate` columns means no allocation ledger. Nothing
  invokes `allocate.cjs score --record` yet, so quality is unmeasured, not zero.
- Notes below the table are not decoration. They say which figures are a **floor** (spend
  is missing from them) and which are a **ceiling** (something may be counted twice).
  Quote them alongside any number you report.
- Cache tokens are counted but never priced — the catalog carries no cache rates, so a
  cache figure would be fabricated. Recorded spend is therefore understated.

## Arguments

`--costs <path>` / `--allocations <path>` / `--config <path>` override the three inputs;
all default to the repo's own. There are no date or per-session filters — add them to the
script if they are wanted, never by post-processing its output in prose.

ARGUMENTS: $ARGUMENTS
