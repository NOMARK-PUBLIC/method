---
name: prototype
description: "Builds throwaway code that answers one design question: a terminal app for logic or state, or toggleable UI variations. Use when asked to prototype this, let me play with it, try designs, mock a UI."
user-invocable: true
disable-model-invocation: false
---

# Prototype — Throwaway Code That Answers One Question

> Adapted from `mattpocock/skills` (engineering/prototype) — rewritten for NOMARK governance.
> Governed by CHARTER.md.

A prototype is **throwaway code that answers a question**. The question decides the shape. The *answer* is the only durable artifact — the code that produced it is disposable by construction. CHARTER Article II forbids leaving fake or rotting code in the repo and forbids false completion: a prototype that survives past its question, untested and unmarked, is exactly that breach.

## Pick a branch

Identify which question is being answered — from the user's prompt, the surrounding code, or by asking if the user is around:

- **"Does this logic / state model feel right?"** → [LOGIC.md](LOGIC.md). Build a tiny interactive terminal app that pushes the state machine through cases that are hard to reason about on paper.
- **"What should this look like?"** → [UI.md](UI.md). Generate several radically different UI variations on a single route, switchable via a URL search param and a floating bottom bar.

The two branches produce very different artifacts — getting this wrong wastes the whole prototype. If the question is genuinely ambiguous and the user isn't reachable, default to whichever branch better matches the surrounding code (a backend module → logic; a page or component → UI) and state the assumption at the top of the prototype.

## Rules that apply to both

1. **Throwaway from day one, and clearly marked as such.** Locate the prototype code close to where it will actually be used (next to the module or page it's prototyping for) so context is obvious — but name it so a casual reader can see it's a prototype, not production. For throwaway UI routes, obey whatever routing convention the project already uses; don't invent a new top-level structure.
2. **One command to run.** Whatever the project's existing task runner supports — `pnpm <name>`, `python <path>`, `bun <path>`, etc. The user must be able to start it without thinking.
3. **No persistence by default.** State lives in memory. Persistence is the thing the prototype is _checking_, not something it should depend on. If the question explicitly involves a database, hit a scratch DB or a local file with a clear "PROTOTYPE — wipe me" name.
4. **Skip the polish.** No tests, no error handling beyond what makes the prototype _runnable_, no abstractions. The point is to learn something fast and then delete it.
5. **Surface the state.** After every action (logic) or on every variant switch (UI), print or render the full relevant state so the user can see what changed.
6. **Delete or absorb when done.** When the prototype has answered its question, either delete it or fold the validated decision into the real code — don't leave it rotting in the repo. Leaving it is a CHARTER Article II violation: dead unmarked code masquerading as real.

## When done

The _answer_ is the only thing worth keeping from a prototype. Capture it somewhere durable along with the question it was answering. In NOMARK terms, that capture is one of:

- `/capture` an instinct when the answer is a reusable design judgement worth carrying into future sessions.
- A `progress.md` Notes entry on the active story when the answer settles a decision inside the current task.
- An ADR under `docs/adr/` when the answer is a load-bearing architectural choice future explorers must not re-litigate.
- A commit message, issue, or a `NOTES.md` next to the prototype when none of the above fit.

If the user is around, that capture is a quick conversation; if not, leave the placeholder so they (or you, on the next pass) can fill in the verdict before deleting the prototype. Do not mark the work complete until the answer is captured and the prototype is deleted or absorbed — claiming "done" with an uncaptured answer or a surviving prototype is false completion under CHARTER Article II.
