# Adapter — Claude Chat (claude.ai)

## Capabilities (honest)

| Capability | Supported | Notes |
|---|---|---|
| Persistent filesystem write | **No — none across conversations** | Bundle lives in Claude memory system + downloadable artifact |
| Programmatic session spawn | **No** | This does not exist on claude.ai. The skill does not pretend otherwise. |
| SessionStart hook | **No** | Resumption is triggered by the user pasting the resume prompt |
| Exact context measurement | **No — heuristic only** | Turn count, character totals. Bundle marks `context.measured: false`. |
| Cross-device handoff | **Yes (via Claude memory)** | If memory is enabled on the user's account |

**The Chat adapter is the most constrained of the three. That is not a bug — it is a surface limit. Pretending otherwise would violate CHARTER Article II (no fake data, no false completion).**

## "Write" path

Chat has no user filesystem. Two storage channels, used together:

1. **Claude memory system** — the full `relay/v1` bundle is written using the memory tool under a key of the form `relay:bundle:{bundle_id}`. This is the canonical copy for cross-conversation resumption.
2. **Downloadable artifact** — the same bundle is emitted as a JSON artifact the user can download, keep, or paste into another client. Stored outside Claude's control, so it survives memory resets.

Both paths are produced. Neither is sufficient alone: memory can be cleared; artifacts can be lost. Redundancy is the point.

## Spawn behaviour — **there is no spawn**

The skill does not auto-open a new chat. It cannot. claude.ai does not expose that primitive.

Instead, the adapter produces two things for the user:

1. **A one-line paste-in resume prompt**, e.g.:
   ```
   /relay --resume 01JBWRELAYULIDEXAMPLE00
   ```
   The user opens a new chat and pastes this. The new session reads the bundle from memory, runs the self-check, and proceeds.

2. **A fallback prompt that contains the bundle inline**, for the case where memory is not available in the new session (different device without memory sync, memory disabled, etc.). This prompt is explicitly labeled as the fallback — it tells the user "paste this if the first prompt's self-check aborts with `bundle_not_in_memory`."

## Context measurement

- **Method:** `heuristic_turn_count`
- **Computation:** `(current_turn_count × avg_chars_per_turn) / heuristic_chat_budget`
  - `heuristic_chat_budget` is a conservative constant the skill declares explicitly, not a fabricated model limit.
- **`context.measured` is set to `false`.** The value is a heuristic, not a measurement, and the bundle says so.
- **Hard warning at heuristic 0.70** — identical to other surfaces, applied against the heuristic rather than a real percentage.

## Resumption self-check (Chat-specific)

The successor chat runs these assertions. Any failure aborts.

- `bundle_in_memory` — asserts the memory tool returns a bundle matching `bundle_id` from the paste-in prompt. If missing → fail closed, tell user to use the inline fallback prompt.
- `bundle_id_echoed` — asserts the bundle's `bundle_id` matches the value in the paste-in prompt. Catches the case where memory has a stale or divergent bundle.
- `critical_facts_replayable` — asserts every item in `critical_facts` can be stated verbatim by the successor. This closes the loophole where a model "summarises" during replay.
- `no_invention_gate` — the successor is explicitly forbidden to mention any project detail that is not in `critical_facts`, `state.completed[]`, or `state.pending[]`. A violation is the hostile-critic failure case: "successor confidently describes work that never happened."

## Hook integration (none, honestly)

Chat does not run NOMARK hooks. The skill does not pretend it does.

- No relay-notifier firing — the notifier log entry is produced in-conversation and the user is told to save it if they want a record.
- No governance-capture pre-write scan — the skill runs a lightweight secret-pattern check in-conversation before writing the bundle. A hit refuses the write. This is less robust than the filesystem hook but it is not nothing, and it is named as a weaker guarantee.
- No portfolio sync.

## Silent-failure surfacing (Chat)

| Failure | How it surfaces |
|---|---|
| User never pastes the resume prompt | New chat has no bundle reference → any question about "the work" fails because `no_invention_gate` holds the line. Successor must ask the user for a bundle rather than confabulate. |
| Claude memory is disabled on the account | `bundle_in_memory` self-check fails → successor tells the user to use the inline fallback prompt |
| Memory is enabled but the bundle has been cleared | Same failure mode as above → inline fallback is the remedy |
| User pastes the resume prompt into a different Claude product (different account, org tier, etc.) | Memory lookup returns no match → inline fallback |
| Downloadable artifact contains secrets | In-conversation secret-scan runs at bundle-write time; hit refuses the write. Weaker than the filesystem hook — disclosed as such. |
| User edits the downloaded bundle before pasting | Schema validator catches structural tampering; content tampering is not detected (acknowledged limit, not hidden) |

## The paste-in resume prompt (template)

```
/relay --resume {bundle_id}
```

Followed by a one-line reminder:

```
If the new chat replies "bundle_not_in_memory", paste the fallback prompt
you downloaded with the bundle instead.
```

## The inline fallback prompt (template)

```
/relay --resume-inline
<paste full bundle JSON here>
```

The successor chat validates the inline JSON the same way as a memory-loaded bundle, runs the identical self-check, and proceeds. The only difference is provenance, which the bundle's `parent_session.spawn_method: "chat_inline_fallback"` records.

## Example flow

1. Parent chat hits heuristic threshold → skill assembles `relay/v1` bundle.
2. In-conversation secret scan: clean.
3. Skill writes bundle to memory (`relay:bundle:01JBWRELAYULIDEXAMPLE00`) and emits JSON as a downloadable artifact.
4. Skill shows the paste-in resume prompt and the fallback prompt, and explicitly states: "I cannot open a new chat for you. Open one and paste the first prompt."
5. User opens a new chat, pastes.
6. New chat reads bundle from memory, runs self-check, replays `critical_facts`, announces `Resumed from 01JBWRELAYULIDEXAMPLE00. Next action: ...`.
7. If step 6 fails at `bundle_in_memory`, user pastes the fallback prompt with the bundle JSON.
