---
name: uat-generate
description: "Generates UAT suites from .uat/manifest.json across API, UI (Playwright), visual and adversarial layers. Use when running /uat-generate after uat-init or a feature is DONE. To execute, use uat-run."
user-invocable: true
---

# UAT Generate — Autonomous Test Authoring

Generates comprehensive test suites from `.uat/manifest.json`, SOLUTION.md specs, and codebase analysis. Produces tests across four layers: API contract (Schemathesis), API business logic, UI interaction (Playwright POM), visual/copy alignment, and adversarial coverage.

**Use when:** Generating tests for a scanned repo (after `/uat init`), after a feature is marked DONE, or on-demand for a specific scope.

ARGUMENTS: $ARGUMENTS

---

Each stage's templates and commands live in a reference file. Read only the
ones this task needs.

| Read | When |
|------|------|
| `references/01-step-2-generate-schemathesis-config.md` | Write `.uat/schemathesis.toml` |
| `references/02-step-3-generate-auth-hooks-file.md` | Write `tests/uat/api/schemathesis-hooks.py` |
| `references/03-step-4-generate-wrapper-script.md` | Write `tests/uat/api/schemathesis-run.sh` |
| `references/04-step-5-endpoint-group-coverage.md` | For projects with multiple endpoint domains, generate a coverage matrix showing which endpoint groups Schemathesis covers |
| `references/05-phase-5-business-logic-tests.md` | Generate hand-crafted API tests for domain-specific scenarios that Schemathesis cannot infer from a spec alone. These tests validate workflows, sequencing, role-based acc |
| `references/06-step-1-generate-page-object-classes.md` | For each UI surface in the manifest, create a Page Object class |
| `references/07-step-2-generate-flow-tests.md` | For each user flow (login, CRUD operations, navigation), generate a spec file |
| `references/08-step-3-parameterised-data-fixtures.md` | Generate test fixtures using data factories |
| `references/09-step-1-screenshot-baseline-tests.md` | For each UI page in the manifest, generate screenshot assertions across viewports |
| `references/10-step-2-copy-registry.md` | Build a copy registry of all expected text content per page |
| `references/11-step-3-copy-assertion-tests.md` | Write `tests/uat/visual/copy.spec.ts` |
| `references/12-step-1-api-adversarial-tests.md` | For each API endpoint in the manifest, generate a test file applying all applicable categories |
| `references/13-step-2-ui-adversarial-tests.md` | For each UI form in the manifest, generate adversarial Playwright tests |
| `references/14-step-5-generation-log.md` | Write `.uat/generation-log.json` |
| `references/15-step-6-summary-output.md` | --- |

## Command Interface

```
/uat-generate                           # Generate tests for all surfaces (--full)
/uat-generate --feature <name>          # Generate tests for a specific feature's surfaces
/uat-generate --endpoint <path>         # Generate tests for a single API endpoint
/uat-generate --page <name>             # Generate tests for a single UI page
/uat-generate --full                    # Generate tests for everything in manifest
/uat-generate --layer <layer>           # Generate only one layer: api, ui, visual, adversarial
/uat-generate --dry-run                 # Report what would be generated without writing files
```

Parse ARGUMENTS for flags. Default: `--full` (all surfaces, all layers).

---

## Phase 1: Pre-flight

1. **Locate manifest:** Read `.uat/manifest.json` in target repo
   - If missing: `"No manifest found. Run /uat init first."`  — STOP
   - Read and parse — extract `stack`, `surfaces`, `models`, `openapi`

2. **Detect language:** From `manifest.stack.language` determine test output language:
   - `typescript` → Vitest + Playwright (`.test.ts`, `.spec.ts`)
   - `javascript` → Jest/Vitest + Playwright (`.test.js`, `.spec.js`)
   - `python` → pytest (`.test_*.py`, `*_test.py`)
   - `go` → Go test (`*_test.go`)
   - `ruby` → RSpec (`*_spec.rb`)
   - `csharp` → xUnit/NUnit (`*Tests.cs`)

3. **Detect test framework:** From `manifest.stack.testFrameworks`:
   - Use first detected unit test framework (Vitest > Jest > pytest > etc.)
   - Use first detected E2E framework (Playwright > Cypress)
   - If none detected: default to Vitest + Playwright for TypeScript, pytest for Python

4. **Read SOLUTION.md** (if present): Extract acceptance criteria for the target feature
   - Match `--feature <name>` to Feature entries
   - Extract `[ ]` checklist items as testable assertions

5. **Read existing tests:** Scan `tests/uat/` for already-generated files
   - Do NOT overwrite existing test files unless `--force` flag is set
   - Track which surfaces already have tests (skip them unless `--force`)

