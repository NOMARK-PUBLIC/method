# Step 2: Generate flow tests

For each user flow (login, CRUD operations, navigation), generate a spec file.

Write to `tests/uat/ui/flows/{flow}.spec.ts`:

```typescript
import { test, expect } from '@playwright/test'
import { LoginPage } from '../pages/LoginPage'
import { DashboardPage } from '../pages/DashboardPage'
// ... import relevant page objects

const BASE_URL = process.env.UAT_BASE_URL || 'http://localhost:{port}'

test.describe('@smoke Login Flow', () => {
  test('user can log in with valid credentials', async ({ page }) => {
    const loginPage = new LoginPage(page)
    await loginPage.goto()
    await loginPage.fillEmail(process.env.UAT_TEST_EMAIL || 'test@example.com')
    await loginPage.fillPassword(process.env.UAT_TEST_PASSWORD || 'test-password')
    await loginPage.submit()

    const dashboard = new DashboardPage(page)
    await expect(dashboard.heading).toBeVisible()
  })

  test('shows error for invalid credentials', async ({ page }) => {
    const loginPage = new LoginPage(page)
    await loginPage.goto()
    await loginPage.fillEmail('invalid@example.com')
    await loginPage.fillPassword('wrong-password')
    await loginPage.submit()

    await expect(loginPage.errorMessage).toBeVisible()
  })
})

test.describe('@regression Navigation', () => {
  test.beforeEach(async ({ page }) => {
    // Login before each test
    const loginPage = new LoginPage(page)
    await loginPage.goto()
    await loginPage.login(
      process.env.UAT_TEST_EMAIL || 'test@example.com',
      process.env.UAT_TEST_PASSWORD || 'test-password'
    )
  })

  test('navigates to all main pages', async ({ page }) => {
    // Test navigation to each discovered UI route
    // {Generated per manifest UI surface}
  })
})

test.describe('@regression CRUD Operations', () => {
  // {Generated per entity that has UI forms}
  test('creates a new {entity} via form', async ({ page }) => {
    // Navigate to create page
    // Fill form with factory data
    // Submit
    // Verify success state
  })
})
```

---

Reference for the `uat-generate` skill.
