# Framework 2: Complexity Trade-off Analysis

**Simplicity Score Calculation:**

```
Score = (Lines of Code) + (Cyclomatic Complexity × 2) + (Dependencies × 3)

< 20  → Simple enough, implement directly
20-50 → Consider simpler alternative
> 50  → Defer complexity to refactor phase
```

**Example Evaluation:**

```typescript
// Option A: Direct implementation (Score: 45)
function calculateShipping(
  weight: number,
  distance: number,
  express: boolean,
): number {
  let base = weight * 0.5 + distance * 0.1;
  if (express) base *= 2;
  if (weight > 50) base += 10;
  if (distance > 1000) base += 20;
  return base;
}

// Option B: Simplest for green phase (Score: 15)
function calculateShipping(
  weight: number,
  distance: number,
  express: boolean,
): number {
  return express ? 50 : 25; // Fake it until more tests drive real logic
}
```

_Choose Option B for green phase, evolve to Option A as tests require._

---

Reference for the `tdd-green` skill.
