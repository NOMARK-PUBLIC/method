---
name: relay
description: "Packages the active unit of work for a successor session. Claude Code uses a manual launcher handoff. Use when the owner says relay, handoff, context is full, or continue in a new session."
user-invocable: true
disable-model-invocation: false
---

# relay — cross-surface session continuity

> Governed by CHARTER. Bundle schema is versioned; breaking changes require a major version bump and a documented migration path. Bundles are append-only — a bad handoff cannot corrupt history. No fake data: metrics the skill cannot honestly compute are marked `"measured": false`.

This skill is the user-facing surface for session relay. The adapters describe how to pass a bundle to Claude Code, Cowork or Claude Chat. On Code, the continuation-brief writer supplies the separate input for session-start lineage.

## What this skill does

1. **Detects context pressure** against a configurable threshold (default `0.50` of the model limit).
2. **Packages the active unit-of-work** into a `relay/v1` handoff bundle — everything a fresh session needs to resume without loss.
3. **Initiates continuity** via the right surface adapter:
   - Code → write the bundle, generate a continuation brief from the project state, and give its path to the successor’s launcher. See the Code adapter for the command.
   - Cowork → write bundle + spawn via Cowork session primitive, else fall back to Chat pattern.
   - Chat → write bundle artifact + emit a paste-in resume prompt. **No auto-spawn. Stated honestly.**
4. **Validates resumption** on the receiving side via a deterministic self-check. A failing self-check refuses to continue and escalates — it does not silently drift.

## What this skill does NOT do

- **It does not auto-spawn a Chat session.** That primitive does not exist on claude.ai. Anyone who claims otherwise is lying.
- **It does not fabricate context percentages.** Each surface declares its measurement method; where only a heuristic exists, the bundle marks `"measured": false`.
- **It does not summarise `state.completed[]`.** Proofs stay verbatim. Summaries lose the evidence that makes handoff trustworthy.
- **It does not truncate `critical_facts`.** If a bundle is too large, split by objective. Never drop irreducibles.

## Usage

`/relay` — invoke manually (treated as `handover` mode; bypasses threshold).
`/relay --mode checkpoint` — thin snapshot, no spawn. Runs every N turns when auto-scheduled.
`/relay --mode relay` — full bundle + spawn/handoff (what fires at threshold).
`/relay --mode handover` — explicit user-invoked handoff (same as `relay`, bypasses threshold).
`/relay --threshold 0.65` — override threshold for this invocation (bounded `[0.30, 0.80]`).
`/relay --dry-run` — build the bundle and validate it, but do not spawn or write the live bundle path.
`/relay --resume <bundle_id>` — load a bundle and run the resumption protocol (used by successor sessions).

When the skill auto-activates (context-pressure, handoff intent, continuity request), it defaults to `relay` mode.

### Lightweight handoff (no bundle, no spawn)

> Folds in `mattpocock/skills` (productivity/handoff) — rewritten for NOMARK governance.

For a quick "write something down so another agent can pick this up" — no surface adapter, no successor spawn, no schema ceremony — use `/relay --mode checkpoint`. It writes a plain handoff doc to a path produced by `mktemp -t handoff-XXXXXX.md` (read the file before writing to it), and:

- **References artifacts, never copies them.** Do not duplicate content already captured in PRDs, plans, ADRs, issues, commits, or diffs — point to them by path or URL. The handoff carries pointers and irreducibles, not transcripts.
- **Suggests the skills** the next session should load (the `dependencies.skills` of a full bundle, in prose form).
- **Takes a focus argument.** If the invocation passes "what the next session is for", tailor the doc to that objective.

This is the floor; the full `relay/v1` bundle is the ceiling. Use checkpoint for cheap human-readable handoffs, `relay`/`handover` when the successor must resume verifiably.

## Trigger logic

Three modes, defaults stated:

