# Adapter — Cowork

## Capabilities (honest)

| Capability | Supported | Notes |
|---|---|---|
| Persistent filesystem write | **Yes** | User-desktop scoped, `~/NOMARK/relay/` |
| Programmatic session spawn | **Conditional** | Where Cowork runtime exposes a session primitive; otherwise falls back to the Chat paste-in pattern |
| SessionStart hook | **Conditional** | Available when spawn primitive is used; unavailable in fallback mode |
| Exact context measurement | **No — approximate** | Same transcript-token-estimate method as Code |
| Cross-device handoff (same user) | **Yes** | Via portfolio sync of summary-only metadata; full bundle stays local |

## Write path

- Default: `~/NOMARK/relay/{iso_ts}__{session_id}.json`
- Override: `COWORK_RELAY_DIR` env var
- Mode: `0600`
- Atomicity: write to `.tmp`, fsync, rename.

## Spawn behaviour

The adapter asks the Cowork runtime whether a session-spawn primitive is currently exposed.

**If yes** (programmatic spawn available):
- Uses the Cowork-native spawn with `/relay --resume {bundle_id}` as the entry command.
- Bundle records `parent_session.spawn_method: "cowork_native"`.
- Successor runs the same SessionStart-style self-check as the Code adapter.

**If no** (fallback):
- Adapter does **not** pretend to spawn. It writes the bundle, then emits the Chat-style paste-in resume prompt.
- Bundle records `parent_session.spawn_method: "chat_fallback"` — the fallback is declared in the bundle, never hidden.
- The notifier log surfaces the fallback so the owner sees it explicitly rather than discovering it mid-handoff.

## Context measurement

Same as Code:
- **Method:** `transcript_token_estimate`
- **Declared margin:** ±5 percentage points
- **Trigger evaluation:** `value + margin >= threshold`

## Resumption self-check (Cowork-specific)

Universal assertions plus:
- `cowork_workspace_matches` — asserts the active Cowork workspace ID matches the parent session's recorded workspace. Catches the case where a user opens a different Cowork workspace and tries to resume the wrong bundle.
- `home_dir_writable` — asserts `~/NOMARK/relay/` is writable (runtime check, not just existence — catches permission drift after OS updates).

When the `chat_fallback` spawn_method is recorded, the successor runs the Chat adapter's assertions too (memory replay, bundle-id echoing).

## Hook integration

- Same relay-notifier and governance-capture integrations as Code.
- Graph portfolio sync treats the bundle path as local-only (not synced). Only the notifier summary syncs.
- Peer graph logs the Cowork ↔ (Cowork | Chat) hop with `role: "relay"`.

## Silent-failure surfacing (Cowork)

| Failure | How it surfaces |
|---|---|
| Cowork runtime changed its spawn API between sessions | Adapter's primitive-probe returns "not available" → adapter falls back to Chat pattern → bundle records `spawn_method: "chat_fallback"` → owner sees the fallback in the notifier log |
| User opened a different Cowork workspace before resuming | `cowork_workspace_matches` self-check fails → successor aborts with escalation |
| `~/NOMARK/relay/` is on a filesystem that's read-only (encrypted backup, network disk hiccup) | Write phase errors out before spawn → skill reports write failure, no bundle emitted |
| Portfolio-sync tries to ship the full bundle (regression) | Sync hook skip-list includes `.claude/relay/` and `~/NOMARK/relay/` — regression would surface as an unexpected portfolio commit, audited by graph-portfolio-sync |

## Example invocation

```bash
# Parent session at threshold:
# → writes ~/NOMARK/relay/2026-04-19T11-02-00Z__cowork_sess_xyz.json
# → probes Cowork spawn primitive:
#    available → spawns successor via cowork runtime
#    unavailable → emits paste-in resume prompt (Chat fallback), bundle records spawn_method: "chat_fallback"

# Successor (native spawn path):
# → loads bundle
# → runs self-check including cowork_workspace_matches
# → announces: "Resumed from {bundle_id}. Next action: ..."
```
