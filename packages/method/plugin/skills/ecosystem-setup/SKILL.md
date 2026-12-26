---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: ecosystem-setup
description: "Ecosystem Setup — Install/configure ecosystem tools"
user-invocable: true
disable-model-invocation: true
---

# Ecosystem Setup

Install and configure tools from the registry below.

## Usage

```
/ecosystem-setup              # Interactive setup — check each tool, install what's missing
/ecosystem-setup --all        # Set up missing core tools with available prerequisites
/ecosystem-setup --status     # Show what's installed vs missing
/ecosystem-setup <tool>       # Install/configure a single tool
```

ARGUMENTS: $ARGUMENTS

## Tool Registry

| Tool | Check Command | Install Method | Type |
|------|--------------|----------------|------|
| Repomix | `command -v repomix` | `npm install -g repomix` | CLI + MCP |
| Claude Squad | `claude-squad version` or `cs version` | `brew install claude-squad` | CLI |
| Sigil | Check `.mcp.json` for sigil MCP entry | MCP server config | MCP |
| jcodemunch-mcp | Check `.mcp.json` for jcodemunch MCP entry | MCP server config | MCP |
| context-mode | Check if installed via `claude plugin list --json` | Plugin marketplace — manual install | Plugin |
| claude-review-loop | Check if installed via `claude plugin list --json` | Plugin marketplace — manual install | Plugin |
| github-mcp-server | Check `.mcp.json` for github MCP entry | MCP server config | MCP |
| claude-code-action | Check `.github/workflows/` for claude-code-action reference | GitHub Action — manual setup | CI/CD |
| Trail of Bits config | Reference only — already adapted into v2's settings.json | N/A | Reference |

## Process

### If ARGUMENTS is "--status" or empty

1. Inspect the tool registry. Status checks read existing configuration and installed executables.
2. Display status table:

```
NOMARK Ecosystem Status

  Repomix            — installed (v0.x.x) / not installed
  Claude Squad       — installed / not installed
  Sigil              — registered in .mcp.json / not configured
  jcodemunch-mcp     — configured / not configured
  context-mode       — optional, not installed
  claude-review-loop — optional, not installed
  github-mcp-server  — optional, not installed
  claude-code-action — requires GitHub Actions setup
  Trail of Bits      — reference only (already adapted in settings.json)

Core tools: N/4 installed
Optional tools: N/3 installed

Run /ecosystem-setup --all to install missing core tools.
Run /ecosystem-setup <tool-name> for individual setup.
```

3. If ARGUMENTS is empty (not --status), proceed to interactive setup for missing core tools.

### If ARGUMENTS is "--all"

Run setup for all missing core tools (Repomix, Claude Squad, Sigil, jcodemunch-mcp) sequentially. Skip optional tools — list them at the end with manual install instructions.

### If ARGUMENTS is a specific tool name

Run the setup procedure for that tool only.

## Setup Procedures

### Repomix

1. Check: `command -v repomix`
2. If missing: run `npm install -g repomix`
3. Verify: `repomix --version`
4. Print: "Repomix installed. Run `npx repomix` to generate codebase context, or `npx repomix --mcp` to use as MCP server."

### Claude Squad

1. Check: `claude-squad version` or `cs version`
2. If missing: run `brew install claude-squad`
3. Verify the installed executable with `claude-squad version` or `cs version`
4. Print: "Claude Squad installed. Run the verified executable to start parallel sessions with git worktree isolation."

### Project MCP configuration

Inspect the named entry under `mcpServers` in the project root's `.mcp.json`. An absent file means no project registration. Preserve existing entries. If the file is malformed or a name already has a different configuration, report it and leave it for the operator to reconcile. For a missing entry, run the applicable command below from the project root. Reread the named entry to confirm registration. Only report a live connection when Claude Code shows the server as connected in `/mcp`.

The single quotes in these commands keep the environment placeholders literal in the shared file. Each operator supplies their own values to the Claude process. [Claude Code project configuration](https://code.claude.com/docs/en/mcp#project-scope)

### Sigil

Use the built Sigil MCP server. Set `SIGIL_MCP_ENTRY` in the launcher environment to the absolute path of its `plugins/mcp-server/dist/index.js`. If that file is unavailable, report the prerequisite. The scanning tools also require the Sigil CLI on PATH. [Sigil server setup](https://github.com/NOMARJ/sigil/tree/main/plugins/mcp-server)

```sh
claude mcp add --scope project --transport stdio sigil -- node '${SIGIL_MCP_ENTRY}'
```

### jcodemunch-mcp

Check that `uvx` is available before registering the Python server. [jCodeMunch setup](https://github.com/jgravelle/jcodemunch-mcp)

```sh
claude mcp add --scope project --transport stdio jcodemunch -- uvx jcodemunch-mcp
```

### github-mcp-server (optional)

Use GitHub's hosted MCP endpoint. Supply `GITHUB_MCP_TOKEN` through the launcher's environment. The shared configuration stores only the variable reference. [GitHub MCP setup](https://github.com/github/github-mcp-server/blob/main/docs/installation-guides/install-claude.md)

```sh
claude mcp add --scope project --transport http github https://api.githubcopilot.com/mcp/ --header 'Authorization: Bearer ${GITHUB_MCP_TOKEN}'
```

### context-mode (optional, manual)

Print:
```
context-mode is a Claude Code plugin. Install from the plugin marketplace:
  1. Open Claude Code settings
  2. Search for "context-mode" in the marketplace
  3. Install and enable

context-mode extends session capacity but does NOT replace auto-clear discipline.
The 50% context trigger still applies — you just get more exchanges before it fires.
```

### claude-review-loop (optional, manual)

Print:
```
claude-review-loop is a Claude Code plugin. Install from the plugin marketplace:
  1. Open Claude Code settings
  2. Search for "claude-review-loop" in the marketplace
  3. Install and enable

Use after /pr for cross-model verification.
Complements trust-agent (intra-session) with cross-model review (PR-level).
```

### claude-code-action (optional, manual)

Print:
```
claude-code-action is a GitHub Action. Add to your repository:

  1. Create .github/workflows/claude-review.yml
  2. Add the claude-code-action step (see https://github.com/anthropics/claude-code-action)
  3. Set ANTHROPIC_API_KEY as a repository secret

NOMARK's /pr creates structured PR descriptions that claude-code-action reviews effectively.
```

## Notes

- Core setup installs the two CLI tools where supported and registers the two MCP servers when their prerequisites are available.
- Optional tools (context-mode, claude-review-loop, github-mcp-server) require manual setup or marketplace install
- claude-code-action requires GitHub Actions infrastructure — cannot be installed locally
- Trail of Bits config is a reference — v2's settings.json already adapts their patterns
- Always verify after install — don't claim success without checking
- Claude Code reads project MCP server registrations from `.mcp.json`.
