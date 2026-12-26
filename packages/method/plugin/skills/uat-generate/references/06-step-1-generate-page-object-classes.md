# Step 1: Generate Page Object classes

For each UI surface in the manifest, create a Page Object class.

Write to `tests/uat/ui/pages/{PageName}.ts`:

```typescript
import { type Page, type Locator } from '@playwright/test'

export class {PageName}Page {
  readonly page: Page

  // --- Locators ---
  readonly heading: Locator
  readonly nav: Locator
  // {Auto-detect key elements from route analysis:}
  // - Forms: input fields, submit buttons
  // - Tables: data rows, pagination
  // - Actions: buttons, links, dropdowns
  // - Status: alerts, toasts, loading indicators

  constructor(page: Page) {
    this.page = page
    this.heading = page.locator('h1, [data-testid="page-heading"]')
    this.nav = page.locator('nav, [data-testid="navigation"]')
    // ... element locators from codebase analysis
  }

  // --- Navigation ---
  async goto(): Promise<void> {
    await this.page.goto('{route-path}')
    await this.page.waitForLoadState('networkidle')
  }

  // --- Actions ---
  // {Generated per discovered interaction:}
  // async fillForm(data: Record<string, string>): Promise<void>
  // async submitForm(): Promise<void>
  // async clickAction(name: string): Promise<void>
  // async selectRow(index: number): Promise<void>

  // --- Assertions ---
  async isVisible(): Promise<boolean> {
    return this.heading.isVisible()
  }

  async getTitle(): Promise<string> {
    return this.heading.textContent() ?? ''
  }
}
```

**Locator strategy (priority order):**
1. `data-testid` attributes (if codebase uses them)
2. ARIA roles and labels
3. Semantic HTML (form labels, headings, nav landmarks)
4. CSS selectors (last resort)

Scan the target codebase for existing `data-testid` patterns. If none found, use ARIA/semantic selectors and note in output: "Consider adding data-testid attributes for more stable selectors."

---

Reference for the `uat-generate` skill.
