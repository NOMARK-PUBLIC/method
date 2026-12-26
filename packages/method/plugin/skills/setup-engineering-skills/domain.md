# Domain Docs

> Seed template for `docs/agents/domain.md`. Re-voiced for NOMARK governance.

How the NOMARK engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`CONTEXT.md`** at the repo root, or
- **`CONTEXT-MAP.md`** at the repo root if it exists — it points at one `CONTEXT.md` per context. Read each one relevant to the topic.
- **`docs/adr/`** — read ADRs that touch the area you are about to work in. In multi-context repos, also check `src/<context>/docs/adr/` for context-scoped decisions.

If any of these files do not exist, **proceed silently**. Do not flag their absence; do not suggest creating them upfront. The producing skill creates them lazily when terms or decisions actually get resolved.

These domain docs sit below CHARTER and NOMARK.md in the governance hierarchy (`CHARTER > NOMARK.md > CLAUDE.md > SOLUTION.md > agent prompts > commands > skills`). They inform vocabulary and decisions; they never override constitutional rules.

## File structure

Single-context repo (most repos):

```
/
├── CONTEXT.md
├── docs/adr/
│   ├── 0001-event-sourced-orders.md
│   └── 0002-postgres-for-write-model.md
└── src/
```

Multi-context repo (presence of `CONTEXT-MAP.md` at the root):

```
/
├── CONTEXT-MAP.md
├── docs/adr/                          ← system-wide decisions
└── src/
    ├── ordering/
    │   ├── CONTEXT.md
    │   └── docs/adr/                  ← context-specific decisions
    └── billing/
        ├── CONTEXT.md
        └── docs/adr/
```

## Use the glossary's vocabulary

When your output names a domain concept (an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `CONTEXT.md`. Do not drift to synonyms the glossary explicitly avoids.

If the concept you need is not in the glossary yet, that is a signal — either you are inventing language the project does not use (reconsider) or there is a real gap (note it so it can be resolved deliberately).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding — consistent with CHARTER Article II (no false completion, admit uncertainty):

> _Contradicts ADR-0007 (event-sourced orders) — but worth reopening because…_
