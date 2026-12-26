# Observability-Driven Development

**Add observability hooks during green phase:**

```typescript
class OrderService {
  async createOrder(data: CreateOrderDto): Promise<Order> {
    console.log("[OrderService] Creating order", { data }); // Simple logging

    const order = { id: "123", ...data };

    console.log("[OrderService] Order created", { orderId: order.id }); // Success log

    return order;
  }
}

// Refactor: Structured logging
class OrderService {
  constructor(private logger: Logger) {}

  async createOrder(data: CreateOrderDto): Promise<Order> {
    this.logger.info("order.create.start", { data });

    const order = await this.repository.save(data);

    this.logger.info("order.create.success", {
      orderId: order.id,
      duration: Date.now() - start,
    });

    return order;
  }
}
```

Tests to make pass: $ARGUMENTS

---

Reference for the `tdd-green` skill.
