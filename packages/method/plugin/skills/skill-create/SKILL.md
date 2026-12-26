---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: skill-create
description: "Skill Create — bootstrap skills and instincts from git history, or author a brand-new skill from scratch with progressive disclosure and a high-signal description. Use when the owner wants to create, write, or build a new skill, or extract recurring patterns from git history."
user-invocable: true
disable-model-invocation: true
---

## Method policy-mutation boundary

Any active skill, agent, hook, router, fixture or governance change is a proposal,
not self-authorised execution. Use the `method-evolution` skill and
`docs/reference/method-evolution.md`. Keep drafting/capture/decay as evidence
maintenance; do not treat it as policy promotion. `--keep`, `--in-place`, and
`--approved-by owner` are not mutation authority. Kernel changes require both
an owner-signed exact-HEAD grant and its content-addressed amendment. The common
write guard applies even when a helper is invoked through Bash.



# Skill Create — Bootstrap from Git History, or Author from Scratch

> Governed by CHARTER.md. Humans decide which skills exist (CHARTER II.7) — always present proposals before creating.
> Authoring mode folds in `mattpocock/skills` (productivity/write-a-skill) — rewritten for NOMARK governance.

Two modes:

- **Bootstrap** — analyse git history to extract patterns and seed the instinct/skill system for an existing codebase (default; the process below).
- **Author** — write a brand-new skill from scratch when the owner already knows the capability they want (`/skill-create <name> --author`; see "Authoring a Skill from Scratch").

## Usage

`/skill-create {name}` — analyze git history for the named domain or project area.

ARGUMENTS: $ARGUMENTS

## Process

### 1. Analyze Git History

```bash
git log --oneline --stat --no-merges -n {depth}
```

Default depth: 100 commits. Override with `--depth N`.

Scan for:

| Pattern Type | Detection Method |
|---|---|
| Commit conventions | Regex on commit messages (feat:, fix:, chore:, etc.) |
| File co-changes | Files that appear together in >3 commits |
| Workflow sequences | Ordered file changes (e.g., test before src, migration before model) |
| Architecture patterns | Directory structure conventions (where tests live, how modules are organized) |
| Testing patterns | Test file naming, test-to-source ratios, test frameworks used |
| Recurring fixes | Same file fixed repeatedly (>3 fix: commits) |

### 2. Group by Domain

Cluster detected patterns into domains:
- **git-workflow** — commit conventions, branch patterns, PR patterns
- **testing** — test placement, naming, frameworks, coverage patterns
- **architecture** — module organization, file co-location, import patterns
- **debugging** — files with frequent fixes, recurring error patterns
- **build** — build tool usage, script patterns, CI patterns

### 3. Propose Instincts or Skills

For each pattern cluster:
- **< 3 observations** → propose as instinct (goes to `tasks/instincts/pending/`)
- **>= 3 observations** → propose as skill (goes to `.claude/skills/`)

Present proposals:

```
## Patterns Detected from Last 100 Commits

### Skill Candidates (3+ observations)

1. **testing/co-location** (7 observations)
   Test files always created alongside source files in __tests__/ subdirectory.
   Source: 7 commits where src/*.ts and src/__tests__/*.test.ts changed together.
   → Create skill: test-co-location

2. **git-workflow/conventional-commits** (45 observations)
   All commits use conventional format (feat:, fix:, chore:, docs:).
   → Create skill: conventional-commits

### Instinct Candidates (< 3 observations)

3. **debugging/api-retry** (2 observations)
   API calls wrapped in retry logic after timeout failures.
   → Create instinct: api-retry-pattern

Create these? (all / select by number / none)
```

### 4. On Confirmation

**For skills:**
- Create in `.claude/skills/{name}/SKILL.md`
- **Always start with YAML frontmatter:**
  ```yaml
  ---
  name: {skill-name}
  description: "{One-line description under 200 chars. Include trigger phrases.}"
  ---
  ```
