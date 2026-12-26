# Step 2: UI adversarial tests

For each UI form in the manifest, generate adversarial Playwright tests.

Write to `tests/uat/adversarial/{page}.adversarial.spec.ts`:

```typescript
import { test, expect } from '@playwright/test'
import { {PageName}Page } from '../ui/pages/{PageName}'

test.describe('@adversarial {PageName} form', () => {
  // Category 6: State — double-click submit
  test('handles double-click on submit', async ({ page }) => {
    const target = new {PageName}Page(page)
    await target.goto()
    await target.fillForm({model}Factory.valid())
    // Click submit twice rapidly
    await Promise.all([
      target.submitButton.click(),
      target.submitButton.click(),
    ])
    // Should not create duplicate entries or crash
  })

  // Category 4: Injection — XSS in form fields
  test('sanitises XSS in text inputs', async ({ page }) => {
    const target = new {PageName}Page(page)
    await target.goto()
    await target.nameField.fill('<script>alert(1)</script>')
    await target.submit()
    // If accepted, verify the output is escaped
    const content = await page.content()
    expect(content).not.toContain('<script>alert(1)</script>')
  })

  // Category 8: Encoding — emoji and special characters
  test('handles emoji input gracefully', async ({ page }) => {
    const target = new {PageName}Page(page)
    await target.goto()
    await target.nameField.fill('Test 🎉 Name 💯')
    await target.submit()
    // Should either accept or show a validation message, not crash
  })
})
```

---

Reference for the `uat-generate` skill.
