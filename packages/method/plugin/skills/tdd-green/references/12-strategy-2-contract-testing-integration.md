# Strategy 2: Contract Testing Integration

```typescript
// Define contract
const userServiceContract = {
  create: {
    input: { email: "string", name: "string" },
    output: { id: "string", email: "string", name: "string" },
  },
};

// Green phase: Implementation matches contract
class UserService {
  create(data: { email: string; name: string }) {
    return { id: "123", ...data }; // Minimal but contract-compliant
  }
}

// Contract test ensures compliance
describe("UserService Contract", () => {
  it("should match create contract", () => {
    const result = userService.create({ email: "test@test.com", name: "Test" });
    expect(typeof result.id).toBe("string");
    expect(typeof result.email).toBe("string");
    expect(typeof result.name).toBe("string");
  });
});
```

---

Reference for the `tdd-green` skill.
