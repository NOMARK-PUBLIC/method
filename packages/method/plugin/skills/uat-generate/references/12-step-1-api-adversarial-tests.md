# Step 1: API adversarial tests

For each API endpoint in the manifest, generate a test file applying all applicable categories.

Write to `tests/uat/adversarial/{domain}.adversarial.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import { {model}Factory } from '../data/factories/{model}.factory'

const BASE_URL = process.env.UAT_BASE_URL || 'http://localhost:{port}'

describe('@adversarial {Domain} API', () => {
  let authToken: string

  beforeAll(async () => {
    // Obtain valid auth token
    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: process.env.UAT_TEST_EMAIL || 'test@example.com',
        password: process.env.UAT_TEST_PASSWORD || 'test-password',
      }),
    })
    authToken = (await res.json()).token || ''
  })

  // --- Category 1: Empty/Null ---
  describe('@negative empty/null payloads', () => {
    for (const payload of {model}Factory.invalid.emptyNull) {
      it(`rejects empty/null: ${JSON.stringify(payload).slice(0, 80)}`, async () => {
        const res = await fetch(`${BASE_URL}/{endpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`,
          },
          body: JSON.stringify(payload),
        })
        expect(res.status).toBeGreaterThanOrEqual(400)
        expect(res.status).toBeLessThan(500)
      })
    }
  })

  // --- Category 2: Type Mismatch ---
  describe('@negative type mismatch', () => {
    for (const payload of {model}Factory.invalid.typeMismatch) {
      it(`rejects type mismatch: ${JSON.stringify(payload).slice(0, 80)}`, async () => {
        const res = await fetch(`${BASE_URL}/{endpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`,
          },
          body: JSON.stringify(payload),
        })
        expect(res.status).toBeGreaterThanOrEqual(400)
        expect(res.status).toBeLessThan(500)
      })
    }
  })

  // --- Category 3: Boundary ---
  describe('@negative boundary values', () => {
    for (const payload of {model}Factory.invalid.boundary) {
      it(`handles boundary: ${JSON.stringify(payload).slice(0, 80)}`, async () => {
        const res = await fetch(`${BASE_URL}/{endpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`,
          },
          body: JSON.stringify(payload),
        })
        // Boundary values should either be rejected (400) or handled gracefully
        expect(res.status).not.toBe(500)
      })
    }
  })

  // --- Category 4: Injection ---
  describe('@negative @adversarial injection payloads', () => {
    const sqlInjections = [
      "' OR '1'='1",
      "'; DROP TABLE users; --",
      "' UNION SELECT * FROM users --",
      "1; EXEC xp_cmdshell('dir')",
      "' AND 1=CONVERT(int,(SELECT TOP 1 table_name FROM information_schema.tables))--",
      "admin'--",
      "' OR 1=1#",
      "'; WAITFOR DELAY '0:0:5'--",
      "1' ORDER BY 1--",
      "' HAVING 1=1--",
    ]

    const xssPayloads = [
      '<script>alert("xss")</script>',
      '<img src=x onerror=alert(1)>',
      '"><script>alert(1)</script>',
      "javascript:alert('xss')",
      '<svg onload=alert(1)>',
      '{{constructor.constructor("return this")()}}',
      '<iframe src="javascript:alert(1)">',
      '<body onload=alert(1)>',
      "'-alert(1)-'",
      '<math><mi>x</mi><annotation-xml encoding="text/html"><script>alert(1)</script></annotation-xml></math>',
    ]

    const commandInjections = [
      '; cat /etc/passwd',
      '$(cat /etc/passwd)',
      '`cat /etc/passwd`',
      '| ls -la',
      '&& whoami',
    ]

    const pathTraversals = [
      '../../../etc/passwd',
      '..\\..\\..\\windows\\system32\\config\\sam',
      '%2e%2e%2f%2e%2e%2f',
      '....//....//etc/passwd',
      '/etc/passwd%00.jpg',
    ]

    for (const payload of sqlInjections) {
      it(`blocks SQL injection: ${payload.slice(0, 40)}`, async () => {
        const data = { ...{model}Factory.valid(), name: payload }
        const res = await fetch(`${BASE_URL}/{endpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`,
          },
          body: JSON.stringify(data),
        })
        // Should not cause 500 (server error = possible injection success)
        expect(res.status).not.toBe(500)
      })
    }

    for (const payload of xssPayloads) {
      it(`sanitises XSS: ${payload.slice(0, 40)}`, async () => {
        const data = { ...{model}Factory.valid(), name: payload }
        const res = await fetch(`${BASE_URL}/{endpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`,
          },
          body: JSON.stringify(data),
        })
        if (res.status === 200 || res.status === 201) {
          const body = await res.text()
          // Response should not contain unescaped script tags
          expect(body).not.toContain('<script>')
          expect(body).not.toContain('onerror=')
        }
      })
    }

    for (const payload of commandInjections) {
      it(`blocks command injection: ${payload.slice(0, 40)}`, async () => {
        const data = { ...{model}Factory.valid(), name: payload }
        const res = await fetch(`${BASE_URL}/{endpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`,
          },
          body: JSON.stringify(data),
        })
        expect(res.status).not.toBe(500)
      })
    }

    for (const payload of pathTraversals) {
      it(`blocks path traversal: ${payload.slice(0, 40)}`, async () => {
        const data = { ...{model}Factory.valid(), filePath: payload }
        const res = await fetch(`${BASE_URL}/{endpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`,
          },
          body: JSON.stringify(data),
        })
        expect(res.status).not.toBe(200)
      })
    }
  })

  // --- Category 5: Auth ---
  describe('@negative @adversarial auth attacks', () => {
    it('rejects requests with no token', async () => {
      const res = await fetch(`${BASE_URL}/{endpoint}`, {
        method: 'GET',
      })
      expect(res.status).toBe(401)
    })

    it('rejects requests with expired token', async () => {
      const res = await fetch(`${BASE_URL}/{endpoint}`, {
        headers: { 'Authorization': 'Bearer expired.token.value' },
      })
      expect(res.status).toBe(401)
    })

    it('rejects requests with malformed token', async () => {
      const res = await fetch(`${BASE_URL}/{endpoint}`, {
        headers: { 'Authorization': 'Bearer not-a-jwt' },
      })
      expect(res.status).toBe(401)
    })

    it('rejects requests with wrong role', async () => {
      // Obtain a token with limited permissions
      // Attempt an admin-only endpoint
      // Expect 403
    })
  })

  // --- Category 6: State ---
  describe('@negative @adversarial state attacks', () => {
    it('handles duplicate submissions', async () => {
      const payload = {model}Factory.valid()
      const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authToken}`,
      }
      // Send same request twice rapidly
      const [res1, res2] = await Promise.all([
        fetch(`${BASE_URL}/{endpoint}`, { method: 'POST', headers, body: JSON.stringify(payload) }),
        fetch(`${BASE_URL}/{endpoint}`, { method: 'POST', headers, body: JSON.stringify(payload) }),
      ])
      // At least one should succeed, neither should 500
      expect(res1.status).not.toBe(500)
      expect(res2.status).not.toBe(500)
    })

    it('handles out-of-order operations', async () => {
      // e.g., try to update an entity that hasn't been created
      const res = await fetch(`${BASE_URL}/{endpoint}/non-existent-id`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({model}Factory.valid()),
      })
      expect(res.status).toBe(404)
    })
  })

  // --- Category 7: Format ---
  describe('@negative format violations', () => {
    for (const payload of {model}Factory.invalid.format) {
      it(`rejects bad format: ${JSON.stringify(payload).slice(0, 80)}`, async () => {
        const res = await fetch(`${BASE_URL}/{endpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`,
          },
          body: JSON.stringify(payload),
        })
        expect(res.status).toBeGreaterThanOrEqual(400)
        expect(res.status).toBeLessThan(500)
      })
    }
  })

  // --- Category 8: Encoding ---
  describe('@negative encoding edge cases', () => {
    for (const payload of {model}Factory.invalid.encoding) {
      it(`handles encoding edge case: ${JSON.stringify(payload).slice(0, 80)}`, async () => {
        const res = await fetch(`${BASE_URL}/{endpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`,
          },
          body: JSON.stringify(payload),
        })
        // Should not cause server error
        expect(res.status).not.toBe(500)
      })
    }
  })
})
```

---

Reference for the `uat-generate` skill.
