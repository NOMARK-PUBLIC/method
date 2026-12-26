# Step 2: Copy registry

Build a copy registry of all expected text content per page.

Write `.uat/copy-registry.json`:

```json
{
  "version": "1.0",
  "pages": {
    "{page-name}": {
      "headings": [
        { "selector": "h1", "expected": "{heading text from codebase}" },
        { "selector": "h2", "expected": ["{subheading 1}", "{subheading 2}"] }
      ],
      "ctas": [
        { "selector": "[data-testid='primary-cta']", "expected": "{CTA text}" }
      ],
      "errors": [
        { "trigger": "empty-form-submit", "expected": "{error message text}" }
      ],
      "labels": [
        { "selector": "label[for='{field}']", "expected": "{label text}" }
      ]
    }
  }
}
```

**How to populate:**
1. Read page components from codebase — extract string literals, i18n keys
2. If i18n is used: read default locale file for actual strings
3. If hardcoded strings: extract from JSX/Svelte/Vue templates
4. If neither: create empty entries with `"expected": "TODO"` placeholders

---

Reference for the `uat-generate` skill.
