# Step 3: Parameterised data fixtures

Generate test fixtures using data factories:

```typescript
import { {model}Factory } from '../../data/factories/{model}.factory'

const validData = {model}Factory.valid()
const invalidData = {model}Factory.invalid

test.describe('@regression Form validation', () => {
  for (const [category, cases] of Object.entries(invalidData)) {
    test.describe(`${category} inputs`, () => {
      for (const [i, data] of cases.entries()) {
        test(`rejects ${category} case ${i + 1}`, async ({ page }) => {
          // Fill form with invalid data
          // Submit
          // Expect validation error
        })
      }
    })
  }
})
```

---

Reference for the `uat-generate` skill.
