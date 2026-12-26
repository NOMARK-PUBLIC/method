# Step 1: Screenshot baseline tests

For each UI page in the manifest, generate screenshot assertions across viewports.

Write to `tests/uat/visual/screenshots.spec.ts`:

```typescript
import { test, expect } from '@playwright/test'
import { LoginPage } from '../ui/pages/LoginPage'
// ... import all page objects

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 720 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 375, height: 812 },
]

// {Generated per UI surface in manifest}
for (const viewport of VIEWPORTS) {
  test.describe(`@visual ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } })

    test('{PageName} screenshot baseline', async ({ page }) => {
      // Login if auth required
      const target = new {PageName}Page(page)
      await target.goto()
      await expect(page).toHaveScreenshot(
        `{page-name}-${viewport.name}.png`,
        { fullPage: true, maxDiffPixelRatio: 0.01 }
      )
    })
  })
}
```

**Baseline storage:** `tests/uat/visual/baselines/` — Playwright stores baselines here automatically on first run. Subsequent runs compare against baselines.

**Viewport selection:** Desktop, tablet, mobile by default. If manifest detects responsive breakpoints from CSS/Tailwind config, use those instead.

---

Reference for the `uat-generate` skill.
