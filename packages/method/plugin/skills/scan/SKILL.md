---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: scan
description: "Scan — Security Scan"
user-invocable: true
disable-model-invocation: true
---

# Scan — Security Scan

Run SIGIL + Claude security review.

## Process

1. **SIGIL scan** (if available) — supply chain + code injection analysis via MCP
2. **Claude OWASP review** — manually review for:
   - Hardcoded secrets, API keys, credentials
   - SQL injection, XSS, CSRF vectors
   - Insecure defaults (fail-open, debug mode in prod)
   - Unsafe deserialization
   - Missing input validation at system boundaries
3. **Report findings** with severity (Critical / High / Medium / Low)
4. **For Critical/High:** flag for immediate fix
5. **For Medium/Low:** document for future consideration

## Scope

If ARGUMENTS provided, scan only that path. Otherwise scan all recently changed files.

ARGUMENTS: $ARGUMENTS
