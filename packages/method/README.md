# @nomark-ai/method

The **NOMARK Method** packages shared project instructions, portable story handoffs and the Claude Code governance plugin.

> Drop-in for any project. No portfolio sync, no telemetry, no phone-home. The learning loop (instincts, memory, trust) lives entirely in your repo.

## Install

Use Node.js 22 or later, npm, and a policy reviewed by your governance owner.
For a clean project set the path to that file before running the install command:

```bash
export NOMARK_SECURE_POLICY_FILE=/absolute/path/to/reviewed-policy.json
```

<!-- BEGIN canonical-install: docs/install/install.snippet.sh -->
```bash
#!/usr/bin/env bash
# The canonical NOMARK Method install command. This file is the ONE place it
# exists: every document that shows it transcludes these bytes verbatim, and the
# clean-machine E2E executes this file. PACKAGE_SOURCE is the substitution seam
# the E2E binds to a locally packed tarball. Leave it unset and you install the
# published package. Run this inside the project directory you want to govern.
npx "${PACKAGE_SOURCE:-@nomark-ai/method}" init
```
<!-- END canonical-install -->

Run it inside the project directory you want to govern. It scaffolds the project
and requests plugin installation:

1. **Provision Secure** — validates the reviewed policy and the pinned Secure runtime used by the governance hooks.
2. **Scaffold** — writes project-local state: `.nomark/`, `scripts/`, `CHARTER.md`, `NOMARK.md`, `CLAUDE.md`, `SOLUTION.md`, `progress.md`.
3. **Register** — `claude plugin marketplace add` using the local Method package directory.
4. **Install** — `claude plugin install nomark-method@nomark-method-marketplace --scope project` (non-interactive).

The `nomark-method` Claude Code plugin supplies the bundled skills and governance hooks. Restart Claude Code after installation so the plugin loads.

It refuses to overwrite an existing `.claude/` or `.nomark/` unless you pass `--force`; with `--force`, every existing file that differs from the shipped copy is saved to `.nomark/init-backup/<timestamp>/` before it is replaced. If the `claude` CLI isn't on your PATH, the two plugin commands are printed for you to run manually.

A local installation also accepts `nomark init ./my-project --policy /absolute/path/to/reviewed-policy.json`. The option takes precedence over the environment. The installer stores a new policy in `.nomark/policy/secure-policy.json`. It reuses a valid policy there or in `.nomark/config/secure-policy.json`; both paths must agree if both exist. It preserves these files on forced reruns. An explicitly supplied or existing `rules: []` keeps the settings deny floor and the Secure command classifier. Calls without a matching rule default to allow. Review these semantics if `nomark-secure init` created the file. You can rerun the installer without `--force` in a project containing only this policy scaffold.

Supply a version-1 policy with a `rules` array. Each rule has a `match`, a `verdict` (`allow`, `warn`, or `deny`), and a `reason`. Rules use the pinned Secure package's first-match semantics with a default allow. For example, an operator may include `{"match":"Bash","verdict":"deny","reason":"Shell access is disabled in this project."}`. Review all tools your project exposes before approving its complete policy.

The installer authenticates the separately published `@nomark-ai/secure@0.1.0` package. It reuses a matching dependency physically installed in the project, or uses npm with the pinned registry lock and lifecycle scripts disabled to install it under the ignored `.nomark/runtime/` directory. An existing `NOMARK_SECURE_ENTRY` supplied by a managed launcher takes precedence after both APIs validate. This mode skips npm provisioning and requires the same managed pin on every launch. Keep the configured project runtime installed. Hooks check the approved entry's digest. A raw unpacked Method archive uses the same provisioning path. Re-run `nomark init ./my-project --force` after an operator restores a missing dependency or resolves a policy conflict.

## Hand a story to another model

Give the next worker the project and the story ID from `progress.md`. With the
reviewed Method executable on PATH, either worker can read the same handoff.
The target defaults to the current directory.

```sh
nomark handoff STORY-001
nomark handoff STORY-001 ./my-project --json
```

For a local package install, use `node ./node_modules/@nomark-ai/method/bin/nomark-init.js`
in place of `nomark`. This command works without a model CLI, account or API key.
It reads the existing NOMARK story format, for example:

```markdown
### STORY-001: [MOCK] Retain the report date
- **Status:** IN PROGRESS
- **Goal:** Include the selected date in the CSV export.
- **Done when:** The export test passes for a selected historical date.
- **Current state:** The export row includes the date. The historical case still needs testing.
```

| Recorded state | Suggested next role |
| --- | --- |
| TODO or IN PROGRESS with a Done when criterion | Builder continues from the recorded state. |
| DONE with a criterion | Reviewer checks the candidate and records independent evidence. |
| BLOCKED | Owner resolves the blocker. |
| Missing criterion or unfamiliar status | Planner clarifies the record. |