| Mode | When it fires | What it writes | Spawns? |
|------|---------------|----------------|---------|
| `checkpoint` | Every N turns (default N=10) | Thin bundle (objective, timeline, pending) | No |
| `relay` | At threshold (default 0.50) | Full bundle | Yes (where supported) |
| `handover` | User-invoked | Full bundle | Yes (where supported) |

**Threshold config:** `relay.threshold_pct` in `.nomark/config.json`, bounded `[0.30, 0.80]`.
**Hard warning:** fires at `0.70` regardless of configured threshold — the skill refuses to let context run out silently.
**Drift multiplier:** if workspace drift score ≥ 7 (see CLAUDE.md), thresholds shift down by 0.10.

## Surfaces and honest constraints

Each adapter lives in `adapters/{surface}.md` and declares exactly what the surface can and cannot do. Summary:

### Claude Code — `adapters/code.md`
- **Filesystem:** full. Bundles written to `.claude/relay/{iso_ts}__{session_id}.json`.
- **Spawning:** **not wired — manual today.** The relay successor spawn is retired (`scripts/wave-spawn.cjs`), and the one registered `claude -p` launcher, `design-greenfield-trigger.cjs`, exports `NOMARK_BRIEF_PATH` for a greenfield brief with no relay leg. Relay therefore stops at the written brief: the lead runs `export NOMARK_BRIEF_PATH=<brief path>` by hand before the successor's `SessionStart`, using the path `scripts/relay-brief-writer.cjs` prints on stdout and repeats on stderr, and records the hop in `progress.md`. That export is the whole launcher contract — without it the successor's signed `session_started` records the launcher's omission by name instead of the predecessor. See `docs/reference/session-protocols.md`.
- **Context measurement:** **approximate**. Transcript token count against the known model limit. Bundle records `context.method: "transcript_token_estimate"` and `context.measured: true` with the ± margin. Not exact — named so.

### Cowork — `adapters/cowork.md`
- **Filesystem:** desktop user-scoped. Bundles written to `~/NOMARK/relay/{iso_ts}__{session_id}.json` (respects `COWORK_RELAY_DIR` override).
- **Spawning:** Cowork session primitive where the runtime exposes one. Falls back to the Chat adapter (paste-in) when the primitive is absent. Fallback is declared in the bundle, not hidden.
- **Context measurement:** same method as Code.

### Claude Chat (claude.ai) — `adapters/chat.md`
- **Filesystem:** **none across conversations.** Bundle is emitted as a downloadable artifact plus written to the Claude memory system.
- **Spawning:** **not programmatically possible.** The skill produces a one-line paste-in resume prompt. The user opens a new chat and pastes. This is stated in the skill description and restated in the adapter. There is no silent fallback that pretends otherwise.
- **Context measurement:** **heuristic only** (turn count, character totals). Bundle marks `context.measured: false` and declares the heuristic used. No fake percentages.

## Handoff bundle schema (`relay/v1`)

JSON, versioned, immutable once written. Unknown `schema_version` on load = hard rejection. All fields below are required unless marked optional.

