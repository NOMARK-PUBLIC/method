# Upgrade an installed project

Run the new version from the project root, then update the plugin:

```sh
npx @nomark-ai/method upgrade .
claude plugin marketplace update nomark-method-marketplace
claude plugin update nomark-method@nomark-method-marketplace   # restart to apply
nomark doctor --project .
```

An older global `nomark` has no `upgrade` or `doctor` command; use `npx` or reinstall it.

## What `upgrade` changes

| Replaced (a differing original is saved under `.nomark/init-backup/<timestamp>/`) | Added only when missing | Never changed |
|---|---|---|
| `scripts/` files the Method ships, `docs/reference/`, `.nomark/schemas/`, `.nomark/principles/`, the lifecycle schema, `code.yaml`, `kitt.yaml`, `model-allocation.json` | other `.nomark/config/` files | `CHARTER.md`, `NOMARK.md`, `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `SOLUTION.md`, `progress.md`, `.nomark/resources.json`, existing configuration, your own scripts |

It also rewrites the Method's block in `.gitignore`, stops tracking telemetry files and
writes `.nomark/harness-version.json`. Review `git status` and commit. It skips, and reports,
any destination that links outside the project. It does not reinstall the Secure runtime.

## If `doctor` reports tracked key material

Git history still holds a committed key. Run `git rm --cached <file>`, delete the file so a
new key is created, and treat the old key as disclosed.
