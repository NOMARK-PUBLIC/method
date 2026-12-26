# Output: `.adv/report.json`

```json
{
  "version": "1.0",
  "generated": "2026-03-28T10:15:00Z",
  "metadata": {
    "project": "NOMARK",
    "gitSha": "abc123...",
    "branch": "main",
    "stack": "nodejs",
    "advVersion": "1.0"
  },
  "summary": {
    "total": 42,
    "PASS": 30,
    "FAIL": 5,
    "DEGRADED": 2,
    "UNVERIFIABLE": 3,
    "SKIPPED": 2,
    "score": "30/37",
    "scorePercent": 81
  },
  "features": [
    {
      "id": "F-001",
      "name": "NOMARK CODE v2 Framework",
      "results": [
        {
          "criterionId": "F-001-AC-01",
          "text": "CHARTER.md with 8 principles...",
          "type": "CLI",
          "verdict": "PASS",
          "evidence": ".adv/evidence/F-001-AC-01.txt",
          "timestamp": "2026-03-28T10:05:00Z",
          "details": "File exists, 8 principles found, 6 board members confirmed"
        }
      ]
    }
  ],
  "delta": {
    "hasPrevious": true,
    "previousDate": "2026-03-27",
    "regressions": [],
    "improvements": [{ "criterionId": "F-005-AC-01", "from": "FAIL", "to": "PASS" }],
    "newCriteria": ["F-005-AC-07", "F-005-AC-08"]
  }
}
```

---

Reference for the `adv` skill.
