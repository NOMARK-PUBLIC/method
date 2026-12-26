---
name: lazy-debt
description: "Harvest every `lazy:` simplification marker in the codebase into an auditable debt ledger, so the deliberate shortcuts the lazy discipline leaves behind get tracked instead of rotting into 'later means never'. Use when the owner says 'lazy debt', 'what did we defer', 'list the shortcuts', 'simplification ledger', or 'what did we mark to do later'. One-shot report, changes nothing unless asked."
user-invocable: true
disable-model-invocation: true
---

# Lazy Debt — Simplification Ledger

> Adapted from `DietrichGebert/ponytail` (`ponytail-debt`) — rewritten for NOMARK governance.
> Governed by CHARTER.md (Article II). Canonical principle: `.nomark/principles/least-code.md`.

Every deliberate simplification under `/lazy` is marked with a `lazy:` comment naming its ceiling and upgrade trigger. This collects them into one ledger so a deferral can't quietly become permanent — the deferral-honesty half of CHARTER Article II.

## Scan

Grep the repo for the comment markers, skipping `node_modules`, `.git`, and build output:

```
grep -rnE '(#|//|--|/\*) ?lazy:' . --exclude-dir={node_modules,.git,dist,build,.next}
```

The comment prefix keeps prose that merely mentions the convention (this file, the principle doc) out of the ledger — each ledger row is a real marker in real code.

## Output

One row per marker, grouped by file:

`<file>:<line> — <what was simplified>. ceiling: <the limit named>. upgrade: <the trigger to revisit>.`

The convention is `lazy: <what>, <ceiling>, <upgrade trigger>`, so pull the ceiling and the trigger straight from the comment. Want an owner per row? add `git blame -L<line>,<line>`.

**Flag the rot risk:** any `lazy:` marker that names no upgrade path or trigger gets a `no-trigger` tag — those are the ones that silently rot. A shortcut with no stated way out is the integrity problem this ledger exists to surface.

End with `<N> markers, <M> with no trigger.` Nothing found: `No lazy: debt. Clean ledger.`

## Boundaries

Reads and reports only — changes nothing. To persist it, ask and it writes the ledger to `LAZY-DEBT.md` at repo root. One-shot. Scope is deferred simplifications only — correctness bugs, security holes, and performance route to `/code-review` or `/audit`, not here. "stop lazy-debt" / "normal mode" to revert.