6. **Scope resolution:**
   - `--feature <name>`: filter surfaces by feature tags or path patterns
   - `--endpoint <path>`: filter to single API surface matching path
   - `--page <name>`: filter to single UI surface matching page name
   - `--layer <layer>`: generate only the specified layer for scoped surfaces
   - `--full` or no flag: all surfaces, all layers

7. **Read data factories:** Scan `tests/uat/data/factories/` for available factories
   - Map factory names to model names for test imports
   - If factories missing: warn, generate tests with inline data instead

---

## Phase 2: As-Built Verification (L-006 — MANDATORY)

**This phase is non-negotiable. Skipping it is a Charter Article II violation (confabulation).**

The manifest is a claim about the codebase, not the truth. Before generating a single test, verify every surface against actual source code. The manifest may contain guessed paths, stale surfaces from a previous scan, wrong HTTP methods, or missing parameters.

### Step 1: API surface verification

For each surface where `type === "api"`:

1. Read the `sourceFile` listed in the manifest entry
2. Grep for the actual route definition — match the registered path, HTTP methods, and auth level
3. Read handler signatures to confirm request/response shapes
4. Record verification result per surface:

```
verified:    manifest path matches source definition exactly
corrected:  manifest had wrong path/method — corrected from source (log both)
missing:    sourceFile doesn't exist or route definition not found — EXCLUDE from generation
stale:      sourceFile exists but route has been removed — EXCLUDE from generation
```

**Framework-specific patterns to grep:**

| Framework | Pattern |
|-----------|---------|
| Azure Functions | `app.http('{name}', { route: '{path}', methods: ['{METHOD}'] })` |
| Express | `app.get('{path}')`, `router.post('{path}')` |
| Fastify | `fastify.get('{path}')`, `fastify.route({ url: '{path}' })` |
| SvelteKit | File at `src/routes/{path}/+server.ts` with exported `GET`/`POST`/etc. |
| Next.js | File at `app/{path}/route.ts` or `pages/api/{path}.ts` |
| Django | `path('{path}', view)` in urls.py |
| Flask | `@app.route('{path}', methods=['{METHOD}'])` |
| Rails | `get '{path}'`, `post '{path}'` in routes.rb |
| ASP.NET | `[HttpGet("{path}")]`, `[Route("{path}")]` |
| Go (Gin) | `r.GET("{path}")`, `r.POST("{path}")` |

### Step 2: UI surface verification

For each surface where `type === "ui"`:

1. Verify the page file exists at the path claimed in the manifest
2. For SvelteKit: confirm `src/routes/{path}/+page.svelte` exists
3. For Next.js: confirm `app/{path}/page.tsx` or `pages/{path}.tsx` exists
4. For SPAs: grep route config for the claimed path
5. Read the page component — extract actual form fields, interactive elements, and navigation targets
6. Record: `verified`, `corrected`, `missing`, or `stale`

### Step 3: Auth surface verification

For each surface where `type === "auth"`:

1. Read the auth handler source files
2. Confirm login endpoint path and request shape (email/password vs username/password vs OAuth)
3. Detect auth mechanism: session cookies, Bearer tokens, API keys, OAuth
4. Record the **actual** auth flow — this determines how `beforeAll` setup is generated in later phases

### Step 4: Data model verification

For each entry in `manifest.models`:

1. If ORM-based: read the schema file (Prisma schema, Drizzle schema, etc.) — confirm table/model exists with claimed fields
2. If migration-based: read the latest migration state — confirm columns exist
3. If type-based: read the TypeScript/Python type definition — confirm fields match
4. Record: `verified`, `corrected` (field names/types changed), `missing`, or `stale`

### Step 5: Verification gate

Compile results into a verification report before proceeding:

```
As-Built Verification Report
─────────────────────────────────────────
Surface Type    Total   Verified   Corrected   Excluded
api             15      12         2           1
ui              8       8          0           0
auth            3       3          0           0
data            6       5          1           0
webhook         2       2          0           0
─────────────────────────────────────────
Total           34      30         3           1
Verification rate: 97% (33/34 confirmed from source)
```

**Gate rules:**

- **Excluded surfaces** are removed from scope — no tests generated for them
- **Corrected surfaces** proceed with the corrected values, not the manifest values. Log corrections to `.uat/generation-log.json` under `asBuiltCorrections`
- If **verification rate < 70%**: STOP generation entirely. The manifest is too stale — report: `"Manifest verification rate {X}% is below 70% threshold. Run /uat init --refresh to re-scan."`  — STOP
- If **any auth surface is excluded or unverifiable**: STOP. Auth is foundational — all authenticated tests will fail without it

