---
name: uat-init
description: "Scans a repo, detects its stack, finds testable surfaces and scaffolds test infrastructure into .uat/manifest.json. Use when setting up UAT for a project or before /uat generate."
user-invocable: true
---

# UAT Init — Repository Scanner & Test Foundation

Scans any repository, detects its tech stack, discovers all testable surfaces (API endpoints, UI pages, auth flows, data models), and scaffolds a complete test infrastructure. Produces `.uat/manifest.json` — the machine-readable map of everything testable.

**Use when:** Setting up UAT testing for a new or existing project, onboarding a repo for adversarial testing, building test foundations before `/uat generate`.

ARGUMENTS: $ARGUMENTS

---

## Command Interface

```
/uat-init                     # Scan current repo
/uat-init --target <path>     # Scan repo at specific path
/uat-init --refresh           # Re-scan and merge (idempotent)
```

Parse ARGUMENTS for `--target <path>` or `--refresh`. Default: scan current working directory.

---

## Phase 1: Pre-flight

1. Determine target directory:
   - If `--target <path>`: use that path
   - Otherwise: use current working directory
2. Verify target is a valid directory with source code
3. Check for existing `.uat/manifest.json` — if exists and not `--refresh`, warn and offer to merge
4. Read existing test configuration files (don't clobber them later)

---

## Phase 2: Stack Detection

Scan the target repo and detect all of the following. Store results in `.uat/manifest.json` under the `stack` key.

### Package Managers
| Indicator | Detected As |
|-----------|-------------|
| `pnpm-lock.yaml` or `pnpm-workspace.yaml` | pnpm |
| `package-lock.json` | npm |
| `yarn.lock` | yarn |
| `requirements.txt` or `Pipfile` or `pyproject.toml` | pip/pipenv/poetry |
| `go.mod` | go |
| `Cargo.toml` | cargo |
| `Gemfile` | bundler |
| `*.csproj` or `*.sln` | dotnet |

### Frameworks
Read `package.json` dependencies, `requirements.txt`, `go.mod`, `Gemfile`, `*.csproj`:

| Indicator | Detected As |
|-----------|-------------|
| `@azure/functions` in deps | Azure Functions |
| `express` in deps | Express |
| `fastify` in deps | Fastify |
| `next` in deps | Next.js |
| `@sveltejs/kit` in deps | SvelteKit |
| `svelte` in deps (no kit) | Svelte |
| `react` in deps | React |
| `vue` in deps | Vue |
| `angular` in deps | Angular |
| `django` in requirements | Django |
| `flask` in requirements | Flask |
| `rails` in Gemfile | Rails |
| `gin-gonic` in go.mod | Gin |
| `Microsoft.AspNetCore` in csproj | ASP.NET |

### Test Frameworks
| Indicator | Detected As |
|-----------|-------------|
| `vitest` in devDeps or `vitest.config.*` | Vitest |
| `jest` in devDeps or `jest.config.*` | Jest |
| `playwright` in devDeps or `playwright.config.*` | Playwright |
| `cypress` in devDeps or `cypress.config.*` | Cypress |
| `pytest` in requirements or `conftest.py` | pytest |
| `rspec` in Gemfile | RSpec |
| `*_test.go` files exist | Go test |

### Databases
Scan dependencies, config files, connection strings, environment files:

| Indicator | Detected As |
|-----------|-------------|
| `mssql` or `tedious` in deps | MSSQL |
| `pg` or `postgres` in deps | PostgreSQL |
| `mysql2` or `mysql` in deps | MySQL |
| `better-sqlite3` or `sqlite3` in deps | SQLite |
| `mongodb` or `mongoose` in deps | MongoDB |
| `prisma` in deps + `schema.prisma` | Prisma ORM |
| `drizzle-orm` in deps | Drizzle ORM |
| `typeorm` in deps | TypeORM |
| `sequelize` in deps | Sequelize |

### UI Technology
Detect from framework detection above + check for:
- SvelteKit routes (`src/routes/`)
- Next.js pages (`pages/` or `app/`)
- React components (`src/components/`)
- Vue components (`src/components/*.vue`)
- Angular modules (`src/app/*.module.ts`)

### Monorepo Detection
- pnpm workspaces: read `pnpm-workspace.yaml` for package list
- npm workspaces: read `package.json` workspaces field
- Turborepo: check for `turbo.json`
- Nx: check for `nx.json`
- Lerna: check for `lerna.json`

For monorepos: scan each workspace package independently, aggregate results.

### Output Format
```json
{
  "stack": {
    "packageManager": "pnpm",
    "language": "typescript",
    "frameworks": ["Azure Functions", "Svelte"],
    "testFrameworks": ["Vitest", "Playwright"],
    "databases": ["MSSQL", "PostgreSQL"],
    "uiTech": ["Svelte"],
    "monorepo": {
      "type": "pnpm-workspaces",
      "packages": ["api", "apps/admin", "apps/client", "packages/types"]
    },
    "nodeVersion": ">=20.0.0"
  }
}
```

---

## Phase 3: Testable Surface Discovery

Discover all testable surfaces and store in `.uat/manifest.json` under the `surfaces` key.

### API Endpoints

**Azure Functions:** Scan `src/functions/` for `app.http()`, `app.timer()`, `app.storageBlob()` etc. Extract:
- Function name
- Route path (from `route` option)
- HTTP methods (from `methods` option)
- Auth level (from `authLevel` option)
- Handler file path

```javascript
// Pattern to detect:
app.http('function-name', { route: 'path', methods: ['GET'], handler: fn })
```

**Express/Fastify:** Scan for `app.get()`, `app.post()`, `router.get()`, etc. Extract route, method, middleware.

**Next.js/SvelteKit:** Scan route directories for API routes (`+server.ts`, `route.ts`).

**OpenAPI spec:** If `openapi.json`, `swagger.json`, or `*.yaml` with `openapi` field exists, parse it for all paths.

### UI Pages

**SvelteKit:** Scan `src/routes/` for `+page.svelte` files. Extract route path from directory structure.

**Next.js:** Scan `pages/` or `app/` for page files. Extract routes.

**React SPA:** Scan for route definitions (react-router `<Route>` components or route config objects).

### Auth Flows

Look for:
- Login endpoints (`auth-login`, `login`, `signin`)
- Session management (`auth-session`, `session`)
- Token refresh (`auth-refresh`, `refresh`)
- Password management (`auth-password`, `password`)
- Middleware with auth checks (`requireAuth`, `authenticate`, `authLevel`)

### Data Models

**Database migrations:** Scan migration directories for CREATE TABLE, ALTER TABLE statements. Extract table names, columns, types.

**TypeScript types:** Scan `types/` or `models/` directories for exported type/interface definitions.

**ORM models:** Scan for Prisma schema, Drizzle schema, TypeORM entities, Sequelize models.

### Surface Classification

Each discovered surface gets:
```json
{
  "id": "api-auth-login",
  "type": "api",
  "subtype": "http",
  "path": "/api/auth/login",
  "methods": ["POST"],
  "authRequired": false,
  "sourceFile": "src/functions/auth-login.ts",
  "parameters": [
    { "name": "email", "type": "string", "required": true },
    { "name": "password", "type": "string", "required": true }
  ],
  "tags": ["auth", "critical"]
}
```

Types: `api`, `ui`, `auth`, `data`, `webhook`, `scheduled`, `background`

### Tag Inference

Auto-tag based on path/name patterns:
- `auth`, `login`, `session`, `password` → `auth`, `critical`
- `admin`, `billing`, `payment` → `critical`
- `health`, `monitoring`, `metrics` → `observability`
- `webhook`, `callback` → `webhook`
- `upload`, `import`, `ingest` → `data-input`
- `export`, `download`, `report` → `data-output`

---

## Phase 4: OpenAPI Extraction / Generation

### If spec exists:
1. Validate against OpenAPI 3.0+ schema
2. Reference path in manifest under `openapi.existingSpec`
3. Cross-reference spec paths against discovered surfaces — flag gaps

### If no spec exists:
Generate one from discovered API surfaces:

```json
{
  "openapi": "3.0.3",
  "info": {
    "title": "{project name} API",
    "version": "1.0.0",
    "description": "Auto-generated from route analysis by /uat init"
  },
  "paths": {
    "/api/auth/login": {
      "post": {
        "operationId": "authLogin",
        "tags": ["auth"],
        "parameters": [],
        "requestBody": {
          "content": {
            "application/json": {
              "schema": { "$ref": "#/components/schemas/AuthLoginRequest" }
            }
          }
        },
        "responses": {
          "200": { "description": "Success" },
          "401": { "description": "Unauthorized" },
          "400": { "description": "Bad Request" }
        }
      }
    }
  }
}
```

For each endpoint:
- Infer request schema from TypeScript parameter types if available
- Infer response schema from TypeScript return types if available
- Default to generic schemas if types not inferrable
- Include auth requirements based on surface auth flags

Write to `.uat/openapi-generated.json`.

---

## Phase 5: Test Directory Scaffold

Create test directory structure. **Never overwrite existing files.**

```
tests/uat/
  api/               # API contract + business logic tests
  ui/
    pages/           # Page Object Model classes
  visual/
    baselines/       # Screenshot baselines
  data/
    factories/       # Data factories (positive + negative)
  adversarial/       # Adversarial/negative case tests
```

Create a `README.md` in each subdirectory explaining its purpose.

### Config File

Create `.uat/config.json`:
```json
{
  "version": "1.0",
  "environments": {
    "local": {
      "baseUrl": "http://localhost:{detected-port}",
      "authCredentials": "See .env or .env.test"
    },
    "staging": {
      "baseUrl": "",
      "authCredentials": "See .env.staging"
    },
    "production": {
      "baseUrl": "",
      "authCredentials": "GATED — requires --confirm-production"
    }
  },
  "shards": 4,
  "ci": {
    "provider": "github-actions",
    "smokeOnPR": true,
    "regressionNightly": true,
    "fullOnRelease": true
  },
  "thresholds": {
    "passRate": 0.95,
    "p0Failures": 0,
    "smokePassRate": 1.0,
    "regressionRate": 0.02,
    "adversarialCoverage": 0.8
  }
}
```

Detect local port from:
- Azure Functions: default 7071
- Express/Fastify: check `PORT` in env or code, default 3000
- Next.js: default 3000
- SvelteKit: default 5173

---

## Phase 6: Data Factory Generation

Generate data factories in the detected language. For TypeScript projects:

For each discovered data model (from migrations, types, API request schemas):

```typescript
import { faker } from '@faker-js/faker'

// Auto-generated by /uat init — do not edit header
// Model: {ModelName}
// Source: {migration file or type file}

export const {modelName}Factory = {
  valid: () => ({
    // Positive case — realistic valid data
    field1: faker.internet.email(),
    field2: faker.person.fullName(),
    // ... from detected fields
  }),

  invalid: {
    emptyNull: [
      { ...valid(), field1: '' },
      { ...valid(), field1: null },
      { ...valid(), field2: undefined },
    ],
    typeMismatch: [
      { ...valid(), field1: 12345 },           // number where string expected
      { ...valid(), field2: ['array'] },        // array where string expected
      { ...valid(), numField: 'not-a-number' }, // string where number expected
    ],
    boundary: [
      { ...valid(), field1: 'x'.repeat(256) },     // max length +1
      { ...valid(), numField: -1 },                  // negative
      { ...valid(), numField: 0 },                   // zero
      { ...valid(), dateField: '2099-12-31' },       // far future
      { ...valid(), dateField: '1970-01-01T00:00:00Z' }, // epoch
    ],
    injection: [
      { ...valid(), field1: "'; DROP TABLE users; --" },
      { ...valid(), field1: '<script>alert("xss")</script>' },
      { ...valid(), field1: '$(cat /etc/passwd)' },
      { ...valid(), field1: '../../../etc/passwd' },
      { ...valid(), field1: '{{7*7}}' },              // template injection
    ],
    auth: [
      // Generated at test level, not factory level
    ],
    state: [
      // Generated at test level — sequence-dependent
    ],
    format: [
      { ...valid(), emailField: 'not-an-email' },
      { ...valid(), phoneField: 'abc123' },
      { ...valid(), dateField: '13/25/2024' },       // invalid date
      { ...valid(), urlField: 'not://a-url' },
    ],
    encoding: [
      { ...valid(), field1: '\u202Ereversed\u202C' },  // RTL override
      { ...valid(), field1: '\u0000null\u0000byte' },   // null bytes
      { ...valid(), field1: '🎉🔥💯' },                // emoji
      { ...valid(), field1: 'Tes\u0301t' },             // combining characters
    ],
  }
}
```

Write one factory file per model to `tests/uat/data/factories/{modelName}.factory.ts`.

Generate an `index.ts` barrel file exporting all factories.

---

## Phase 7: Manifest Assembly & Idempotency

### Manifest Schema

Write `.uat/manifest.json`:
```json
{
  "version": "1.0",
  "project": "{project name from package.json or directory}",
  "lastScan": "2026-04-03T12:00:00Z",
  "scanCount": 1,
  "stack": { /* from Phase 2 */ },
  "surfaces": [ /* from Phase 3 */ ],
  "openapi": {
    "existingSpec": null,
    "generatedSpec": ".uat/openapi-generated.json"
  },
  "models": [ /* discovered data models */ ],
  "coverage": {
    "totalSurfaces": 0,
    "withTests": 0,
    "withAdversarial": 0,
    "withVisual": 0
  }
}
```

### Schema Documentation

Write `.uat/SCHEMA.md` documenting the manifest format, all field definitions, and surface type taxonomy.

### Idempotency Rules

When `--refresh` or re-running on existing manifest:
1. Read existing `.uat/manifest.json`
2. Run full scan
3. **Merge strategy:**
   - Surfaces: union by ID — new surfaces added, existing surfaces updated, removed surfaces marked `deprecated: true` (not deleted)
   - Stack: overwrite with fresh detection
   - Coverage: recalculate from merged surfaces
4. Increment `scanCount`
5. Update `lastScan`
6. **Never touch files in `tests/uat/`** — those are user-authored or generated tests
7. **Never overwrite `.uat/config.json`** — user may have customised it

---

## Phase 8: Summary Report

After all phases complete, output a summary:

```
## UAT Init Complete

**Target:** {path}
**Stack:** {language} / {framework} / {test framework}
**Surfaces discovered:** {count} ({by type breakdown})
**Data models:** {count}
**Factories generated:** {count}
**OpenAPI spec:** {existing | generated | none}

### Files created:
- .uat/manifest.json ({surface count} surfaces)
- .uat/config.json (environment config)
- .uat/SCHEMA.md (manifest documentation)
- .uat/openapi-generated.json (if generated)
- tests/uat/ (directory scaffold)
- tests/uat/data/factories/ ({count} factories)

### Next steps:
1. Review .uat/config.json — set environment URLs
2. Run `/uat generate` to create test suites from manifest
3. Run `/uat run --smoke` to execute smoke tests
```

---

## Error Handling

- If target directory is empty or not a code project: report and exit
- If stack cannot be detected: report what was found, continue with partial manifest
- If no API endpoints found: warn but continue (UI-only projects are valid)
- If OpenAPI generation fails: skip, note in manifest, continue
- If factory generation fails for a model: skip that model, note in manifest, continue

Never fail silently. Always report what worked and what didn't.
