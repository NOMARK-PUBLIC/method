---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: capabilities
description: "Capabilities — Skill & Pipeline Discovery"
user-invocable: true
disable-model-invocation: true
---

# Capabilities — Skill & Pipeline Discovery

Show the full capability map of this NOMARK instance: skills, pipelines, routing categories, and their contracts.

## Usage

`/capabilities` — show all capabilities
`/capabilities --fit cowork` — filter to cowork-compatible skills only
`/capabilities --fit code` — filter to code-only skills
`/capabilities --skill {name}` — show full contract for one skill
`/capabilities --pipelines` — show pipeline stages with produces/consumes
`/capabilities --routing` — show task-category routing table

ARGUMENTS: $ARGUMENTS

## Process

### 1. Load Sources

Read these files (skip gracefully if missing):

- `nomark_v2/skill-registry.json` — skill contracts (triggers, inputs, outputs, produces, fit)
- `.nomark/lifecycles/manifests/*.yaml` — lifecycle stages with artifact produces/consumes criteria and per-stage layer compositions
- `.nomark/config/model-allocation.json` — model catalog + routing rubric (F-065; read via `scripts/allocate.cjs`)

(The former `.nomark/pipeline.json` / `routing.json` / `layers.json` trio is archived at `.nomark/archive/`.)

### 2. Parse Arguments

| Argument | Effect |
|----------|--------|
| (none) | Full summary view |
| `--fit cowork` | Only skills where fit is "cowork" or "both" |
| `--fit code` | Only skills where fit is "code" or "both" |
| `--fit both` | Only skills where fit is exactly "both" |
| `--skill {name}` | Full contract detail for one skill |
| `--pipelines` | Pipeline view only |
| `--routing` | Routing table only |
| `--json` | Output raw JSON instead of formatted markdown |

### 3. Render Output

#### Default: Full Summary

```markdown
## NOMARK Capabilities

### Skills ({total} total, {cowork_count} cowork-compatible)

| Skill | Fit | Triggers | Produces |
|-------|-----|----------|----------|
| {name} | {fit} | {first 2 triggers} | {produces or "—"} |
| ... | ... | ... | ... |

### Pipelines ({count})

| Pipeline | Stages | Flow |
|----------|--------|------|
| {name} | {stage_count} | {skill1} → {skill2} → ... |
| ... | ... | ... |

### Routing Categories ({count})

| Category | Model | Thinking | Match Keywords |
|----------|-------|----------|----------------|
| {name} | {model_preference} | {thinking} | {first 4 match terms} |
| ... | ... | ... | ... |

### Layers

| Layer Type | Skills |
|------------|--------|
| execution | {list} |
| enhancement | {list} |
| guarantee | {list} |
```

#### --skill {name}: Full Contract

```markdown
## Skill: {name}

**Fit:** {fit}
**Produces:** {produces or "nothing (advisory only)"}

### Triggers
- {trigger1}
- {trigger2}
- ...

### Inputs
| Name | Type | Required |
|------|------|----------|
| {name} | {type} | {yes/no} |

### Outputs
| Name | Type |
|------|------|
| {name} | {type} |

### Pipeline Membership
- {pipeline_name}: stage {N} ({consumes} → {produces})
- (or "Not in any pipeline")

### Routing
- Matches category: {category} (if skill name appears in routing match terms)
- (or "No direct routing match")

### Layer
- {layer_type}: {layer_name}
- (or "Not in any layer")
```

#### --pipelines: Pipeline Detail

```markdown
## Pipelines

### {pipeline_name}
{description}

| Stage | Skill | Consumes | Produces | Required Fields |
|-------|-------|----------|----------|-----------------|
| 1 | {skill} | — | {path} | {fields} |
| 2 | {skill} | {path} | {path} | {fields} |
| ... | ... | ... | ... | ... |
```

#### --routing: Routing Table

```markdown
## Task Routing

| Category | Model | Temp | Thinking | Match Keywords |
|----------|-------|------|----------|----------------|
| {name} | {model} | {temp} | {thinking} | {all match terms} |
| ... | ... | ... | ... | ... |

**Default:** {model} / {temp} / {thinking}
```

#### --fit {value}: Filtered View

Same as default summary but only showing skills matching the fit filter. Add a header note:

```markdown
> Showing {count} skills with fit: {value} (out of {total} total)
```

#### --json: Raw Data

Merge all sources into a single JSON object:

```json
{
  "skills": { ... },
  "pipelines": { ... },
  "routing": { ... },
  "layers": { ... },
  "meta": {
    "total_skills": N,
    "cowork_compatible": N,
    "pipeline_count": N,
    "routing_categories": N,
    "generated_at": "ISO-8601"
  }
}
```

### Catalog Path Hint

After rendering the default or `--fit` view, check whether `apps/skills-catalog/dist/index.html` exists on disk. If it does, end the output with one line:

```
For a filterable catalog: open apps/skills-catalog/dist/index.html (regenerate with `npm run skills:catalog`)
```

If the file does not exist, print nothing about the catalog. Never generate it from this command (read-only).

## Rules

- This command is READ-ONLY — it never modifies any file
- If a source file is missing, show that section as "Not configured" instead of erroring
- skill-registry.json is the single source of truth for skill contracts
- The --fit filter applies only to skills, not pipelines or routing
- Pack entries in skill-registry.json should be shown in a separate "Packs" section if present
- Keep output scannable — abbreviate long lists, use "..." for 5+ items
