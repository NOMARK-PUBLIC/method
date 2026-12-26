---
name: think
description: "First Principles Analysis"
user-invocable: true
disable-model-invocation: true
---

# First Principles Analysis

Auto-activates when the user asks to think deeply about a problem, question assumptions, or reason from first principles. Trigger phrases: "think about", "first principles", "why are we", "what problem", "think from scratch", "question assumptions", "rethink this".

Before solving, understand the problem.

## Process

0. **Prior Decisions Check** — Before thinking from scratch, check what's already been decided:
   - Grep `SOLUTION.md` Architecture Decisions Log for keywords related to the topic
   - Search `.nomark/memory/*.md` for related decision frontmatter
   - If prior decisions exist, surface them: "We previously considered X and chose Y because Z. Has that constraint changed?"
   - This prevents re-litigating settled decisions and compounds learning across sessions
1. **Define the Problem** — What are we actually trying to solve? What would success look like?
2. **Surface Assumptions** — What do we take for granted? What would an outsider find strange?
3. **Question Each** — Is this physics/logic or just convention? Mark: Fundamental (keep) or Convention (question).
4. **Identify Fundamentals** — What constraints are actually real?
5. **Rebuild From Scratch** — Using ONLY fundamentals, what would we build starting today?
   Then **Force Alternatives** — present 2–3 rebuild candidates that differ on at least 2 axes (data model, runtime, dependency, ownership boundary, buy-vs-build). Each carries 2–4 cons that are honest and specific — "adds schema-versioning burden to every consumer", not "can be complex". Converge only after the cons are on the table; for consequential picks, route the winner through `/adversary` or `/board`.
6. **Validate** — Does this solve the original problem? What new assumptions did we introduce?

Save analysis to `docs/plans/YYYY-MM-DD-{topic}-first-principles.md`

## 7. Feature Proposal (if applicable)

If the analysis surfaces a new feature, capability, or initiative:

1. **Check SOLUTION.md** — Does an Epic or Feature already cover this?
2. **If no:** Propose an Epic and/or Feature entry to the owner:
   ```
   This analysis suggests a new feature:

   Epic: EP-XXX — {name} ({HYPOTHESIS | evidence ref})
   Feature: F-XXX — {name}
   What it delivers: {one paragraph}

   Add to SOLUTION.md? (y/n)
   ```
3. **If owner approves:** Add the Epic/Feature to SOLUTION.md Feature Registry
4. **Offer next step:** "Run `/prd F-XXX` to generate the PRD?"

Do NOT add to SOLUTION.md without owner approval. Do NOT skip this step if the analysis implies new work.