- Include `## Origin: git history` section with commit hashes as evidence
- **Update skill registry:** Read `nomark_v2/skill-registry.json`. Ask the owner: "Skill fit for '{name}'? (code / cowork / both) [default: code]". Add entry and write updated registry.

**For instincts:**
- Create in `tasks/instincts/pending/` with standard instinct format
- Set `source_session: git-history` tag
- Confidence: 0.3 per observation (capped at 0.6 — must be confirmed by user to reach proven)
- Update `tasks/instincts/index.json`
- If confidence >= 0.7, add to `tasks/lessons.md` under `## Proven Instincts`

### 5. Summary

```
Created: 2 skills, 3 instincts from 100 commits
Skills: test-co-location, conventional-commits
Instincts: api-retry-pattern, migration-first, error-boundary-wrapping
Run `/instincts` to view, `/learn-confirm {id}` to validate.
```

## Authoring a Skill from Scratch

For `--author` mode, when the owner knows the capability and there is no git-history evidence to mine.

### Process

1. **Gather requirements** — ask the owner: what task/domain does the skill cover? Which use cases? Does it need executable scripts or just instructions? Any reference material to bundle?
2. **Draft** — `SKILL.md` with concise instructions; additional reference files only if content exceeds ~100 lines; utility scripts only for deterministic operations.
3. **Review with the owner** — does it cover the use cases? Anything missing or unclear? Any section too thin or too heavy?

### SKILL.md template

```md
---
name: skill-name
description: "What it does. Use when [specific triggers]."
user-invocable: true
disable-model-invocation: false
---

# Skill Name — tagline

> Governed by CHARTER.md.

## Quick start        — minimal working example
## Workflows          — step-by-step with checklists for complex tasks
## Advanced features  — link to bundled REFERENCE.md when depth is needed
```

### The description is load-bearing

The `description` is the **only thing the agent sees** when deciding whether to load the skill — it sits in the system prompt next to every other skill. Make it earn its place:

- Max ~1024 chars, written in third person.
- First sentence: what it does. Then: "Use when [specific triggers]" — concrete keywords, contexts, file types.
- Good: `Extract text and tables from PDFs, fill forms, merge documents. Use when working with PDF files or when the owner mentions PDFs, forms, or extraction.`
- Bad: `Helps with documents.` — gives the agent no way to distinguish it.

### When to add scripts / split files

- **Add a script** when the operation is deterministic (validation, formatting) or the same code would be generated repeatedly — scripts save tokens and are more reliable than regenerated code.
- **Split into a separate file** when SKILL.md exceeds ~100 lines, content spans distinct domains, or advanced features are rarely needed. References go one level deep, same directory.

### Review checklist

- [ ] Description includes triggers ("Use when…")
- [ ] SKILL.md focused (~100 lines; depth pushed to bundled files)
- [ ] No time-sensitive info
- [ ] Consistent terminology
- [ ] Concrete examples included
- [ ] References one level deep, same dir
- [ ] `SKILL.md` under 20,000 bytes: Claude Code re-attaches a skill cut off at 20,000 characters after compaction, so anything past that point is lost for the rest of the session. Put rarely needed depth in a bundled file and read it at the step that needs it; keep the load-bearing limits (stop rules, circuit breakers) near the top
- [ ] `name` is lowercase letters, digits and hyphens; the 1,024-character limit applies to `description` alone
- [ ] NOMARK frontmatter keys present (`user-invocable`, `disable-model-invocation`)

New skills auto-register as `default_fit: code` in `nomark_v2/skill-registry.json` on commit; set `fit: both` there if the skill also serves Cowork.

## Rules

- Always present proposals before creating — CHARTER Article II.7 (humans decide)
- Git history evidence must include real commit hashes
- Instincts from git history start at confidence 0.3 per observation, capped at 0.6
- Never create skills with fewer than 3 supporting observations
- Skip merge commits (they don't represent work patterns)
- Respect `.gitignore` — don't analyze patterns in ignored files

Some guidance adapted from obra/superpowers v7.1.0 (MIT).
