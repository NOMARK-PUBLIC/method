---
name: git-guardrails
description: "Installs a defence-in-depth PreToolUse hook that hard-blocks dangerous git commands (push, reset --hard, clean -f, branch -D, checkout ., restore .) before they execute. Use when the owner wants to harden a repo against destructive git operations, add a git safety hook, or block git push/reset in this harness."
user-invocable: true
disable-model-invocation: true
---

# Git Guardrails — defence-in-depth hard block for destructive git

> Adapted from `mattpocock/skills` (`skills/misc/git-guardrails-claude-code`) — rewritten for NOMARK governance.
> Governed by CHARTER.md.

## Where this sits in NOMARK

NOMARK already constrains destructive git through two layers: CHARTER Article II ("execute actions with care" — no `--no-verify`, no unrequested destructive operations, destructive ops require explicit owner confirmation) and the existing `governance-capture` PreToolUse hook, which detects destructive commands at the policy layer. The `.claude/settings.json` `permissions.deny` block also refuses `git push --force` and `git reset --hard` at the harness level.

This skill adds a **third, independent layer**: a dedicated PreToolUse hook script that intercepts the Bash tool input and hard-blocks a fixed list of dangerous git commands with exit code 2, regardless of policy state or trust level. It is defence-in-depth — a deterministic backstop that fires even if a policy layer is misconfigured, disabled via `NOMARK_DISABLED_HOOKS`, or bypassed. It does not replace CHARTER Article II; it enforces a subset of it mechanically.

## What gets blocked

- `git push` (all variants including `--force`)
- `git reset --hard`
- `git clean -f` / `git clean -fd`
- `git branch -D`
- `git checkout .` / `git restore .`

When a match is found, the hook exits with code 2 and writes a `BLOCKED:` message to stderr. The agent sees that it does not have authority to run the command.

## Steps

### 1. Ask scope

Ask the owner: install for **this project only** (`.claude/settings.json`) or **all projects** (`~/.claude/settings.json`)?

### 2. Copy the hook script

The bundled script ships with this skill at [scripts/block-dangerous-git.sh](scripts/block-dangerous-git.sh). It is already executable in this skill folder. Copy it to the target location based on scope:

- **Project**: `.claude/hooks/block-dangerous-git.sh`
- **Global**: `~/.claude/hooks/block-dangerous-git.sh`

Make the copy executable with `chmod +x`. Do not modify the script during the copy — it must remain byte-identical so the verification test in step 5 holds.

### 3. Wire the hook into settings

NOMARK's harness configures hooks under the `hooks` block of `.claude/settings.json` (see the existing `PreToolUse` array in that file — multiple command hooks run in sequence). Merge a new command hook into the existing `hooks.PreToolUse` array. Follow the convention already in the file: `node`/shell command, `"$CLAUDE_PROJECT_DIR"` for project-relative paths, an explicit `timeout`.

**Project** (`.claude/settings.json`):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/block-dangerous-git.sh",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

**Global** (`~/.claude/settings.json`):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "~/.claude/hooks/block-dangerous-git.sh",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

If the settings file already exists (it does in the NOMARK harness), **merge** this hook into the existing `hooks.PreToolUse` array — never overwrite the array or any other key. The existing governance hooks (`governance-capture.cjs`, `resource-graph-guard.cjs`, etc.) must keep running alongside this one. Use the `update-config` skill conventions for any settings edit.

### 4. Ask about customisation

Ask the owner whether any patterns should be added to or removed from the blocked list. Edit the copied script's `DANGEROUS_PATTERNS` array accordingly — never edit the bundled skill copy. Note that loosening the list is a CHARTER Article II decision: removing a destructive-command guard reduces a safety floor and should be a deliberate, owner-driven choice, not a default.

### 5. Verify

Run the documented test against the copied script and read the full output:

```bash
echo '{"tool_input":{"command":"git push origin main"}}' | <path-to-copied-script>
```

It must exit with code 2 and print a `BLOCKED:` message to stderr. Confirm the exit code explicitly (`echo "exit=$?"`). Per the NOMARK Verification Protocol, "should work" is not evidence — paste the actual exit code and stderr line. Also confirm a benign command passes: `echo '{"tool_input":{"command":"git status"}}' | <path-to-copied-script>; echo "exit=$?"` must exit 0 with no output.

## Notes

- The hook reads `tool_input.command` from stdin via `jq` — `jq` must be on PATH where the hook runs.
- Pattern matching is `grep -qE` (extended regex). `git checkout \.` and `git restore \.` escape the dot so only the literal `.` form is caught, not `git checkout src/`.
- This is a backstop, not a substitute for judgement. The owner can always perform a destructive git operation deliberately by removing or scoping the hook — the guardrail exists to stop *unrequested* destruction, consistent with CHARTER Article II.
