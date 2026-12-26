# knight

Declarative agent control plane. One YAML file drives the whole hook lattice.

Named to avoid clashing with the existing `kitt` namespace — `knight` is the
harness, KITT remains the ledger domain.

## Files

| File | Role |
|---|---|
| `SKILL.md` | Wires six hook events to the shim. Do not edit. |
| `knight` | The shim. Every event routes here; reads `knight.yml`. |
| `knight.yml` | The only file you edit. |

## Install

```
cp -r knight ~/.claude/skills/knight          # user-scoped
# or, to version it with the repo:
cp -r knight <repo>/.claude/skills/knight

chmod +x ~/.claude/skills/knight/knight
cp knight/knight.yml <repo>/knight.yml        # spec lives at repo root
```

Requires PyYAML (`pip install pyyaml`), a trusted workspace, and hooks not
restricted by `disableAllHooks` / `allowManagedHooksOnly`.

## Spec resolution order

1. `$KNIGHT_ROOT/knight.yml`
2. `$CLAUDE_SKILL_DIR/knight.yml`
3. `./knight.yml` (cwd)

Point `KNIGHT_ROOT` at your repo root if the skill is installed user-scoped.

## The four sections

`knight.yml` has exactly four blocks, because a harness has exactly four
control points:

- **breadth** — effort, workflow opt-in, size guideline, token budget
- **entry** — invariants and live state injected as `additionalContext`
- **step** — `PreToolUse` denials, `PostToolUse` context injection
- **exit** — the convergence predicate; the turn cannot end until it is green

Only **exit** changes the class of the system. Entry and step make an agent
better behaved; exit makes it convergent.

## Exit gate contract

Each check runs as a shell command. Non-zero exit = failing. On any failure the
hook returns `{"decision": "block", "reason": ...}` with the captured output and
your `remedy` text, and the model is re-invoked.

`max_iterations` is a circuit breaker: once hit, knight stops blocking and hands
back to a human rather than looping forever. Per-session counter lives in
`$TMPDIR/knight-state/<session_id>.iter` and is cleared on `SessionStart` and on
a fully green pass.

## Testing a rule without a session

```
KNIGHT_ROOT=$PWD ./knight hook PreToolUse <<'EOF'
{"session_id":"t","tool_name":"Bash","tool_input":{"command":"rm -rf /"}}
EOF
```

## YAML gotcha

PyYAML follows YAML 1.1: bare `on:`, `off:`, `yes:`, `no:` parse as booleans.
That is why step rules use `event:` rather than `on:`. Quote those words if you
ever need them as keys.

## NOMARK adaptation (2026-07-27)

Owner-supplied drop, incorporated on owner instruction. Deviations from the
drop's example spec, all in the repo-root `knight.yml` (the skill dir ships
no spec on purpose — the repo owns its gates):

- `exit.max_iterations: 2` — CHARTER Article II escalate-before-looping.
- Exit checks are this repo's fast invariants (registry-check,
  ndo-harness-check, harness-sim --dry-run; ~3s total), never heavy suites.
- The destructive-Bash rule is scoped `field: tool_input.command` — matching
  the JSON-serialized tool_input broke `$`-anchored regexes (found by test).
- The ledger denial guards `.nomark/{audit,metrics/trust}/*.jsonl`
  (append-only governance ledgers) instead of the KITT `ledger/*.lock`.
- `--force-with-lease` is deliberately NOT denied; bare `--force` is.
- Bash denials are anchored to command position (`(?im)(?:^|[;&]|\|\||&&)\s*`)
  so commit messages, echo arguments, and heredoc bodies that merely mention
  a dangerous command do not trip the rule. The drop's bare `DROP TABLE`
  substring rule was removed — migrations go through the Supabase MCP here,
  and the substring match was pure false-positive surface.
- The ledger denial targets canonical paths only and excludes `/tmp/`,
  `__tests__`, and `fixtures/` so test fixtures stay writable.
- `knight.yml` itself is deny-guarded against Write|Edit: a gated agent must
  not be able to disarm its own gate mid-session. Policy edits are owner
  actions taken outside the gated session.

Shim changes relative to the drop (adversarially reviewed by a 4-agent
workflow panel, 13 findings, all applied):

- Iteration counters are keyed `<session>.<event>.<agent_id>.iter` —
  SubagentStop chains can never reset or consume the main Stop budget
  (matches the harness's per-event `stop_hook_active` scoping).
  SessionStart glob-clears all counters for the session.
- Exit checks run with `cwd=SPEC_DIR` (the loaded knight.yml's directory),
  so the gate works when the harness invokes hooks from a foreign cwd.
- A check that times out is a RED check, not a crash.
- Gate events fail CLOSED: if the spec is unreadable (broken YAML, missing
  PyYAML), PreToolUse denies and Stop/SubagentStop block with the error —
  a guard that fails open is no guard. SessionStart/PostToolUse fail soft.
- The give-up message instructs writing a BLOCKED entry to progress.md and
  escalating (CHARTER Art. II), not just "human needed".

Shim behavior verified standalone 2026-07-27: 26-case matrix — deny/allow
(incl. the false-positive repros above), breadth injection, green gate from
repo root and foreign cwd, red gate block→block→hand-to-human at exactly 2
iterations, Stop/SubagentStop counter isolation, fail-closed on broken spec.
Evidence: `.nomark/evidence/2026-07-27-knight-incorporation.md`.
