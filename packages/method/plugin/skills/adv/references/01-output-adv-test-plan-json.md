# Output: `.adv/test-plan.json`

```json
{
  "version": "1.0",
  "generated": "2026-03-28T10:00:00Z",
  "source": {
    "solution": "SOLUTION.md",
    "prds": ["tasks/prd-adv.md"],
    "progress": "progress.md"
  },
  "summary": {
    "total_criteria": 42,
    "by_type": { "CLI": 15, "API": 10, "UI": 8, "Data": 4, "Manual": 2 },
    "unverifiable": 3,
    "features_covered": 4,
    "stories_covered": 11
  },
  "features": [
    {
      "id": "F-001",
      "name": "NOMARK CODE v2 Framework",
      "status": "DONE",
      "criteria": [
        {
          "id": "F-001-AC-01",
          "text": "CHARTER.md with 8 principles + Governance Board (6 members including Suri)",
          "type": "CLI",
          "checked": true,
          "source": "SOLUTION.md",
          "featureId": "F-001",
          "storyId": null,
          "verificationHint": "Check file exists, count principles, count board members"
        }
      ]
    }
  ],
  "stories": [
    {
      "id": "US-001",
      "title": "Extract — Spec chain parser",
      "featureId": "F-005",
      "prdSource": "tasks/prd-adv.md",
      "progressStatus": "TODO",
      "criteria": [
        {
          "id": "US-001-AC-01",
          "text": "Reads SOLUTION.md Feature Registry, extracts Features with acceptance criteria",
          "type": "CLI",
          "checked": false,
          "source": "tasks/prd-adv.md",
          "featureId": "F-005",
          "storyId": "US-001",
          "verificationHint": "Run extract, check test-plan.json contains Features from SOLUTION.md"
        }
      ]
    }
  ],
  "unverifiable": [
    {
      "id": "F-003-AC-08",
      "text": "Zero runtime dependencies",
      "reason": "Ambiguous — what constitutes a 'runtime dependency' for markdown files?",
      "suggestion": "Rewrite as: 'No package.json, no npm install required, all files are plain markdown'"
    }
  ]
}
```

---

Reference for the `adv` skill.