Write verified surface data to `.uat/verified-surfaces.json` — this is what the layer generators use, NOT the raw manifest.

### Step 6: Subagent delegation rules

When delegating test generation to subagents (Agent tool):

**Model allocation (F-065):** Before spawning each generator subagent (score per unit, not
once per run), run
`node scripts/allocate.cjs score (--story <id> | --task "<one-line summary>") --record`
and pin the returned model+effort on the spawn — never spawn unpinned (the
allocation-guard hook enforces; `model:"inherit"` must be deliberate). After you re-verify
the delegate's output, record
`node scripts/allocate.cjs outcome --allocation-id <id> --verified true|false`.
Rubric + catalog: `.nomark/config/model-allocation.json` (see `/allocate`).

1. **Always provide** the verified surface data, not the manifest
2. **Always include** the actual route map with confirmed paths
3. **Always include** the confirmed auth mechanism and setup pattern
4. **Never delegate** without providing response schemas — if schema is unknown, instruct the subagent to assert only status codes, not body structure
5. **Review** subagent output against verified surfaces before writing files

---

## Phase 3: Layer Dispatch

For each **verified** surface in scope, dispatch to the appropriate layer generators.

```
Surface type → Layers
─────────────────────────────────
api          → Schemathesis (Phase 4) + Business Logic (Phase 5) + Adversarial (Phase 8)
ui           → Playwright POM (Phase 6) + Visual/Copy (Phase 7) + Adversarial (Phase 8)
auth         → Business Logic (Phase 5) + Adversarial (Phase 8)
data         → Business Logic (Phase 5) + Adversarial (Phase 8)
webhook      → Business Logic (Phase 5) + Adversarial (Phase 8)
scheduled    → Business Logic (Phase 5)
```

Track generation progress:
```
Generating tests...
  [0/5] As-built verification... ✓ (33/34 verified, 1 excluded)
  [1/5] API contract tests (Schemathesis)...
  [2/5] Business logic tests...
  [3/5] UI interaction tests (Playwright POM)...
  [4/5] Visual/copy alignment tests...
  [5/5] Adversarial tests...
```

After all layers complete → Phase 9 (Validation).

---

## Phase 4: API Contract Tests — Schemathesis

Schemathesis generates property-based API tests from OpenAPI specs. It finds edge cases no hand-written test would cover.

**Prerequisite:** Python 3.8+ must be available. If not, report and skip this layer.

### Step 1: Locate OpenAPI spec

Check in order:
1. `manifest.openapi.existingSpec` — use if valid
2. `.uat/openapi-generated.json` — generated by `/uat init`
3. Common locations: `openapi.json`, `swagger.json`, `docs/openapi.yaml`, `api/openapi.yaml`
4. If none found: skip Schemathesis layer, warn user

## Phase 6: UI Interaction Tests — Playwright POM

Generate Playwright tests with Page Object Model for all discovered UI pages.

### Step 4: Flow discovery

Detect user flows from:
1. Route structure (manifest UI surfaces)
2. Navigation components (sidebar, header menu items)
3. Form components (create/edit pages)
4. Auth flow (login → protected pages)
5. SOLUTION.md user stories (if available)

Generate one spec file per flow, not per page. A flow may touch multiple pages.

---

## Phase 8: Adversarial Test Generation

Exhaustive negative testing applying all 8 categories from the data factory taxonomy to every endpoint and form.

### Negative Category Taxonomy

| # | Category | API Application | UI Application |
|---|----------|----------------|----------------|
| 1 | Empty/Null | Missing required fields, null values, empty strings | Empty form fields, missing selections |
| 2 | Type Mismatch | Wrong data types (string where number expected) | Pasting numbers in text fields, text in date pickers |
| 3 | Boundary | Oversized strings, negative numbers, future dates, zero | Max-length inputs, min/max values, edge dates |
| 4 | Injection | SQL, XSS, command injection, path traversal, template | Script tags in inputs, URL manipulation, encoded payloads |
| 5 | Auth | Missing token, expired token, wrong role, revoked session | Accessing pages without login, manipulating stored tokens |
| 6 | State | Out-of-order operations, duplicate submissions, concurrent modifications | Double-clicking submit, navigating back after submission |
| 7 | Format | Invalid emails, phone numbers, dates, URLs | Pasting malformed data, locale-specific formats |
| 8 | Encoding | RTL override, null bytes, emoji, combining characters, BOM | Pasting Unicode edge cases, emoji in names |

### Step 3: Coverage matrix

