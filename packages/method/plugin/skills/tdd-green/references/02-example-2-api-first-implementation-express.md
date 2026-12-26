# Example 2: API-First Implementation (Express)

**Test Requirements:**

```javascript
describe("POST /api/tasks", () => {
  it("should create task and return 201", async () => {
    const res = await request(app)
      .post("/api/tasks")
      .send({ title: "Test Task" });

    expect(res.status).toBe(201);
    expect(res.body.id).toBeDefined();
    expect(res.body.title).toBe("Test Task");
  });
});
```

**Stage 1: Hardcoded Response**

```javascript
app.post("/api/tasks", (req, res) => {
  res.status(201).json({ id: "1", title: req.body.title });
});
```

_Tests pass immediately. No logic needed yet._

**Stage 2: Simple Logic**

```javascript
let tasks = [];
let nextId = 1;

app.post("/api/tasks", (req, res) => {
  const task = { id: String(nextId++), title: req.body.title };
  tasks.push(task);
  res.status(201).json(task);
});
```

_Minimal state management. Ready for more tests._

**Stage 3: Layered Architecture (Refactor)**

```javascript
// Controller
app.post('/api/tasks', async (req, res) => {
  try {
    const task = await taskService.create(req.body);
    res.status(201).json(task);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Service layer
class TaskService {
  constructor(private repository: TaskRepository) {}

  async create(data: CreateTaskDto): Promise<Task> {
    this.validate(data);
    return this.repository.save(data);
  }
}
```

_Proper separation of concerns added during refactor phase._

---

Reference for the `tdd-green` skill.
