---
provenance:
  imported: 2026-04-07
  commit: e33b5090283dd6ddab32b4c9146d53139a03391d
name: skill-select
description: "Toggles skills and agents on or off per project, controlling what /sync code pull copies. Use when setting up a new project, trimming context budget, or enabling domain-specific skills."
user-invocable: true
---

# Skill Select

Manage which skills and agents are enabled for this project. Controls what `/sync code pull` copies into the project.

## Usage

```
/skill-select                         # interactive — show categories, toggle
/skill-select --list                  # show all with enabled/disabled status
/skill-select --list --category data  # filter by category
/skill-select enable {name|category}  # enable a skill/agent or entire category
/skill-select disable {name|category} # disable a skill/agent or entire category
/skill-select preset {name}           # apply a preset profile
/skill-select status                  # summary — counts, context estimate
/skill-select diff                    # show what would change on next sync
```

## How It Works

1. Read `.claude/skill-registry.json` — the complete catalog of available skills and agents
2. Read `.nomark/skill-config.json` — the project's selection state (what's enabled/disabled)
3. Apply the requested change
4. Write updated `.nomark/skill-config.json`

## Config Format

`.nomark/skill-config.json`:

```json
{
  "version": "1.0.0",
  "updated": "2026-04-07",
  "profile": "custom",
  "categories": {
    "core": { "enabled": true, "note": "always enabled" },
    "business": { "enabled": false },
    "data": { "enabled": true },
    "discovery": { "enabled": false },
    "feature": { "enabled": true },
    "infra": { "enabled": true },
    "languages": { "enabled": false, "note": "enable specific items instead" },
    "quality": { "enabled": true },
    "security": { "enabled": true },
    "team": { "enabled": false }
  },
  "overrides": {
    "skills": {
      "rag-implementation": true,
      "postgresql": true
    },
    "agents": {
      "python-pro": true,
      "typescript-pro": true
    }
  }
}
```

**Resolution order:** Item override > category setting > default (disabled for non-core).

Core category is always enabled and cannot be disabled.

## Presets

| Preset | Categories Enabled | Description |
|--------|-------------------|-------------|
| `minimal` | core | Just governance and lifecycle |
| `developer` | core, quality, security, feature | Standard development workflow |
| `fullstack` | core, quality, security, feature, infra | + infrastructure and deployment |
| `startup` | core, quality, security, feature, business, discovery | + business strategy and user research |
| `data` | core, quality, security, data | + data engineering, ML, LLM |
| `all` | everything | Full capability set (high context cost) |

Apply with: `/skill-select preset developer`

## Interactive Mode (`/skill-select`)

When run without arguments, show an interactive category selector:

```
Skill Select — Project: {project name}
Profile: custom | Last updated: 2026-04-07

Categories:
  [x] core (97 skills) — always on
  [ ] business (26 agents, 22 skills) — strategy, GTM, SEO
  [x] data (11 agents, 22 skills) — engineering, ML, LLM
  [ ] discovery (2 agents, 8 skills) — empathy, personas
  [x] feature (9 skills) — full-stack, API, multi-platform
  [x] infra (14 agents, 39 skills) — cloud, K8s, CI/CD
  [ ] languages (26 agents) — per-language specialists
  [x] quality (24 agents, 23 skills) — review, architecture
  [x] security (6 agents, 13 skills) — OWASP, hardening
  [ ] team (17 skills) — conductor, multi-agent

Overrides: 4 items individually enabled
Context estimate: ~180 tools loaded

Toggle a category or type a skill/agent name:
```

Ask the user which categories to toggle. When they respond, update the config.

## `--list` Mode

Show all items grouped by category with enabled/disabled status:

```
## business (disabled)
  Agents:
    [ ] communications-advisor — positioning, narratives
    [ ] competitive-intel-analyst — competitor research
    ...
  Skills:
    [ ] growth-gtm — GTM strategy derivation
    [x] icp-builder — override: individually enabled
    ...
```

## `enable` / `disable` Commands

```
/skill-select enable data           # enable entire data category
/skill-select disable business      # disable entire business category
/skill-select enable python-pro     # enable specific agent (override)
/skill-select disable rag-implementation  # disable specific skill (override)
```

When enabling/disabling a category:
1. Set `categories.{name}.enabled` to true/false
2. Clear any overrides for items in that category (they inherit the category setting)
3. Report: "Enabled data: 11 agents + 22 skills"

When enabling/disabling a specific item:
1. Look up the item in skill-registry.json
2. Add to `overrides.skills` or `overrides.agents`
3. Report: "Enabled python-pro (languages agent) — override active"

## `status` Summary

```
Profile: custom
Categories: 5/9 enabled
Agents: 57/109 enabled (52 from categories, 5 from overrides)
Skills: 247/310 enabled (243 from categories, 4 from overrides)
Context estimate: ~180 tools loaded

Disabled categories: business, discovery, languages, team
Active overrides: 4 (python-pro, typescript-pro, rag-implementation, postgresql)
```

## `diff` Mode

Compare current config against what's installed in `.claude/agents/` and `.claude/skills/`:

```
Would add (on next /sync code pull):
  + agents/data-scientist.md (data)
  + skills/airflow-dag-patterns/ (data)

Would remove (disabled, currently installed):
  - agents/sales-automator.md (business)
  - skills/growth-gtm/ (business)

No change: 180 items
```

## Rules

1. **Core is always enabled** — refuse attempts to disable core category
2. **Registry is source of truth** — if an item isn't in skill-registry.json, it can't be selected
3. **Config is project-local** — `.nomark/skill-config.json` lives in each project, not in the harness
4. **No file operations** — this skill only manages the config file. `/sync code pull` reads it to decide what to copy
5. **Warn on high context** — if total enabled items > 200, warn about context budget impact
6. **Create config if missing** — if `.nomark/skill-config.json` doesn't exist, create it with the `developer` preset as default

## Integration with `/sync code pull`

When `/sync code pull` runs, it reads `.nomark/skill-config.json` and:
- Copies only agents from enabled categories + overridden agents to `.claude/agents/`
- Copies only skills from enabled categories + overridden skills to `.claude/skills/`
- Removes agents/skills that are disabled (category disabled + no override)
- Preserves project-specific skills not in the registry (custom skills stay)