After generation, output a coverage matrix:

```
Adversarial Coverage Matrix:
                     Empty  Type  Bound  Inject  Auth  State  Format  Encode
auth/login             ✓      ✓     ✓      ✓      ✓     ✓      ✓       ✓
auth/session           ✓      -     -      -      ✓     ✓      -       -
clients/create         ✓      ✓     ✓      ✓      ✓     ✓      ✓       ✓
clients/update         ✓      ✓     ✓      ✓      ✓     ✓      ✓       ✓
data/upload            ✓      ✓     ✓      ✓      ✓     ✓      ✓       ✓
reports/generate       ✓      ✓     ✓      ✓      ✓     ✓      ✓       ✓
─────────────────────────────────────────────────────────────────────────
Coverage: 44/48 cells (92%)    ✓ = tested, - = not applicable
```

---

## Phase 9: Test Validation Pass

Every generated test file must be validated before committing.

### Step 1: Syntax check

For each generated test file, run a syntax/parse check appropriate to the language:

| Language | Syntax Check Command |
|----------|---------------------|
| TypeScript | `npx tsc --noEmit --strict {file}` |
| JavaScript | `node --check {file}` |
| Python | `python3 -m py_compile {file}` |
| Go | `go vet {file}` |
| Ruby | `ruby -c {file}` |

If the project has a configured linter (ESLint, Biome, Ruff), also run the linter on generated files.

### Step 2: Import resolution

Check that all imports in generated files resolve:
- Factory imports: verify `tests/uat/data/factories/{name}.factory.ts` exists
- Page object imports: verify `tests/uat/ui/pages/{Name}.ts` exists
- Test framework imports: verify test framework is in dependencies

If an import is missing, flag the file and either:
- Fix the import if the target exists at a different path
- Exclude the file and note the missing dependency

### Step 3: Optional execution

If a test environment is available (detected by checking if the base URL responds):

```bash
# Check if target is running
curl -s -o /dev/null -w "%{http_code}" ${UAT_BASE_URL:-http://localhost:{port}}/health
```

If reachable (status 200):
- Run each test file individually with a short timeout
- Capture pass/fail per file
- Tests that fail due to environment issues (network, auth) are marked `env-dependent`, not `invalid`

If not reachable:
- Skip execution, report: "No test environment detected. Tests validated by syntax check only."

### Step 4: Exclusion and reporting

Tests that fail syntax check are:
1. Moved to `tests/uat/.excluded/` with a suffix: `{name}.excluded.ts`
2. Logged in `.uat/generation-log.json` with the error

## Auto-Trigger: Feature DONE Detection

This skill can be triggered automatically when a feature is marked DONE.

### Activation mechanism

The `skill-activation` skill includes a trigger:

> **Feature marked DONE (all stories complete) → uat-generate (background, if `.uat/manifest.json` exists)**

### Detection logic

When `verification-before-completion` runs on the last story of a feature:

1. Read `progress.md` — check if ALL stories for the current feature are now DONE
2. If yes: the feature is complete
3. Check if `.uat/manifest.json` exists in the target repo
4. If yes: spawn a background subagent

### Background execution

Use Claude Code's Agent tool with `run_in_background: true`:

```
Agent({
  description: "UAT generate for {feature-name}",
  prompt: "Run /uat-generate --feature {feature-name} in {target-repo-path}. 
           Generate all test layers. Commit results to branch uat/{feature-name}. 
           Report test count and any failures when done.",
  run_in_background: true
})
```

### Non-blocking guarantees

- Background agent runs in a separate context
- Build session continues uninterrupted
- On completion: notification with test count and any failures
- If generation fails: logs error to `.uat/generation-log.json`, does not block build
- Generated tests committed to branch `uat/{feature-name}`, not main

### Branch strategy

Background-generated tests go to a dedicated branch:

```bash
git checkout -b uat/{feature-name}
# ... generate tests ...
git add tests/uat/ .uat/generation-log.json
git commit -m "test: [F-XXX] UAT auto-generated tests for {feature-name}"
```

This keeps generated tests isolated until reviewed. Merge via PR.

---

## Error Handling

- If manifest not found: stop, tell user to run `/uat init` first
- If OpenAPI spec missing: skip Schemathesis layer, continue with other layers
- If no UI surfaces: skip Playwright/visual layers, continue
- If data factories missing: generate tests with inline data, warn
- If syntax check fails on a file: exclude file, continue with remaining
- If test framework not installed: warn, generate files anyway (they can be installed later)
- If background auto-trigger fails: log error, do not block build

Never fail silently. Always report what worked and what didn't.