The packet includes the source line, SHA-256 of the exact `progress.md` bytes
and Git HEAD when available. HEAD identifies the checked-out commit and does
not cover uncommitted code. Status, scope, notes and evidence are reported by
the project. Repeated `Ran` and `Not run` entries are carried forward in
order. A handoff never runs those checks or authorises an action.
Rerun it in the recipient's checkout to compare the references. An ambiguous
ID, duplicate selected field, progress file over 8 MiB or packet over 16 KiB
returns an error. Keep detailed logs in a separate file and put its reference
in the story's Evidence field.

For diagnostic work, the outgoing worker can record a working hypothesis, the
next check that could distinguish competing explanations, and trace references.
Add these optional fields to the existing story:

```markdown
- **Hypothesis:** [MOCK] The value changed during CSV formatting.
- **Next check:** Compare the date immediately before and after formatting.
- **OTel trace:** 4bf92f3577b34da6a3ce929d0e0e4736/00f067aa0ba902b7
```

Repeat `OTel trace` for multiple references. Use a lowercase 32-digit hex trace
ID alone or append a slash and a 16-digit hex span ID. Both IDs must be nonzero.
The CLI returns these fields in an optional `diagnostics` object. References
stay local and are never fetched. Hypotheses and proposed checks carry no
verification or authority. Record an actual check and its result under `Ran`.

On new installs, `AGENTS.md` points workers to the shared governance kernel and
`GEMINI.md` imports that entry point. Existing instruction files are preserved
on both first installation and forced updates. Projects with their own
instructions can add the handoff command there. Claude Code hooks still require
the plugin. Other clients can read the same instructions and packet; their
hook execution, model identity and review independence require separate evidence.

## Read-only configuration check

After installation, run the project check with the same approved Method executable.
It checks the target directory, both Secure hook APIs and the reviewed policy's
local format. Project setup and story handoffs work without an owner signing key.

```sh
nomark doctor ./my-project --project
```

If the package is installed locally, use
`node ./node_modules/@nomark-ai/method/bin/nomark-init.js` in place of `nomark`.
For an unpacked distribution, use its `bin/nomark-init.js`. Add `--json` to either check.

| Check | Exit zero requires |
| --- | --- |
| `nomark doctor --project` | Project directory, Secure runtime and a locally valid Secure policy. |
| `nomark doctor` | All project checks plus a valid Ed25519 issuer public key supplied by the managed launcher. |

Both forms are read-only. In JSON, `project_configuration_ready` reports the project
checks. Existing automation can continue to use `configuration_ready` for the full
configuration. Policy approval, key custody and live enforcement require independent
verification.

For protected local actions, configure the managed launcher once to supply the owner’s
**public** key through `NOMARK_OWNER_PUBLIC_KEY_PEM`. Each worker launched this way
receives the same pin. A project-local `owner-signature.json` only serves legacy
grants. The owner keeps the private key in the separate signing environment. Follow the installed [protected-action approval guide](harness/docs/reference/protected-action-approval.md).

## Run the Code lifecycle

The scaffold includes the Draft 2020-12 lifecycle schema, the `code` and `kitt` manifests and the bundled validators.

```sh
node scripts/lifecycle-engine.cjs start code my-story
node scripts/lifecycle-engine.cjs status code
```

The final Code stage hands off to `ops.monitor` only when your project also has an Ops manifest with that stage.

## What you get

The installer writes the following project files. Claude Code loads the skills and governance hooks through the registered Method plugin. Where a skill includes a `descriptor.yaml`, its `implementation[].where` paths refer to the authoring repository. Bundled skill files live under `plugin/skills/` in this distribution. Some descriptors also cite project records or source files outside the package.

```
your-project/
├── .claude/
│   ├── CLAUDE.md            Session-start instructions for Claude Code
│   └── settings.json        Project plugin settings (written by Claude Code on successful plugin install)
├── .nomark/
│   ├── schemas/             JSON schemas for governance artifacts
│   ├── lifecycles/          Lifecycle manifests (discover → plan → build → verify → ship)
│   ├── config/              Default config (context brackets, etc.)
│   └── resources.json       Empty starter — your verified infrastructure registry
├── scripts/                 Lifecycle engine, drift scorer, instinct index, MEE event log
├── tasks/instincts/         Instinct lifecycle dirs (pending → proven → promoted → dormant)
├── CHARTER.md               The constitution. Read first.
├── NOMARK.md                The method. Read second.
├── SOLUTION.md              Stub for your project's solution spec.
└── progress.md              Stub for active task state.
```

## What it gives Claude Code

- **Governance** — CHARTER.md defines integrity rules, verification protocol, autonomy levels. The Governance Board (`/nomark-method:board`) evaluates ambiguous decisions through 5 lenses.
- **Lifecycle engine** — every feature flows through `discover → plan → build → verify → ship` with trust gates and artifact tracking.
- **TDD discipline** — `/nomark-method:tdd-cycle`, `/nomark-method:tdd-feature` and `/nomark-method:autopilot` guide red-green-refactor.
- **Instincts** — Project lessons can become candidate records in `tasks/instincts/`. To preview promotion or demotion of proven records, run `node scripts/instinct-advance.cjs` from the project root. This optional feature uses a project-owned policy at `.nomark/instincts/gates.json`. A clean install leaves that policy unset, so the command reports the missing file and exits without changing any records.
- **Memory** — `.nomark/memory/` stores YAML-fronted decision history, indexed and searchable via `/nomark-method:memory`.
- **Trust system** — sessions earn or lose trust based on integrity. Autonomy adjusts to score.
- **Resource graph** — `.nomark/resources.json` is a verified registry. The `resource-graph-guard` hook stops Claude from inventing infrastructure references.
- **Drift detection** — workspace and context drift flagged on every session start.

