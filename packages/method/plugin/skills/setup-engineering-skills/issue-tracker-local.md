# Issue tracker: Local Markdown

> Seed template for `docs/agents/issue-tracker.md`. Re-voiced for NOMARK governance.

Issues and PRDs for this repo live as markdown files in `.scratch/`.

## Conventions

- One feature per directory: `.scratch/<feature-slug>/`
- The PRD is `.scratch/<feature-slug>/PRD.md`
- Implementation issues are `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`
- Triage state is recorded as a `Status:` line near the top of each issue file (see [triage-labels.md](./triage-labels.md) for the role strings)
- Comments and conversation history append to the bottom of the file under a `## Comments` heading

## Governance note

Local markdown issues are repo files — writing them is an ordinary file edit, not an external-action tool call, so CHARTER Article XII does not apply. They are still subject to CHARTER Article II: do not fabricate issue content or status, and do not delete history (the file is the audit trail).

## When a skill says "publish to the issue tracker"

Create a new file under `.scratch/<feature-slug>/` (creating the directory if needed).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The owner will normally pass the path or the issue number directly.
