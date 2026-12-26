---
name: setup-pre-commit
description: "Sets up Husky pre-commit hooks with lint-staged (Prettier), type checking, and tests in the current repo. Use when the owner wants to add pre-commit hooks, set up Husky, configure lint-staged, or add a commit-time formatting/typechecking/testing gate."
user-invocable: true
disable-model-invocation: true
---

# Setup Pre-Commit — commit-time formatting, typecheck, and test gate

> Adapted from `mattpocock/skills` (`skills/misc/setup-pre-commit`) — rewritten for NOMARK governance.
> Governed by CHARTER.md.

## Where this sits in NOMARK

The NOMARK harness already runs `post-edit-format.cjs` (Biome/Prettier) and `post-edit-typecheck.cjs` (`tsc --noEmit`) as PostToolUse hooks, so files are formatted and typechecked as the agent edits them. Those hooks protect the working tree during a session. This skill adds the **commit-time gate** — a Git-native barrier that runs on every `git commit` regardless of who or what made the change (agent, owner, CI rebase). It catches anything that bypassed the in-session hooks and enforces the same floor on human commits. The two layers are complementary: PostToolUse keeps the session clean; the pre-commit hook makes the guarantee durable at the commit boundary.

## What this sets up

- **Husky** pre-commit hook
- **lint-staged** running Prettier on all staged files
- **Prettier** config (only if one is missing)
- **typecheck** and **test** scripts wired into the pre-commit hook

## Steps

### 1. Detect package manager

Check for `package-lock.json` (npm), `pnpm-lock.yaml` (pnpm), `yarn.lock` (yarn), `bun.lockb` (bun). Use whichever lockfile is present. Default to npm if unclear. Every command below adapts to the detected manager.

### 2. Install dependencies

Install as devDependencies:

```
husky lint-staged prettier
```

### 3. Initialise Husky

```bash
npx husky init
```

This creates the `.husky/` directory and adds `prepare: "husky"` to `package.json`.

### 4. Create `.husky/pre-commit`

Write this file (no shebang needed for Husky v9+):

```
npx lint-staged
npm run typecheck
npm run test
```

**Adapt**: replace `npm` with the detected package manager. If `package.json` has no `typecheck` or `test` script, omit those lines and tell the owner explicitly which lines were omitted and why — do not silently invent scripts that do not exist (CHARTER Article II: no false completion).

### 5. Create `.lintstagedrc`

```json
{
  "*": "prettier --ignore-unknown --write"
}
```

### 6. Create `.prettierrc` (only if missing)

Only create this if no Prettier config already exists in the repo. Do not overwrite an existing config. Defaults:

```json
{
  "useTabs": false,
  "tabWidth": 2,
  "printWidth": 80,
  "singleQuote": false,
  "trailingComma": "es5",
  "semi": true,
  "arrowParens": "always"
}
```

### 7. Verify

Run each check fresh and read the full output (NOMARK Verification Protocol — pasted output is evidence):

- [ ] `.husky/pre-commit` exists and is executable
- [ ] `.lintstagedrc` exists
- [ ] the `prepare` script in `package.json` is `"husky"`
- [ ] a Prettier config exists
- [ ] `npx lint-staged` runs cleanly against the staged set

### 8. Commit

Stage the changed and created files and commit. The commit message must be human-authored and describe the change, e.g.:

```
Add pre-commit hooks (husky + lint-staged + prettier)
```

Per CHARTER and the NOMARK DO-NOT rules, **do not add any `Co-Authored-By`, `Generated-By`, or other AI-attribution trailer** — commits are human-authored and tooling is irrelevant to git history. Do not pass `--no-verify`; the whole point is to let this commit run through the new pre-commit hook as a smoke test that the gate works end to end.

## Notes

- Husky v9+ does not need shebangs in hook files.
- `prettier --ignore-unknown` skips files Prettier cannot parse (images, binaries, etc.).
- The pre-commit hook runs lint-staged first (fast, staged-only), then the full typecheck and test suite.
- This gate is in addition to, not a replacement for, NOMARK's in-session format/typecheck hooks. Both should remain enabled.
