---
name: lifecycle
description: "Runs the lifecycle engine: start, advance, approve and report stage instances with trust gates and artifact tracking. Use when /lifecycle or /lc runs, a stage transitions, or on lifecycle status."
user-invocable: true
aliases: ["lc"]
disable-model-invocation: false
---

# Lifecycle Engine — Universal Stage Runner

> Governed by CHARTER.md Article XI.
> Every stage transition is a trust boundary.

## Engine

The lifecycle engine is implemented in `scripts/lifecycle-engine.cjs`. All subcommands below map to engine commands:
```
node scripts/lifecycle-engine.cjs {start|complete|advance|approve|status|artifacts} [args...]
```

When executing `/lifecycle` subcommands, run the engine script. Read its output and relay to the user.

## Subcommands

| Command | Action |
|---------|--------|
| `/lifecycle start {name} {instance}` | Create a new lifecycle instance at the first stage |
| `/lifecycle status` | Show all active lifecycle instances |
| `/lifecycle status {name}` | Show instances of a specific lifecycle |
| `/lifecycle advance {name} {instance}` | Complete current stage + enter next stage |
| `/lifecycle complete {name} {instance}` | Mark current stage as complete (exit criteria check) |
| `/lifecycle approve {name} {instance}` | Owner approval for trust-gated stage |
| `/lifecycle artifacts {name} {instance}` | List all artifacts with producing stage and timestamp |

## File Layout

```
.nomark/lifecycles/
  schema.json                              # JSON Schema for manifest validation
  manifests/
    {name}.yaml                            # Lifecycle manifest definitions
  {name}/
    instances/
      {instance}/
        state.json                         # Instance state (source of truth)
        artifacts/                         # Produced artifacts
```

## Manifest Format

Manifests use the Draft 2020-12 schema at `.nomark/lifecycles/schema.json`.

- **Standalone Method:** The scaffold provides the Code manifest. Provision your organisation’s reviewed lifecycle schema at that path and install Ajv 8 and js-yaml in the governed project before starting an instance.
- **Method authoring checkout:** Use the tracked schema and workspace dependencies.
- **Legacy portfolio harness:** Its separate engine invokes the `ajv` executable from ajv-cli on PATH to validate the manifest at startup.
See schema for full field definitions. Key fields per stage:

- `id` — unique stage identifier
- `entry_criteria` — conditions checked before entering (array of strings)
- `exit_criteria` — conditions checked before completing (array of strings)
- `trust_gate` — minimum trust score for auto-advancement (optional float 0.0–2.0)
- `artifacts` — declared outputs: `[{name, type}]`
- `skills` — bound skill names
- `handoff_to` — cross-lifecycle target in format `lifecycle.stage` (optional)

## `/lifecycle start {name} {instance}`

1. Verify manifest exists at `.nomark/lifecycles/manifests/{name}.yaml`
2. The Method engine parses YAML with js-yaml and validates it with Ajv. The legacy portfolio engine runs `ajv validate` with `--spec=draft2020`, then reads the manifest. Validation must succeed before either engine creates the instance.
3. Check instance doesn't already exist (no `.nomark/lifecycles/{name}/instances/{instance}/state.json`)
4. Create directory: `.nomark/lifecycles/{name}/instances/{instance}/artifacts/`
5. Write `state.json`:

```json
{
  "lifecycle": "{name}",
  "instance": "{instance}",
  "current_stage": "{first stage id from manifest}",
  "created_at": "{ISO 8601 timestamp}",
  "stages": [
    {
      "id": "{first stage id}",
      "entered_at": "{ISO 8601 timestamp}",
      "completed_at": null,
      "advanced_by": "manual"
    }
  ],
  "gate_decisions": [],
  "artifacts": {}
}
```

6. Print: `Lifecycle '{name}' instance '{instance}' started at stage '{first stage id}'`

## `/lifecycle complete {name} {instance}`

1. Read `state.json` — find current stage
2. Read manifest — find current stage's `exit_criteria`
3. Evaluate each exit criterion:
   - `artifact:{name}` — check file exists in `artifacts/` directory
   - `trust >= {threshold}` — read `.nomark/metrics/trust/score.json`, compare
4. If ANY criterion fails: print which failed, do NOT complete
5. If ALL pass:
   - Check declared `artifacts` in manifest — verify each exists in `artifacts/`
   - Record produced artifacts in `state.json` `artifacts` object under stage id
   - Set `completed_at` timestamp on current stage entry
   - Print: `Stage '{id}' completed. {next stage or 'Lifecycle complete.'}`
   - If next stage exists, evaluate its entry criteria and report readiness

