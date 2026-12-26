# Step 3: Copy assertion tests

Write `tests/uat/visual/copy.spec.ts`:

```typescript
import { test, expect } from '@playwright/test'
import copyRegistry from '../../../.uat/copy-registry.json'

const BASE_URL = process.env.UAT_BASE_URL || 'http://localhost:{port}'

for (const [pageName, pageData] of Object.entries(copyRegistry.pages)) {
  test.describe(`@visual Copy: ${pageName}`, () => {
    test.beforeEach(async ({ page }) => {
      // Navigate to page (with auth if needed)
      await page.goto(`${BASE_URL}/{route-for-page}`)
    })

    // Heading assertions
    for (const heading of pageData.headings) {
      test(`heading "${heading.expected}" is present`, async ({ page }) => {
        const el = page.locator(heading.selector).first()
        await expect(el).toBeVisible()
        const text = await el.textContent()
        if (Array.isArray(heading.expected)) {
          expect(heading.expected).toContain(text?.trim())
        } else {
          expect(text?.trim()).toBe(heading.expected)
        }
      })
    }

    // CTA assertions
    for (const cta of pageData.ctas) {
      test(`CTA "${cta.expected}" is present`, async ({ page }) => {
        const el = page.locator(cta.selector).first()
        await expect(el).toBeVisible()
        await expect(el).toHaveText(cta.expected)
      })
    }

    // Label assertions
    for (const label of (pageData.labels || [])) {
      test(`label "${label.expected}" is present`, async ({ page }) => {
        const el = page.locator(label.selector).first()
        await expect(el).toHaveText(label.expected)
      })
    }
  })
}
```

---

---

Reference for the `uat-generate` skill.
