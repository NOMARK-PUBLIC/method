---
name: setup-engineering-skills
description: "Scaffolds an `## Agent skills` block in the governing CLAUDE.md/AGENTS.md and `docs/agents/` so the NOMARK engineering skills know this repo's issue tracker, triage label vocabulary, and domain doc layout. Use before first use of `to-issues`, `plan_feature` (to-prd), `triage`, `diagnose` (systematic-debugging), `tdd`, `improve-codebase-architecture`, or `zoom-out` — or if those skills appear to be missing context about the issue tracker, triage labels, or domain docs."
user-invocable: true
disable-model-invocation: true
---

# Setup Engineering Skills — per-repo configuration scaffold

> Adapted from `mattpocock/skills` (`skills/engineering/setup-matt-pocock-skills`) — rewritten for NOMARK governance.
> Governed by CHARTER.md.

Scaffold the per-repo configuration that the NOMARK engineering skills assume:

- **Issue tracker** — where issues live (GitHub Issues via the GitHub MCP, Linear via `/task` + the Linear MCP, or local markdown under `.scratch/`)
- **Triage labels** — the strings used for the five canonical triage roles (the `triage` skill drives this state machine)
- **Domain docs** — where `CONTEXT.md` and ADRs live, and the consumer rules for reading them

This is a prompt-driven skill, not a deterministic script. Explore, present what you found, confirm with the owner, then write. The order is non-negotiable: never write before confirming.

## Process

### 1. Explore

Look at the current repo to understand its starting state. Read whatever exists; do not assume:

- `git remote -v` and `.git/config` — is this a GitHub or GitLab repo? Which one?
- `CHARTER.md`, `NOMARK.md`, `AGENTS.md`, and `CLAUDE.md` at the repo root — which exist? Is there already an `## Agent skills` section in `CLAUDE.md` or `AGENTS.md`?
- `CONTEXT.md` and `CONTEXT-MAP.md` at the repo root
- `docs/adr/` and any `src/*/docs/adr/` directories
- `docs/agents/` — does this skill's prior output already exist?
- `.scratch/` — a sign that a local-markdown issue-tracker convention is already in use
- `.nomark/` and the `/task` command — a sign Linear sync may already be wired

### 2. Present findings and ask

Summarise what is present and what is missing. Then walk the owner through the three decisions **one at a time** — present a section, get the answer, move to the next. Do not dump all three at once.

Assume the owner does not know what these terms mean. Each section starts with a short explainer (what it is, why these skills need it, what changes if they pick differently). Then show the choices and the default.

**Section A — Issue tracker.**

> Explainer: The "issue tracker" is where issues live for this repo. Skills like `to-issues`, `triage`, `plan_feature` (to-prd), and the QA flow read from and write to it — they need to know whether to call the GitHub MCP, drive Linear through `/task`, write a markdown file under `.scratch/`, or follow some other workflow you describe. Pick the place you actually track work for this repo.

Default posture: if a `git remote` points at GitHub, propose GitHub. If a `git remote` points at GitLab (`gitlab.com` or a self-hosted host), propose GitLab. If `/task` and a Linear MCP are already wired in this harness, propose Linear. Otherwise (or if the owner prefers), offer:

- **GitHub** — issues live in the repo's GitHub Issues, driven through the GitHub MCP (`mcp__github__*` tools; `gh` CLI as fallback)
- **Linear** — issues live in Linear, driven through NOMARK's `/task` skill plus the Linear MCP. Note: Linear writes are external-action tool calls and fall under CHARTER Article XII — an owner instruction or an active `--high-agency` grant is required for autonomous runs.
- **GitLab** — issues live in the repo's GitLab Issues, driven through the [`glab`](https://gitlab.com/gitlab-org/cli) CLI
- **Local markdown** — issues live as files under `.scratch/<feature>/` in this repo (good for solo projects or repos without a remote)
- **Other** (Jira, etc.) — ask the owner to describe the workflow in one paragraph; the skill records it as freeform prose

**Section B — Triage label vocabulary.**

