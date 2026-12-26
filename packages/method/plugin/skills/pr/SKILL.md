---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: pr
description: "PR — Create Pull Request"
user-invocable: true
disable-model-invocation: true
---

# PR — Create Pull Request

## Process

1. **Run `/verify`** — full 5-layer check must pass
2. **Check git status** — ensure all changes are committed
3. **Generate PR description** from progress.md:
   - Title: short, descriptive (<70 chars)
   - Summary: what changed and why (from completed stories)
   - Test plan: how to verify (from story done conditions)
4. **Create PR** using `gh pr create`
5. **Report** the PR URL

## Format

```
gh pr create --title "title" --body "$(cat <<'EOF'
## Summary
- [bullet points from completed stories]

## Test plan
- [verification steps from story done conditions]

Generated with NOMARK v2
EOF
)"
```
