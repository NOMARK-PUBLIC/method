---
name: fork
description: "Parks work noticed mid-session as a resurfacing brief in .nomark/briefs, then returns to the current task. Use when told fork this, park this, note that for later, or we should fix X but not now."
user-invocable: true
disable-model-invocation: false
---

# Fork — Park It and Return

Work noticed mid-session either derails the current task or is lost. A fork
does neither: it parks the work as a record plus a build spec in
`.nomark/briefs/`, and the session returns to what it was doing.
`.nomark/briefs/` is tracked by git, so fork records survive across sessions,
clears, and machines.

## The Discipline

1. **Park, don't work.** A fork must cost the current task nothing. Never
   start the forked work now — not "just a quick look", not a one-line fix.
   Create the fork, then return to the task in progress.
2. **Write the spec for a cold session.** The picking-up session has NO memory
   of this one. Fill all four sections of the spec — 'What this is', 'Why it
   was deferred', 'Where the work starts' (files/functions/line numbers),
   'Acceptance' — with everything it needs and nothing it can't verify.
3. **Forks resurface every session until archived.** The session-start
   injector surfaces every open fork whose `resurface_at` has passed. Snooze
   pushes one out; only `archive` silences it for good.

## Commands

```
node scripts/fork.cjs create --title "..." [--project <repo-relative area>] [--spec-file <path>]
node scripts/fork.cjs list
node scripts/fork.cjs snooze <slug> <days>
node scripts/fork.cjs archive <slug>
```

- `create` writes `.nomark/briefs/fork-<slug>.json` (the record) and
  `fork-<slug>.md` (the spec). With `--spec-file`, that file's content becomes
  the spec — it must already contain the four sections. Without it, a TODO
  template is written: fill the four sections immediately, then return to the
  task.
- `snooze` pushes `resurface_at` forward; `archive` flips `status` to
  `archived`. Neither ever touches the spec body.

## Rules

- Never work a fork in the session that created it — park and return.
- Never leave a template spec unfilled — an empty spec is a lost fork.
- Archive only when the work is done or deliberately dropped; say which.

ARGUMENTS: $ARGUMENTS
