---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: audit
description: "Audit — Full Repository Trust Verification"
user-invocable: true
disable-model-invocation: true
---

# Audit — Full Repository Trust Verification

Atomic, three-pass audit of any repository. Produces an actionable remediation PRD that feeds directly into `/build`. Replaces guesswork with verified inventory, assessment, and prioritized fix plan.

**Use when:** Inheriting repos, restarting archived projects, onboarding unfamiliar codebases, periodic trust verification.

**Runtime:** 10-20 minutes for typical repos. Large monorepos chunk automatically.

ARGUMENTS: $ARGUMENTS

---

## Command Interface

```
/audit                    # Full three-pass audit (recommended)
/audit inventory          # Pass 1 only
/audit assess             # Pass 2 only (requires inventory)
/audit remediate          # Pass 3 only (requires assessment)
/audit permissions        # Interactive gitignored file approval
/audit status             # Show current audit state
/audit diff               # Compare against previous audit
```

If ARGUMENTS matches a subcommand above, run only that subcommand. Otherwise, run the full three-pass audit.

---

## Pre-Flight

Before any pass:

1. **Create `.audit/` directory** if it doesn't exist
2. **Check for prior audit:** read `.audit/state.json` if it exists — resume from last completed pass
3. **Determine repo size:** count files on disk (tracked + untracked + gitignored)
   - If > 500 files: activate chunking mode — present directory tree and ask user to approve chunk boundaries (top-level directories as default chunks)
   - If ≤ 500 files: single-pass mode

### State Tracking

Maintain `.audit/state.json` throughout the audit:

```json
{
  "started": "2026-03-28T10:00:00Z",
  "repo_root": "/path/to/repo",
  "passes": {
    "inventory": { "status": "done", "completed": "2026-03-28T10:02:00Z", "chunks_completed": ["src/", "lib/", "tests/"] },
    "assessment": { "status": "in_progress", "completed_chunks": ["src/"], "remaining_chunks": ["lib/", "tests/"] },
    "remediation": { "status": "pending" }
  },
  "solution_inferred": false,
  "solution_approved": true,
  "total_files": 342,
  "chunking": false
}
```

---

## Pass 0: SOLUTION.md Gate

**This runs before Pass 1. It is mandatory.**

### Check SOLUTION.md

Read `SOLUTION.md` in the repo root.

**If it exists and is populated** (Part I — Product Vision has content beyond template placeholders like `{{PROJECT_NAME}}`):
- Use it as the audit baseline
- Announce: "SOLUTION.md found. Using as audit baseline."
- Proceed to Pass 1

**If it doesn't exist OR is the blank template:**

1. **Infer repo intent** by reading (in order):
   - `README.md` or `README` — project description, purpose
   - `package.json` / `Cargo.toml` / `pyproject.toml` / `go.mod` — name, description, dependencies
   - Directory structure — `ls -la` + tree of top-level dirs
   - `git log --oneline -20` — recent commit messages for context
   - Any existing docs (`docs/`, `CONTRIBUTING.md`, `ARCHITECTURE.md`)
   - CI config (`.github/workflows/`, `Jenkinsfile`, `.gitlab-ci.yml`) — what gets built/tested