> Explainer: When the `triage` skill processes an incoming issue, it moves it through a state machine — needs evaluation, waiting on reporter, ready for an AFK agent to pick up, ready for a human, or won't fix. To do that, it applies labels (or the equivalent in your tracker) that match strings *you have actually configured*. If your repo already uses different label names (e.g. `bug:triage` instead of `needs-triage`), map them here so the skill applies the right ones instead of creating duplicates.

The five canonical roles:

- `needs-triage` — maintainer needs to evaluate
- `needs-info` — waiting on reporter
- `ready-for-agent` — fully specified, AFK-ready (an agent can pick it up with no human context)
- `ready-for-human` — needs human implementation
- `wontfix` — will not be actioned

Default: each role's string equals its name. Ask the owner if they want to override any. If their tracker has no existing labels, the defaults are fine.

**Section C — Domain docs.**

> Explainer: Some skills (`improve-codebase-architecture`, `diagnose` (systematic-debugging), `tdd`) read a `CONTEXT.md` file to learn the project's domain language, and `docs/adr/` for past architectural decisions. They need to know whether the repo has one global context or multiple (e.g. a monorepo with separate frontend/backend contexts) so they look in the right place.

Confirm the layout:

- **Single-context** — one `CONTEXT.md` + `docs/adr/` at the repo root. Most repos are this.
- **Multi-context** — `CONTEXT-MAP.md` at the root pointing to per-context `CONTEXT.md` files (typically a monorepo).

### 3. Confirm and edit

Show the owner a draft of:

- The `## Agent skills` block to add to whichever of `CLAUDE.md` / `AGENTS.md` is being edited (see step 4 for selection rules)
- The contents of `docs/agents/issue-tracker.md`, `docs/agents/triage-labels.md`, `docs/agents/domain.md`

Let them edit before anything is written.

### 4. Write

**Pick the file to edit.** NOMARK's governance hierarchy is `CHARTER > NOMARK.md > CLAUDE.md > SOLUTION.md > agent prompts > commands > skills`. `CHARTER.md` and `NOMARK.md` are constitutional and are never edited by this skill. The `## Agent skills` block belongs in the project harness file:

- If `CLAUDE.md` exists, edit it (it sits above `AGENTS.md` in scope for Claude sessions).
- Else if `AGENTS.md` exists, edit it.
- If neither exists, ask the owner which one to create — do not pick for them.

Never create `AGENTS.md` when `CLAUDE.md` already exists (or vice versa) — always edit the one already there. Never write the block into `CHARTER.md` or `NOMARK.md`.

If an `## Agent skills` block already exists in the chosen file, update its contents in place rather than appending a duplicate. Do not overwrite the owner's edits to the surrounding sections.

The block:

```markdown
## Agent skills

### Issue tracker

[one-line summary of where issues are tracked]. See `docs/agents/issue-tracker.md`.

### Triage labels

[one-line summary of the label vocabulary]. See `docs/agents/triage-labels.md`.

### Domain docs

[one-line summary of layout — "single-context" or "multi-context"]. See `docs/agents/domain.md`.
```

Then write the three `docs/agents/*.md` files using the seed templates bundled in this skill folder as a starting point:

- [issue-tracker-github.md](./issue-tracker-github.md) — GitHub issue tracker (GitHub MCP)
- [issue-tracker-gitlab.md](./issue-tracker-gitlab.md) — GitLab issue tracker
- [issue-tracker-local.md](./issue-tracker-local.md) — local-markdown issue tracker
- [triage-labels.md](./triage-labels.md) — label mapping
- [domain.md](./domain.md) — domain doc consumer rules + layout

For **Linear**, write `docs/agents/issue-tracker.md` from scratch: state that issues live in Linear, that operations go through NOMARK's `/task` skill and the Linear MCP, and that Linear writes are CHARTER Article XII external actions requiring an owner instruction or active `--high-agency` grant in autonomous runs. For **"other"** trackers, write `docs/agents/issue-tracker.md` from scratch using the owner's description.

### 5. Done

Tell the owner the setup is complete and which NOMARK engineering skills will now read from these files (`to-issues`, `plan_feature` (to-prd), `triage`, `diagnose` (systematic-debugging), `tdd`, `improve-codebase-architecture`, `zoom-out`). Mention they can edit `docs/agents/*.md` directly later — re-running this skill is only necessary to switch issue trackers or restart from scratch.
