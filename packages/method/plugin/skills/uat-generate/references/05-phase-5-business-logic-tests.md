# Phase 5: Business Logic Tests

Generate hand-crafted API tests for domain-specific scenarios that Schemathesis cannot infer from a spec alone. These tests validate workflows, sequencing, role-based access, and idempotency.

### Step 1: Group surfaces by domain

Group API surfaces from the manifest by their tag or path prefix:

```
auth     → login, session, refresh, logout, password
clients  → CRUD operations on client entities
data     → upload, import, export, transform
reports  → generation, download, scheduling
billing  → invoices, subscriptions, payments
admin    → user management, settings, configuration
```

Each domain gets its own test file: `tests/uat/api/{domain}.test.ts`

### Step 2: Test template per domain

For each domain, generate tests covering these categories. Adapt the test framework to the detected stack.

**TypeScript / Vitest template:**

```typescript
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
// Import data factories from F-016
import { {model}Factory } from '../data/factories/{model}.factory'

const BASE_URL = process.env.UAT_BASE_URL || 'http://localhost:{port}'

describe('{Domain} API', () => {
  let authToken: string

  beforeAll(async () => {
    // Auth setup — obtain token for authenticated requests
    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: process.env.UAT_TEST_EMAIL || 'test@example.com',
        password: process.env.UAT_TEST_PASSWORD || 'test-password',
      }),
    })
    const data = await res.json()
    authToken = data.token || data.accessToken || ''
  })

  // --- @smoke: Happy path CRUD ---
  describe('@smoke CRUD operations', () => {
    let createdId: string

    it('creates a {entity}', async () => {
      const payload = {model}Factory.valid()
      const res = await fetch(`${BASE_URL}/{endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify(payload),
      })
      expect(res.status).toBe(201)
      const body = await res.json()
      expect(body.id).toBeDefined()
      createdId = body.id
    })

    it('reads the created {entity}', async () => {
      const res = await fetch(`${BASE_URL}/{endpoint}/${createdId}`, {
        headers: { 'Authorization': `Bearer ${authToken}` },
      })
      expect(res.status).toBe(200)
    })

    it('updates the {entity}', async () => {
      const res = await fetch(`${BASE_URL}/{endpoint}/${createdId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({ /* updated fields */ }),
      })
      expect([200, 204]).toContain(res.status)
    })

    it('deletes the {entity}', async () => {
      const res = await fetch(`${BASE_URL}/{endpoint}/${createdId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${authToken}` },
      })
      expect([200, 204]).toContain(res.status)
    })
  })

  // --- @regression: Role-based access ---
  describe('@regression role-based access', () => {
    it('rejects unauthenticated requests', async () => {
      const res = await fetch(`${BASE_URL}/{endpoint}`)
      expect(res.status).toBe(401)
    })

    it('rejects requests with wrong role', async () => {
      // Use a token with insufficient permissions
      const res = await fetch(`${BASE_URL}/{endpoint}`, {
        headers: { 'Authorization': `Bearer ${/* limited-role-token */}` },
      })
      expect(res.status).toBe(403)
    })
  })

  // --- @regression: Workflow sequencing ---
  describe('@regression workflow sequencing', () => {
    it('enforces correct state transitions', async () => {
      // e.g., cannot publish a draft report without generating it first
    })
  })

  // --- @regression: Idempotency ---
  describe('@regression idempotency', () => {
    it('handles duplicate POST requests gracefully', async () => {
      const payload = {model}Factory.valid()
      const res1 = await fetch(`${BASE_URL}/{endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify(payload),
      })
      const res2 = await fetch(`${BASE_URL}/{endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify(payload),
      })
      // Should either create a second entity or return conflict
      expect([201, 409]).toContain(res2.status)
    })
  })

  // --- @negative: Error cases ---
  describe('@negative error responses', () => {
    it('returns 404 for non-existent {entity}', async () => {
      const res = await fetch(`${BASE_URL}/{endpoint}/non-existent-id`, {
        headers: { 'Authorization': `Bearer ${authToken}` },
      })
      expect(res.status).toBe(404)
    })

    it('returns 400 for invalid payload', async () => {
      const res = await fetch(`${BASE_URL}/{endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({}),
      })
      expect(res.status).toBe(400)
    })
  })

  // --- @p0: Critical path ---
  describe('@p0 critical path', () => {
    // Domain-specific critical scenarios
    // auth: full login → session → refresh → logout cycle
    // data: upload → validate → process → retrieve
    // billing: create invoice → charge → receipt
  })
})
```

### Step 3: Domain-specific generation rules

When generating tests, read the actual endpoint signatures from the manifest and adapt:

**Auth domain (@p0):**
- Full lifecycle: login → session check → token refresh → logout
- Password reset flow: request → validate token → set new password
- Session expiry: login → wait → attempt action → expect 401
- Concurrent sessions: login twice → both sessions valid

**CRUD domains (clients, data, etc.):**
- List with pagination: page 1, page 2, page beyond range
- Filter/search: by name, by date range, by status
- Sorting: ascending, descending, by different fields
- Bulk operations: if endpoints support batch create/update/delete

**Report domain:**
- Generation lifecycle: request → poll status → download
- Parameterised reports: different date ranges, groupings, filters
- Large dataset handling: timeouts, pagination of results

### Step 4: Tag tests

Every test must include tags via describe block naming:

- `@smoke` — happy path, runs on every PR
- `@regression` — full coverage, runs nightly
- `@negative` — error cases and edge cases
- `@p0` — critical path, must pass for deploy gate

### Step 5: Factory integration

For each test file, import the corresponding data factory from `tests/uat/data/factories/`.
If no factory exists for a model, generate inline test data with a comment: `// TODO: create factory via /uat init --refresh`.

---

---

Reference for the `uat-generate` skill.
