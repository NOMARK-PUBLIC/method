# Issue tracker: GitHub

> Seed template for `docs/agents/issue-tracker.md`. Re-voiced for NOMARK governance.

Issues and PRDs for this repo live as GitHub issues. Prefer the GitHub MCP (`mcp__github__*` tools); fall back to the `gh` CLI when an MCP tool is unavailable.

## Conventions

- **Create an issue**: `mcp__github__issue_write` (create), or `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies on the CLI.
- **Read an issue**: `mcp__github__issue_read`, or `gh issue view <number> --comments`, fetching labels alongside comments.
- **List issues**: `mcp__github__list_issues` with state/label filters, or `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'`.
- **Comment on an issue**: `mcp__github__add_issue_comment`, or `gh issue comment <number> --body "..."`.
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."` (or the MCP equivalent).
- **Close**: `gh issue close <number> --comment "..."`.

Infer the repo from `git remote -v` — both the GitHub MCP and `gh` resolve it automatically when run inside a clone.

## Governance note

Creating, editing, closing, or commenting on GitHub issues is an external-action tool call. Under CHARTER Article XII it requires either an immediately-preceding owner instruction in the session transcript or an active `--high-agency` grant. Read-only operations (view, list) do not.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read the issue with `mcp__github__issue_read` (or `gh issue view <number> --comments`).