```json
{
  "schema_version": "relay/v1",
  "bundle_id": "01JBWRELAYULIDEXAMPLE00",
  "parent_session": {
    "surface": "code | cowork | chat",
    "session_id": "string",
    "started_at": "2026-04-19T11:02:00Z",
    "model": "claude-opus-4-7",
    "threshold_hit": 0.51
  },
  "objective": "One sentence — the unit-of-work being relayed.",
  "scope": {
    "in":  ["explicitly in scope"],
    "out": ["explicitly NOT in scope — anti-scope saves the successor from drift"]
  },
  "timeline": [
    { "ts": "2026-04-19T11:04:12Z", "action": "read parser.rs", "outcome": "ok", "artifact_refs": ["src/parser.rs"] }
  ],
  "state": {
    "completed": [
      {
        "description": "what was finished",
        "proof": {
          "type": "file_sha | url | test_result | command_output",
          "value": "sha256:... | https://... | '12 passed, 0 failed' | pasted stdout"
        }
      }
    ],
    "pending": [
      { "description": "what is still to do", "next_action": "exact command / edit / question" }
    ],
    "decisions": [
      { "question": "...", "options": ["A", "B"], "resolution": "A", "rationale": "why" }
    ],
    "blockers": [
      { "description": "...", "options": ["option 1", "option 2"], "needs": "owner | peer | external" }
    ]
  },
  "files": [
    { "path": "relative/path.ts", "sha256": "hex", "role": "touched | read | target" }
  ],
  "dependencies": {
    "skills": ["relay", "autopilot"],
    "mcp_servers": ["Linear"],
    "tools": ["Bash", "Edit"]
  },
  "critical_facts": [
    "Irreducible facts. If the next session forgets these, it fails.",
    "Written verbatim. Never summarised. Never truncated."
  ],
  "resume": {
    "first_action": "The exact first thing the new session must do.",
    "self_check": [
      { "assert": "file_exists", "args": { "path": "src/parser.rs" } },
      { "assert": "sha256_matches", "args": { "path": "src/parser.rs", "sha256": "hex" } },
      { "assert": "command_exit_zero", "args": { "cmd": "npm run typecheck" } }
    ],
    "abort_conditions": [
      "Any self_check fails.",
      "critical_facts cannot be replayed verbatim.",
      "Parent session's pending actions conflict with newly-observed repo state."
    ]
  },
  "context": {
    "method": "transcript_token_estimate | heuristic_turn_count",
    "measured": true,
    "value": 0.51,
    "margin": 0.05,
    "model_limit_tokens": 200000
  }
}
```

### Required invariants
- `schema_version` hard-locked to `relay/v1` for this major version.
- `bundle_id` is a ULID — sortable, collision-resistant, timestamp-embedded.
- `critical_facts` is non-empty. An empty array = bundle rejected on load.
- `resume.self_check` is non-empty. A handoff with no verification is not a handoff.
- `state.completed[].proof` is required and non-null. No "trust me" completions.
- **No duplicated artifacts.** Content already captured in PRDs, plans, ADRs, issues, commits, or diffs is referenced by path/URL in `dependencies` or `critical_facts` — never pasted into the bundle. The bundle carries pointers and irreducibles, not copies.

## Resumption protocol

The receiving session, invoked with `/relay --resume <bundle_id>`, must:

1. **Load** the bundle. If `schema_version` is unknown → **fail loudly**, do not partially consume.
2. **Run** `resume.self_check`. On any failure → **refuse to continue**, escalate to user, write the failure reason to `.nomark/briefs/relay-failures/{bundle_id}.json`.
3. **Replay** `critical_facts` into working context verbatim.
4. **Announce** exactly: `"Resumed from {bundle_id}. Next action: {resume.first_action}."`
5. **Do not re-do** anything in `state.completed[]`. Re-doing completed work with proof is an S2 integrity breach.
6. **Proceed** from `resume.first_action`.

## Governance guarantees

- **RFC-gated schema changes.** Bundle schema is versioned; breaking changes require a new major version (`relay/v2`) and a documented migration path. See `examples/v1-to-v2-migration.md`.
- **Append-only bundles.** Once written, never edited. A bad handoff is diagnosable, not destructive.
- **No fake data.** If a surface cannot honestly compute context percentage, `context.measured: false` and the heuristic is named.
- **Failure-mode audit.** Every claimed capability has a named silent-failure mode and a surfacing mechanism. See "Hostile Critic review" below.
- **Code lineage.** The skill writes its `relay/v1` bundle under `.claude/relay/`. The [Code adapter](adapters/code.md) generates the version-2.0 continuation brief from project state and passes its path to the launcher.

## Interaction with existing hooks

- **Relay notifier.** When enabled, the hook reads a version-2.0 continuation brief after a matching `Write` tool event. Generating the file inside the Node process does not emit that event.
- **Graph portfolio sync:** `.claude/relay/` is **not** auto-synced to portfolio (bundles may contain session-private paths). Only the notifier's summary entry in `.nomark/metrics/relay-log.jsonl` syncs.
- **Peer graph:** cross-session resume events log to `.nomark/peers/graph.json` with `role: "relay"`.