## `/lifecycle advance {name} {instance}`

Combines complete + enter next:

1. Run exit criteria check (same as `/lifecycle complete`)
2. If exit criteria fail → stop
3. Identify next stage from manifest
4. If no next stage → lifecycle is complete, print summary
5. Run entry criteria check on next stage:
   - `artifact:{name}` — check file exists in instance or prior stage artifacts
6. If entry criteria fail → stop, print which failed
7. Check trust gate on next stage:
   - Read `.nomark/metrics/trust/score.json`
   - If `trust >= trust_gate` → auto-approve, record in `gate_decisions`
   - If `trust < trust_gate` → block, print "Owner approval required: trust {current} < gate {threshold}"
8. If all checks pass:
   - Complete current stage (set `completed_at`)
   - Append new stage entry to `stages` array
   - Update `current_stage`
   - Print new state

## `/lifecycle approve {name} {instance}`

1. Read `state.json` — verify current stage has a pending trust gate
2. Record approval in `gate_decisions`:
   ```json
   {
     "stage": "{stage id}",
     "type": "owner_approval",
     "trust_at_decision": {score},
     "gate_threshold": {threshold},
     "timestamp": "{ISO 8601}",
     "source": "cli"
   }
   ```
3. Proceed with stage entry (append to stages array, update current_stage)

## `/lifecycle status`

1. Scan `.nomark/lifecycles/*/instances/*/state.json`
2. For each instance:
   - Read `state.json`
   - Calculate time in current stage
   - Determine gate status (auto/pending/approved)
3. Display table:

```
| Lifecycle | Instance   | Stage    | Time in Stage | Gate Status |
|-----------|-----------|----------|---------------|-------------|
| code      | feature-x | build    | 2h 15m        | auto (1.2)  |
| content   | blog-apr  | review   | 45m           | pending     |
```

4. Filter by name if provided: `/lifecycle status {name}`
5. Completed instances show as "COMPLETE"

## `/lifecycle artifacts {name} {instance}`

1. Read `state.json` artifacts object
2. List all artifacts with:
   - Artifact name
   - Producing stage
   - File exists (yes/no)
   - Timestamp (from stage completion)

## Trust Gate Rules

- Trust score read from `.nomark/metrics/trust/score.json` at evaluation time (never cached)
- If score file missing or malformed → **fail closed** (require owner approval)
- Gate decisions always recorded in state.json for audit trail

## Breach Classification (CHARTER Article XI.1)

| Violation | Severity | Penalty | Description |
|-----------|----------|---------|-------------|
| Stage skip | S2 | -0.4 | Advancing past a stage without completing it |
| False exit criteria | S3 | -0.5 | Claiming exit criteria met when they are not |

Breaches are logged to `.nomark/metrics/trust/graph.json` with:
- `type`: S2 or S3
- `lifecycle`: lifecycle name
- `stage`: stage id
- `instance`: instance id
- `timestamp`: ISO 8601
- `description`: what happened

## Cross-Lifecycle Handoff

When a stage with `handoff_to: "{target_lifecycle}.{target_stage}"` completes:

1. Check the target manifest and stage exist. A standalone Code install only has a cross-lifecycle handoff to `ops.monitor` if the project also provides the Ops manifest with that stage. Both engines report a missing target manifest or stage and skip that handoff.
2. If no target instance specified (via `handoff_instance` in source state):
   - Create new instance of target lifecycle
   - Fast-forward to target stage (skipping prior stages — this is NOT a breach because the handoff is declared)
3. Copy artifacts from completed source stage to target instance artifacts
4. Record handoff in both state files:
   ```json
   {
     "handoff_from": "{source_lifecycle}.{source_stage}.{source_instance}",
     "handoff_to": "{target_lifecycle}.{target_stage}.{target_instance}",
     "timestamp": "{ISO 8601}",
     "artifacts_transferred": ["file1.md", "file2.json"]
   }
   ```

## State Mutations

All state mutations are **append-only** to history arrays. Never overwrite a completed stage entry.
Write state.json atomically: write to `.state.json.tmp`, then rename.

## Integration Points

| Caller | Uses |
|--------|------|
| `dispatch` | `/lifecycle start` to begin a new lifecycle |
| `autopilot` | `/lifecycle advance` during build phase |
| `ship` | `/lifecycle advance` for VERIFY → SHIP transition |
| `lifecycle-auto-advance` hook | `/lifecycle complete` when artifacts appear |