2. **Draft a SOLUTION.md** using the template from the repo (or NOMARK's template if none exists). Fill in:
   - Part I: Product Vision (What This Is, Who It Serves, What It Is Not)
   - Part II: Fixed Specifications (inferred tech stack, architecture patterns observed)
   - Feature Registry: list observed features/modules as Feature entries

3. **Present the draft to the user for approval:**
   - Show the full draft
   - Ask: "This is my inference of what this repo is trying to be. Approve, edit, or reject?"
   - **GATE: Do not proceed to Pass 1 until user approves.** If rejected, ask what to change.

4. **On approval:** Write SOLUTION.md to repo root. Update `.audit/state.json`.

---

## Pass 1: Inventory

**Goal:** Catalog every file on disk with classification and metadata. No judgment — pure discovery.

### Process

1. **Walk every file on disk** in the repo root (recursively):
   - Use `find . -not -path './.git/*'` to get all files (including gitignored)
   - Use `git ls-files` to get tracked files
   - Use `git ls-files --others --ignored --exclude-standard` to get gitignored files
   - Use `git ls-files --others --exclude-standard` to get untracked (not ignored) files

2. **Classify each file:**

   | Classification | Definition |
   |---|---|
   | `tracked` | In git index, part of the project |
   | `gitignored` | On disk but excluded by `.gitignore` |
   | `untracked` | On disk, not in git, not ignored — potentially forgotten |
   | `generated` | Build output, compiled, auto-generated (detected by path patterns: `dist/`, `build/`, `node_modules/`, `__pycache__/`, `*.pyc`, `target/`, `.next/`) |

3. **For each file, record:**
   - Path (relative to repo root)
   - Classification
   - Size (bytes)
   - Last modified date
   - File type/extension
   - For gitignored files: SHA-256 hash (for change detection, NOT contents)

4. **For monorepo chunking:** if chunking is active, process one chunk at a time. After each chunk, update `.audit/state.json` and report progress.

### Output: `audit/inventory.md`

```markdown
# Repository Inventory — [YYYY-MM-DD]

## Summary
- **Total files on disk:** [count]
- **Tracked:** [count] ([percentage])
- **Gitignored:** [count] ([percentage])
- **Untracked:** [count] ([percentage])
- **Generated/build:** [count] ([percentage])
- **Total size:** [human-readable]

## Directory Structure
[Tree view of top-level directories with file counts per classification]

## Tracked Files
| Path | Size | Modified | Type |
|------|------|----------|------|
| ... | ... | ... | ... |

## Gitignored Files
| Path | Size | Modified | Type | SHA-256 |
|------|------|----------|------|---------|
| ... | ... | ... | ... | ... |

## Untracked Files
| Path | Size | Modified | Type | Notes |
|------|------|----------|------|-------|
| ... | ... | ... | ... | [why is this not tracked?] |

## Generated/Build Files
| Path | Size | Source Pattern |
|------|------|---------------|
| ... | ... | [e.g., "dist/ — build output"] |
```

### Gate

Present inventory summary to user. Ask: "Inventory complete. [X] files cataloged. Proceed to assessment?"

**Do not proceed to Pass 2 without user approval.**

---

## Pass 2: Assessment

**Goal:** Judge every file against SOLUTION.md + CHARTER. Identify what belongs, what's broken, what's missing.

### Prerequisites
- Pass 1 inventory completed and approved
- SOLUTION.md exists and is approved (from Pass 0)

### Assessment Dimensions

For each tracked file, evaluate on these dimensions:

| Dimension | Question | Scoring |
|---|---|---|
| **Belongs** | Does this file serve the SOLUTION.md purpose? | YES / MAYBE / NO |
| **Security** | Any secrets, vulnerabilities, unsafe patterns? | CLEAN / WARNING / CRITICAL |
| **Health** | Is this maintained, or stale/dead? | ACTIVE / STALE / DEAD |
| **Tested** | Does this file have test coverage? | COVERED / PARTIAL / NONE |
| **Documented** | Is the purpose/usage clear? | CLEAR / MINIMAL / NONE |
| **Architecture** | Does it follow the patterns in SOLUTION.md? | ALIGNED / DRIFTED / VIOLATED |

### Process

1. **Security scan** — Run `/scan` on the full repo (or per-chunk). Integrate findings.

2. **Dependency audit:**
   - Read lockfiles (`package-lock.json`, `Cargo.lock`, `poetry.lock`, `go.sum`, etc.)
   - Check for known CVEs (via `npm audit`, `cargo audit`, `pip-audit`, or manual review)
   - Flag abandoned packages (no updates in 2+ years)
   - Flag version conflicts or drift

3. **Dead code detection:**
   - Find files not imported/referenced by any other file
   - Find exported functions/classes not used elsewhere
   - Check for TODO/FIXME/HACK comments older than 6 months (via git blame)

4. **Architecture alignment:**
   - Compare directory structure against SOLUTION.md architecture section
   - Flag files in unexpected locations
   - Identify missing files that SOLUTION.md implies should exist

5. **Gitignored file assessment** (integrates with AUDIT-004):
   - Read `.audit/permissions.json` if it exists
   - For each gitignored file:
     - If already approved in permissions: note as "approved"
     - If not in permissions: scan for secrets patterns (API keys, tokens, passwords, connection strings)
     - Classify as: `approved` / `needs-approval` / `flagged-secrets` / `flagged-suspicious`
   - **Interactive approval flow:** present each `needs-approval` and `flagged-*` file to user
   - Update `.audit/permissions.json` with decisions (see Permissions System below)

6. **Test coverage analysis:**
   - Map test files to source files
   - Flag source files with no corresponding test
   - Note test files that test nothing (empty, skipped, or mock-only)

7. **Infrastructure reference verification** (resource graph integration):
   - Read `.nomark/resources.json` (create empty graph if missing)
   - Scan all config files, env files, terraform files, and source code for infrastructure references:
     - Cloud URLs (Azure, AWS, GCP, Vercel, Supabase patterns)
     - Connection strings (`Server=tcp:`, `postgresql://`)
     - Environment variable references (`process.env.*`, `os.environ[]`)
     - Terraform resource references
   - Cross-reference each finding against the resource graph:
     - In graph and verified: ✓ (no action)
     - In graph but stale: ⚠ recommend re-verification
     - NOT in graph: ✗ flag as unregistered (potential hallucination from past session)
   - Add newly discovered references as `unverified` nodes in the graph
   - Update `.nomark/resources.json` with findings
   - Include resource graph health in assessment summary

### Output: `audit/assessment.md`

```markdown
# Repository Assessment — [YYYY-MM-DD]

## Summary
- **Files assessed:** [count]
- **P0 (Critical — security/integrity):** [count]
- **P1 (High — architecture/correctness):** [count]
- **P2 (Medium — health/coverage):** [count]
- **P3 (Low — documentation/cosmetic):** [count]

## SOLUTION.md Alignment
[Overall assessment: how well does the repo match its stated purpose?]

## P0 Findings — CRITICAL (Security + Integrity)
| File | Finding | CHARTER Principle | Required Action |
|------|---------|-------------------|-----------------|
| ... | ... | ... | ... |

## P1 Findings — HIGH (Architecture + Correctness)
| File | Finding | SOLUTION.md Section | Required Action |
|------|---------|---------------------|-----------------|
| ... | ... | ... | ... |

## P2 Findings — MEDIUM (Health + Coverage)
| File | Finding | Dimension | Suggested Action |
|------|---------|-----------|-----------------|
| ... | ... | ... | ... |

## P3 Findings — LOW (Documentation + Cosmetic)
| File | Finding | Suggested Action |
|------|---------|-----------------|
| ... | ... | ... |

## Dependency Health
| Package | Version | Latest | CVEs | Status |
|---------|---------|--------|------|--------|
| ... | ... | ... | ... | ... |

## Dead Code
| File/Export | Last Referenced | Confidence | Recommendation |
|------------|----------------|------------|----------------|
| ... | ... | ... | ... |

## Gitignored Files — Permission Status
| File | Status | Reason | Action |
|------|--------|--------|--------|
| ... | ... | ... | ... |

## Infrastructure References
| Reference | Source File | Graph Status | Action |
|-----------|------------|--------------|--------|
| ... | ... | verified / stale / unregistered | ... |

## Missing (Expected but Not Found)
| Expected | Why Expected | SOLUTION.md Reference |
|----------|--------------|----------------------|
| ... | ... | ... |
```

### Gate

Present assessment summary to user. Ask: "Assessment complete. [X] findings across [Y] files. Generate remediation plan?"

**Do not proceed to Pass 3 without user approval.**

---

## Pass 3: Remediation PRD

**Goal:** Convert assessment findings into atomic stories that feed `/build`.

### Prerequisites
- Pass 2 assessment completed and approved

### Prioritization (CHARTER-ordered)

Stories are generated in strict priority order:

1. **P0 — Security/Integrity** (CHARTER II.1-II.3): secrets removal, vulnerability fixes, data integrity
2. **P1 — Architecture/Correctness** (SOLUTION.md alignment): structural fixes, misplaced code, missing components
3. **P2 — Health/Coverage** (quality): dead code removal, test additions, dependency updates
4. **P3 — Documentation/Cosmetic** (maintenance): docs, naming, style

### Story Generation Rules

Each finding becomes one atomic story:

```markdown
### REM-001: [Action verb] [specific thing] in [file/area]
- **Status:** TODO 📋
- **Priority:** P0 | P1 | P2 | P3
- **Source:** audit/assessment.md — [finding reference]
- **Goal:** [One sentence — what's true when this is done]
- **Done when:** [Specific verification command or check]
- **Files:** [Specific files to modify/create/delete]
- **Notes:** [Context from assessment, recommended approach]
```

**Grouping rules:**
- Related findings in the same file → single story (if still atomic)
- Dependency updates → batch into one story per package manager
- Dead code removal → batch by directory/module (max 10 files per story)

**Large remediation handling:**
- If > 20 stories: split into phases (Phase 1 = P0+P1, Phase 2 = P2, Phase 3 = P3)
- Present phase count to user: "Remediation requires [X] stories across [Y] phases. Generating Phase 1 first."

### Output: `audit/remediation.md`

```markdown
# Remediation Plan — [YYYY-MM-DD]

## Summary
- **Total stories:** [count]
- **P0 (must fix):** [count]
- **P1 (should fix):** [count]
- **P2 (improve):** [count]
- **P3 (polish):** [count]
- **Estimated phases:** [count]

## Phase 1 — Critical + High Priority

### REM-001: Remove hardcoded API key from config.js
- **Status:** TODO 📋
- **Priority:** P0
- **Source:** audit/assessment.md — P0-003
- **Goal:** No secrets in tracked files
- **Done when:** `grep -r "AKIA" . --include="*.js"` returns no results
- **Files:** `src/config.js`
- **Notes:** Move to environment variable. Add to .gitignore if .env file created.

### REM-002: ...
[Continue for all Phase 1 stories]

## Phase 2 — Medium Priority
[P2 stories]

## Phase 3 — Low Priority
[P3 stories]
```

### Loading into progress.md

After user approves the remediation plan:

1. Read current `progress.md`
2. Add remediation stories to the Stories section (Phase 1 first)
3. Set Current Task to: "Repo Audit Remediation — Phase 1 ([source repo name])"
4. Stories are now ready for `/build` to pick up

---

## Permissions System

### `.audit/permissions.json`

Git-tracked file that records explicit decisions about gitignored files:

```json
{
  "version": "1.0",
  "last_updated": "2026-03-28",
  "files": {
    ".env": {
      "status": "approved",
      "reason": "Local dev config, no secrets — uses .env.example as template",
      "approved_by": "owner",
      "date": "2026-03-28",
      "hash": "abc123..."
    },
    ".env.production": {
      "status": "denied",
      "reason": "Contains production API keys — must be in vault",
      "action": "REMOVE_FROM_DISK",
      "date": "2026-03-28"
    },
    "node_modules/": {
      "status": "approved",
      "reason": "Package manager managed, regenerable",
      "approved_by": "owner",
      "date": "2026-03-28",
      "hash": null
    }
  }
}
```

**Statuses:**
- `approved` — File is known and intentional. Hash recorded for change detection.
- `denied` — File should not exist. Remediation story generated to remove or relocate.
- `flagged` — Contains potential secrets. Requires immediate attention.
- `pending` — Not yet reviewed. Default for new gitignored files.

### `.audit/permissions-summary.md`

Auto-generated markdown summary of permissions.json for human readability:

```markdown
# Gitignored File Permissions — [YYYY-MM-DD]

## Approved ([count])
| File | Reason | Approved By | Date |
|------|--------|-------------|------|

## Denied ([count])
| File | Reason | Required Action | Date |
|------|--------|-----------------|------|

## Flagged ([count])
| File | Concern | Required Action |
|------|---------|-----------------|

## Pending Review ([count])
| File | Size | Type | Notes |
|------|------|------|-------|
```

### Interactive Approval Flow (`/audit permissions`)

For each gitignored file without a permission entry:

1. Show: file path, size, type, age
2. If secrets detected: show pattern matched (NOT the actual secret value)
3. Ask: "Approve / Deny / Flag for review?"
4. Record decision in `.audit/permissions.json`
5. Generate `permissions-summary.md`

---

## Subcommand: `status`

Read `.audit/state.json` and present:

```
Audit Status — [repo name]
Started: [date]
Pass 0 (SOLUTION.md): ✅ done / ⏳ pending
Pass 1 (Inventory):   ✅ done (342 files) / 🔧 in progress (2/5 chunks) / ⏳ pending
Pass 2 (Assessment):  ✅ done (12 P0, 8 P1, 15 P2, 6 P3) / 🔧 in progress / ⏳ pending
Pass 3 (Remediation): ✅ done (41 stories) / ⏳ pending
Permissions:          14 approved, 2 denied, 1 flagged, 3 pending
```

## Subcommand: `diff`

Compare current audit against the most recent previous audit:

1. Read `.audit/assessment.md` (current)
2. Read `.audit/assessment-[previous-date].md` (most recent prior)
3. If no prior audit exists: "No previous audit found. Run a full audit first."
4. Show:
   - New findings (not in previous)
   - Resolved findings (in previous, not in current)
   - Changed findings (severity or status changed)
   - New gitignored files without permissions

Previous audit files are preserved with date suffix when a new audit begins:
- `audit/inventory.md` → `audit/inventory-2026-03-28.md`
- `audit/assessment.md` → `audit/assessment-2026-03-28.md`
- `audit/remediation.md` → `audit/remediation-2026-03-28.md`

---

## Authority

Enforces CHARTER Article VIII (Audit Obligation).

Audit findings reference specific CHARTER principles and SOLUTION.md sections. Remediation stories are traceable back to findings, which are traceable back to the SOLUTION.md baseline.

**Traceability chain:**
```
SOLUTION.md → audit/assessment.md (findings) → audit/remediation.md (stories) → progress.md → /build
```

---

## Rules

- **Never skip Pass 0.** No audit without a baseline.
- **Never auto-approve gitignored files.** Every decision requires user input.
- **Never include secret values in audit output.** Report the pattern matched, not the content.
- **Never generate remediation stories for approved gitignored files.** Approved means trusted.
- **Gate between every pass.** User must approve before proceeding.
- **Chunk large repos.** Don't attempt to hold 1000+ files in context. Process in directory subtrees.
- **Preserve previous audits.** Date-suffix old files before overwriting. The diff depends on history.
- **Remediation stories must be atomic.** One verifiable outcome, <15 exchanges, clear done condition.
