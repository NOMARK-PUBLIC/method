# Step 5: Endpoint group coverage

For projects with multiple endpoint domains, generate a coverage matrix showing which endpoint groups Schemathesis covers:

```
Schemathesis Coverage:
  auth endpoints:     12/12 paths covered
  clients endpoints:  8/8 paths covered
  data endpoints:     15/15 paths covered
  reports endpoints:  6/6 paths covered
  monitoring:         4/4 paths covered
  billing:            3/3 paths covered
  ─────────────────────────────────────
  Total:              48/48 paths in spec
```

Report any paths in the manifest but missing from the OpenAPI spec as gaps.

---

---

Reference for the `uat-generate` skill.
