# Layer-specific evidence sections

**API (Schemathesis/Business):**
```markdown
### Request
- **Method:** {method}
- **URL:** {url}
- **Status:** {response_status}

<details>
<summary>Request Body</summary>

\`\`\`json
{request_body}
\`\`\`

</details>

<details>
<summary>Response Body</summary>

\`\`\`json
{response_body}
\`\`\`

</details>
```

**UI (Playwright):**
```markdown
### Screenshot
[Attached below or linked to .uat/results/screenshots/{name}.png]

### Console Errors
\`\`\`
{console_errors}
\`\`\`

### DOM Snapshot
[Linked to .uat/results/dom/{name}.html]
```

**Adversarial:**
```markdown
### Attack Details
- **Category:** {category} (injection/auth/state/format/etc.)
- **Payload:** `{payload}`
- **Expected:** {expected_response}
- **Actual:** {actual_response}
```

**Visual:**
```markdown
### Baseline vs Actual
- **Diff:** {diffPercent}%
- **Viewport:** {viewport}
- **Baseline:** [linked to tests/uat/visual/baselines/{name}.png]
- **Actual:** [linked to .uat/results/screenshots/{name}-actual.png]
```

---

Reference for the `uat-defects` skill.
