# Adapter — Claude Code

## Capabilities (honest)

| Capability | Supported | Notes |
|---|---|---|
| Persistent filesystem write | **Yes** | Workspace-scoped, git-tracked or not per path |
| Launcher contract (no spawn) | **Manual** | The relay successor spawn is retired (`scripts/wave-spawn.cjs`). The writer prints the brief path; the launcher runs `export NOMARK_BRIEF_PATH=<path>` before the successor's `SessionStart`. This repo performs no relay spawn |
| SessionStart lineage hook | **Yes**, when installed and enabled | Reads `NOMARK_BRIEF_PATH` and records predecessor evidence. Run the bundle self-check as part of `/relay --resume`. |
| Exact context measurement | **No — approximate** | Transcript token estimate against known model limit |
| Cross-machine handoff | **No (same user, same filesystem)** | Portfolio sync ships summaries, not bundles |

## Write path

- Default: `.claude/relay/{iso_ts}__{session_id}.json`
- Override: `RELAY_BUNDLE_DIR` env var
- Mode: `0600` (owner read/write only — bundles may reference session-private paths)
- Atomicity: write to `.tmp`, fsync, rename. Partial writes are invisible.

## Context measurement

- **Method:** `transcript_token_estimate`
- **Computation:** sum of tokens across the conversation transcript (tiktoken-equivalent for the active model) ÷ `model_limit_tokens`.
- **Declared margin:** ±5 percentage points. Recorded in `context.margin: 0.05`.
- **Trigger evaluation:** compare `context.value` to `relay.threshold_pct`. If `value + margin >= threshold`, fire — err on the side of relaying slightly early rather than crashing into the limit.

## Resumption self-check (Code-specific assertions)

Beyond the universal assertions (`file_exists`, `sha256_matches`, `command_exit_zero`), the Code adapter supports:

- `git_head_matches` — asserts `HEAD` SHA matches the parent session's recorded SHA. If the user has moved branches, this trips the abort.
- `progress_md_story_active` — asserts the `IN PROGRESS` story in `progress.md` matches `objective`. Catches the case where the user restarted work on a different story between sessions.
- `npm_typecheck_clean` / `cargo_check_clean` / language-appropriate static check — asserts baseline health.

## Hook integration

- For session lineage, generate the continuation brief with the writer below. It reads the feature, PRD and project state and prints the resulting version-2.0 brief’s path on stdout.
- The relay notifier accepts a `Write` tool event for a version-2.0 brief under `.nomark/briefs/relay-*.json`. Running the writer as a shell command does not emit that event.

## Silent-failure surfacing (Code)

| Failure | How it surfaces |
|---|---|
| Disk full mid-write | Atomic rename never happens → no `relay/v1` bundle visible → skill reports write failure to user |
| Launcher never exports `NOMARK_BRIEF_PATH` | The successor's signed `session_started` carries `predecessor_source: no declared brief — launcher did not export NOMARK_BRIEF_PATH`, and the relay lineage reader shows the row as Inferred or Absent, never Reported |
| User switched branches between parent and successor | `git_head_matches` self-check fails → successor aborts with escalation |
| Transcript token estimate off by a wide margin | Margin is declared in bundle; post-hoc audit can detect systemic drift and retune |

## Example invocation

From the governed project root, set the feature slug, repo-relative PRD path, current relay depth and actual parent session ID. Run this in the shell that will launch the successor:

```bash
unset NOMARK_BRIEF_PATH
if brief_path="$(node scripts/relay-brief-writer.cjs \
  --feature "$FEATURE_SLUG" --prd "$PRD_PATH" \
  --depth "$RELAY_DEPTH" --session "$PARENT_SESSION_ID")" && [ -n "$brief_path" ]; then
  export NOMARK_BRIEF_PATH="$brief_path"
  # Review the writer's messages and start the successor manually from this shell.
fi
```

If no stories remain, the writer prints no path and there is no continuation to launch. In the successor, invoke `/relay --resume <bundle_id>` to run the self-check against the separately saved `relay/v1` bundle.