## Acceptance criteria

This skill is done when:

1. A Claude Code session at 50% context writes a valid `relay/v1` bundle; the operator starts a fresh session with the continuation-brief path exported and runs the bundle’s resumption self-check on a non-trivial mid-flight task (multi-file refactor).
2. A Chat session at its heuristic threshold produces a downloadable bundle + paste-in resume command; pasting into a new chat recovers the objective and completed work **without invention** (hostile critic checks: successor cannot mention anything not in `critical_facts` or `state.completed[]`).
3. A Cowork session round-trips the same behavior via the Cowork adapter, or cleanly falls back to the Chat pattern with the fallback declared in the bundle.
4. A deliberately corrupted bundle (bad JSON, unknown schema, empty `critical_facts`, missing `resume.self_check`) is **rejected on load** — not partially consumed.
5. The skill description and each adapter honestly name what that surface cannot do.

## Hostile Critic review — what this will break first

A capability promise without a failure-mode audit is marketing, not engineering. Here is what breaks first and how it gets surfaced:

| Failure mode | Silent symptom | Surfacing mechanism |
|---|---|---|
| Context % is an estimate, not ground truth | Threshold fires at 62% or 38% actual | `context.measured` + `margin` in bundle; owner sees both in notifier log |
| Chat user forgets to paste the resume prompt | Successor chat "resumes" but has no bundle → invents | Paste-in prompt leads with a self-check that fails closed if no bundle is in memory |
| Cowork spawn primitive exists but misbehaves | Successor starts, half-loads, appears healthy | Adapter records `spawn_method` in bundle; self-check asserts successor can read the exact `bundle_id` before proceeding |
| Successor runs on stale repo (user switched branches) | Self-check passes on file existence, fails on SHA | `sha256_matches` assertion is mandatory, not optional, for every `files[]` entry with `role: "target"` |
| Bundle grows unbounded for long-running work | Serialization slow, truncation by storage layer | Size cap (2MB soft, 5MB hard) enforced at write time; oversize triggers "split by objective" path, not silent truncation |
| `critical_facts` dropped by a well-meaning refactor | Successor misses an irreducible constraint | Schema validator requires non-empty array; CI rejects bundles with empty `critical_facts` |
| `schema_version` drift across harness versions | `relay/v1` bundle opened by `relay/v2` successor | Major-version mismatch = hard rejection. Migration is explicit, not inferred. |
| Code continuation reaches its depth limit | The next session starts despite the limit | Inspect the writer’s depth and trust warnings before handing the pending brief to the operator |
| Chat bundle leaks secrets into downloadable artifact | User sends sensitive data to a new chat | Governance-capture hook scans bundle for secrets at write time; hit = bundle refused, not redacted |
| Multiple concurrent relays from same session | Two successors, divergent state | `bundle_id` is ULID + `parent_session.session_id` lock; second concurrent relay in same session requires `--force` with logged reason |

The skill does not promise these won't happen. It promises they won't happen silently.

## Files

- `SKILL.md` — this file (manifest + contract)
- `adapters/code.md` — Claude Code adapter
- `adapters/cowork.md` — Cowork adapter
- `adapters/chat.md` — Claude Chat adapter
- `examples/bundle-example.json` — filled realistic bundle
- `examples/v1-to-v2-migration.md` — schema evolution pattern

## Anti-patterns this skill rejects

- Claiming cross-surface auto-spawn in Chat. It does not exist.
- Using a single `context_pct` number across surfaces without declaring the measurement method per surface.
- Summarising `state.completed[]`. Proofs stay verbatim.
- Truncating `critical_facts` to save tokens. Split by objective instead.
- "Resuming" without running the self-check. A handoff without verification is not a handoff.
