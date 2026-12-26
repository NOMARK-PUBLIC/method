---
name: git-worktrees
description: "Worktree lifecycle: isolated checkout, isolation proof, integrate, retire. Use when stories build in parallel, ship integrates branches, or isolation worktree. For commit-PR use infra-git-workflow."
user-invocable: false
disable-model-invocation: false
---

# Git Worktrees — Isolated Workspace Management

One unit of work, one directory. A worktree gives every branch its own
checkout, so parallel stories never share mutable state — no branch switching
under a running session, no half-staged files bleeding between tasks, no two
agents editing the same working tree. This skill governs the whole workspace
lifecycle: placement, creation, isolation proof, integration, retirement.

## Activation

- The `plan` stage dispatches parallel stories that will be built concurrently.
- A branch needs to be built, tested, or reviewed without disturbing the
  checkout the current session is standing in.
- The `ship` stage integrates completed story branches back to the mainline.
- A worker was spawned with `isolation: worktree` and must prove it before
  acting (CHARTER Article XII).

## Placement

1. If the repo already has a worktree root (`.worktrees/`, `worktrees/`, or a
   location documented in CLAUDE.md), use it — never invent a second
   convention beside an existing one.
2. Otherwise default to a project-local `.worktrees/` and confirm with the
   owner only if the repo's layout makes that questionable.
3. A project-local root must be invisible to git BEFORE anything is created
   inside it. Probe, don't assume:

```bash
ROOT=.worktrees   # the root chosen above, not an assumed default
git check-ignore -q "$ROOT/" || {
  echo "$ROOT/" >> .gitignore
  git add .gitignore && git commit -m "chore: ignore worktree root"
}
```

Probe the directory you actually chose: ignoring `.worktrees/` says nothing
about `worktrees/`. A root outside the repo needs no probe (`git check-ignore`
exits 128 there).

Creating a tracked worktree root is how a thousand build artifacts end up in
a diff. The probe is mandatory; its exit code is the evidence.

## Lifecycle

### Open

```bash
git worktree add .worktrees/<story-id> -b <branch>
cd .worktrees/<story-id>
```

If you script this in zsh, never assign to a variable named `path` — it is
tied to `PATH` and leaves the shell unable to find git.

If the session is on `main`/`master`, the new branch is mandatory — never
commit to the mainline unless the owner said so when handing over the work.

State the branch name explicitly everywhere the work is delegated — a spawned
worker prompt that does not embed its branch will guess, and a guessed branch
is guessed infrastructure.

### Prove isolation

Recorded state is a hypothesis (CHARTER II — memory is a hint). Before the
first write, verify the workspace is what you believe it is:

- `git worktree list` — the new path is present and on the intended branch.
- `git status` — clean; you did not inherit someone's half-finished diff.
- The worktree contains your local commits. Some tools branch from the remote
  default, leaving behind an unpushed plan or story brief. Compare
  `git rev-parse HEAD` in the worktree with the HEAD you opened from: if the
  worktree is an ancestor, fast-forward it (`git merge --ff-only`); if the
  histories diverge, stop and ask the owner which commit to build on — never
  reset to resolve it.
- Workers spawned with `isolation: worktree` MUST run
  `node scripts/verify-worktree-isolation.cjs` before their first commit —
  exit 0 means isolated; anything else is BLOCKED, and acting in the primary
  repo instead is an Article XII breach, not a workaround.

### Prove the baseline

Install dependencies only for the project type you detect (`package.json`,
`Cargo.toml`, `requirements.txt`, `go.mod`; `poetry install` only with a
`poetry.lock` or a `[tool.poetry]` section) — never run every installer.
Then run the project's verification command (tests, typecheck — whatever CLAUDE.md
or the manifest names) before changing anything. A failure that predates your
work must be recorded as such now; discovered later, it is indistinguishable
from a failure you caused, and claiming otherwise has no evidence.

### Integrate

Pick the history you want on the mainline, then make it true:

- fast, whole-story landing → merge the branch;
- many WIP commits that should land as one → squash-merge;
- linear history required → rebase the branch onto the mainline first.

Integration is a claim, so it ends with the Verification Protocol: run the
full verification command ON THE TARGET BRANCH after landing and read the
output. "It passed in the worktree" is evidence about the worktree, not about
the mainline.

### Retire

Only after the merge is verified on the target branch — never before.

Removal deletes whatever git does not track. First list what is at risk:
`git -C .worktrees/<story-id> status --short --ignored` — uncommitted and
untracked files, plus git-ignored work in progress (saved sessions, plan
workspaces, scratch notes) that a clean `git status` hides. If anything is
listed, show it to the owner and ask what to do. No answer means the worktree
stays. Deleting the files first so removal passes is the same loss as
`--force`; never use either. Only retire worktrees inside the recognised root
(Placement) — leave any other path alone.

```bash
git worktree remove .worktrees/<story-id>
git branch -d <branch>   # -d, not -D: git confirms the work is merged
```

An abandoned experiment retires the same way, minus the merge; say so in
progress.md rather than leaving the directory as ambient state.

## Rules

- Concurrent sessions never share a checkout — each gets its own worktree.
- Nothing is created inside an un-ignored project-local worktree root.
- A plan spanning several repos gets one worktree per repo, with the same
  branch name in each; open, prove, integrate and retire each separately.
- No baseline, no edits: the pre-work verification run is not optional.
- Worktrees are scaffolding, not storage: retire them at story end; a stale
  worktree is drift the next session must re-verify (and will get wrong).

Some guidance adapted from obra/superpowers v7.1.0 (MIT).