## What's *not* in this package

The full Nomark stack also includes:

- `nomark-cloud` — hosted sync, dashboards, peer coordination (opt-in infra).
- Portfolio sync — auto-pushes session telemetry to a portfolio repo for cross-project learning.
- Peer governance — Code-Cowork inter-session coordination.
- n8n / Slack / Linear notification hooks.

This package strips all of those at build time. You get a fully functional, fully local Nomark harness. If you later want to plug into the broader ecosystem, see [www.nomark.ai](https://www.nomark.ai).

## Building apps *with* Nomark primitives

This package is the **method** — how you govern your dev process.

If you want to embed Nomark concepts (engine, agents, evals) into your *own* application, you want a different package:

- [`@nomark-ai/engine`](https://www.npmjs.com/package/@nomark-ai/engine) — open core (TypeScript / Python).
- [`@nomark-ai/pro`](https://www.npmjs.com/package/@nomark-ai/pro) — advanced features.

## Read back what a repo actually does

Use this opt-in Method workflow for onboarding, architecture questions, or a
material pull request. It borrows the source-backed diagram and walkthrough
pattern from [Archify](https://github.com/tt-a1i/archify); it does not install
Archify, register a hook, or send project data to a renderer.

Give your coding agent this brief:

> Map the as-built architecture of this repository at the exact checked-out
> revision. Start with the question I need answered. Read tracked entry points,
> callers, configuration and relevant tests. Return one page and a compact
> Mermaid diagram showing the main path, the decisive guard and the failure
> path. For each component and arrow, link to the exact revision and file or
> symbol that supports it. Distinguish what is in code, what a named test
> exercised, what was observed live, and what is proposed or unknown. Do not
> treat a dependency, README, mock, green check, or merge as live activation.
> Say what you could not access, and name the next check that would change the
> conclusion.

- **Current-state map:** use one repository and revision per view. State the
  scope and any dirty files or inaccessible sources separately. Treat a
  README-only edge as documented, not code-confirmed.
- **PR walkthrough:** compare the reviewed base and exact head; call out
  changed edges, unchanged controls, and missing checks. Do not let a diagram
  grant approval or substitute for the existing review.
- **Keep it local:** never collect secrets, private transcripts, live customer
  data, untracked files, or unrelated repositories. Return Markdown by default;
  use a reviewed offline renderer only when needed. Confirm audience before
  sharing or committing output. Keep private maps out of redistributable
  package assets and verify a renderer's actual output before claiming it works.

## Requirements

- Node ≥ 22 and npm
- [Claude Code](https://claude.com/claude-code) for installing and running the Claude Code plugin
- A project directory (any language, any framework)

## Zero-touch / CI installs

The installer registers the directory containing the Method package. Its marketplace manifest resolves the plugin at `./plugin`. This local route needs no Git credentials.

For an offline job, make the reviewed Method package and policy available locally. Secure provisioning also needs a matching project installation, a validated managed `NOMARK_SECURE_ENTRY`, or an npm cache populated with the locked Secure package. Set `npm_config_offline=true` to require npm to use its cache. Include Claude Code on PATH in jobs that install the plugin.

Pilots that separately register a private Git marketplace need an authorised credential for remote updates. Configure `gh auth setup-git` for GitHub HTTPS, or use SSH. For unattended installs from a pre-populated Claude Code plugin cache, set `CLAUDE_CODE_PLUGIN_SEED_DIR` to that cache.

## Updating

For the bundled local marketplace, first update the reviewed Method distribution
at the registered directory. Restart Claude Code or run `/reload-plugins` to
load the updated plugin. Keep the registered directory available for future sessions.

Pilots using a separately registered remote marketplace can refresh it and update
the plugin from that source:

```bash
claude plugin marketplace update nomark-method-marketplace
claude plugin update nomark-method@nomark-method-marketplace   # restart to apply
```

Project-local scaffolding updates with `nomark upgrade`. See [UPGRADE.md](./UPGRADE.md).

## License

Apache-2.0. See [LICENSE](./LICENSE). Third-party attributions: [ATTRIBUTION.md](./ATTRIBUTION.md).

## Trademarks

The Apache-2.0 licence applying to this package grants rights only to the licensed copyright and the associated patent rights described in that licence. No licence is granted to use the NOMARK name, logos, branding, trade dress, or other trademarks except as separately authorised in writing by NOMARK.

## Building from source

This package is developed inside the NOMARK monorepo (the `repository.directory` field in `package.json` names its home there). From the package's own directory in a monorepo checkout:

```bash
npm run build       # snapshot the harness (scrubs portfolio coupling)
npm test            # smoke-test the init script in a temp dir
```

The build script lives at `scripts/build-harness.cjs`.
