# Example 1: Minimal → Production-Ready (User Service)

**Test Requirements:**

```typescript
describe("UserService", () => {
  it("should create a new user", async () => {
    const user = await userService.create({
      email: "test@example.com",
      name: "Test",
    });
    expect(user.id).toBeDefined();
    expect(user.email).toBe("test@example.com");
  });

  it("should find user by email", async () => {
    await userService.create({ email: "test@example.com", name: "Test" });
    const user = await userService.findByEmail("test@example.com");
    expect(user).toBeDefined();
  });
});
```

**Stage 1: Fake It (Minimal)**

```typescript
class UserService {
  create(data: { email: string; name: string }) {
    return { id: "123", email: data.email, name: data.name };
  }

  findByEmail(email: string) {
    return { id: "123", email: email, name: "Test" };
  }
}
```

_Tests pass. Implementation is obviously fake but validates test structure._

**Stage 2: Simple Real Implementation**

```typescript
class UserService {
  private users: Map<string, User> = new Map();
  private nextId = 1;

  create(data: { email: string; name: string }) {
    const user = { id: String(this.nextId++), ...data };
    this.users.set(user.email, user);
    return user;
  }

  findByEmail(email: string) {
    return this.users.get(email) || null;
  }
}
```

_In-memory storage. Tests pass. Good enough for green phase._

**Stage 3: Production-Ready (Refactor Phase)**

```typescript
class UserService {
  constructor(private db: Database) {}

  async create(data: { email: string; name: string }) {
    const existing = await this.db.query(
      "SELECT * FROM users WHERE email = ?",
      [data.email],
    );
    if (existing) throw new Error("User exists");

    const id = await this.db.insert("users", data);
    return { id, ...data };
  }

  async findByEmail(email: string) {
    return this.db.queryOne("SELECT * FROM users WHERE email = ?", [email]);
  }
}
```

_Database integration, error handling, validation - saved for refactor phase._

---

Reference for the `tdd-green` skill.
