# CI Attestation

### Output: `.adv/attestation.json`

SLSA-inspired format for deployment gate consumption:

```json
{
  "_type": "https://nomark.dev/adv/attestation/v1",
  "subject": {
    "name": "NOMARK",
    "digest": { "gitSha": "abc123..." }
  },
  "predicateType": "https://nomark.dev/adv/verification/v1",
  "predicate": {
    "timestamp": "2026-03-28T10:15:00Z",
    "advVersion": "1.0",
    "runner": "claude-code",
    "result": {
      "total": 42,
      "PASS": 30,
      "FAIL": 5,
      "DEGRADED": 2,
      "UNVERIFIABLE": 3,
      "SKIPPED": 2,
      "score": 81
    },
    "criteria": [
      {
        "id": "F-001-AC-01",
        "verdict": "PASS",
        "evidenceHash": "sha256:abcdef..."
      }
    ],
    "gate": {
      "passed": false,
      "reason": "5 FAIL verdicts"
    }
  }
}
```

**Gate logic:**
- `passed: true` only when FAIL count is 0
- DEGRADED, UNVERIFIABLE, SKIPPED do NOT block the gate (but are reported)
- CI tools consume `predicate.gate.passed` as the go/no-go signal

### Evidence Hashes

Each evidence file gets a SHA-256 hash in the attestation. This allows:
- Integrity verification: evidence wasn't tampered with after the run
- Deterministic attestation: same evidence → same hash
- Audit trail: hash links attestation to specific evidence

---

---

Reference for the `adv` skill.
