---
name: mee-migrate
description: "MEE Memory Migration — Audit and compress legacy memory into MEE signal ledger format"
user-invocable: true
disable-model-invocation: true
aliases:
  - migrate
  - memory-cleanup
  - ledger-migrate
---

# MEE Memory Migration

**Purpose:** Take any user's accumulated memory — months or years of unstructured
entries, stale project notes, duplicate preferences, contradictory instructions —
and compress it into a clean MEE signal ledger. Zero meaning lost. Maximum bloat removed.

**Invocation:** `/mee:migrate` or `/migrate`

ARGUMENTS: $ARGUMENTS

## 1. Interface

```
mee:migrate
  --dry-run          # audit only, no changes (default on first run)
  --execute          # apply approved changes
  --scope {all|stale|signals|duplicates}  # limit migration scope
  --preserve {ids}   # comma-separated entry IDs to never touch
```

**Inputs:**

- User memory (all entries)
- userMemories context block (system-provided, read-only reference)
- Session history (optional, for signal mining)

**Outputs:**

- Migration report (audit classification of every entry)
- Extracted signal entries (new [sig:*] entries)
- Removal list (entries to drop, with justification per item)
- Final ledger state (projected post-migration memory)

## 2. Pipeline

```
READ all memory entries
        |
        v
CLASSIFY each entry/line item
        |
        +-- SIGNAL -- extractable preference, pattern, or correction
        +-- CONTEXT -- active project/identity info worth keeping
        +-- DEAD ---- stale, completed, duplicated, or superseded
        +-- GUARD ---- hard factual override (never remove)
        |
        v
DEDUPLICATE against userMemories
        |  (anything already in system-provided context = DEAD)
        |
        v
DEDUPLICATE against existing [sig:*] entries
        |  (anything already captured as a signal = DEAD)
        |
        v
EXTRACT signals from SIGNAL items
        |  (write as [sig:pref], [sig:map], [sig:asn], [sig:rub])
        |
        v
COMPRESS CONTEXT items
        |  (merge related items, remove prose, keep only decision-relevant facts)
        |
        v
PRESENT migration report
        |  (full audit, entry by entry, with classification and reasoning)
        |
        v
AWAIT approval
        |  (owner approves, modifies, or rejects -- never auto-execute)
        |
        v
EXECUTE approved changes
        |  (extract signals, remove dead entries, compress context)
        |
        v
VERIFY final state
        |  (confirm no meaning lost, token count reduced, signals parseable)
```

## 3. Classification Rules

### 3.1 Entry-Level Classification

Each memory entry is first classified at the entry level:

| Type | Description | Action |
|------|-------------|--------|
| **Compound** | Multi-section entry with ## headers, multiple items | Decompose into line items, classify each |
| **Atomic** | Single-purpose entry | Classify directly |
| **Signal** | Already a [sig:*] entry | Skip (already migrated) |
| **Behavioral** | [mee:*] entry | Skip (system entry) |

### 3.2 Line-Item Classification

Each line item within an entry gets one of four classifications:

**SIGNAL -- extractable to MEE format**

Criteria (any one true):

- States a preference about output style, format, tone, or structure
- States a correction pattern ("when I say X, I mean Y")
- States a scoped preference ("for CVs, use Larry Fink tone")
- States a default assumption ("audience is usually investors")
- Contains a quality standard ("PhD-level rigour", "exhaustive")

Action: Extract as the appropriate [sig:*] entry type. Apply the value test --
only promote if it has evidence of repetition, high impact, or cross-context use.
Single-occurrence preferences get noted in the profile summary, not standalone entries.

**CONTEXT -- active information worth keeping**

Criteria (all must be true):

- Not already in userMemories
- Not already captured as a [sig:*] entry
- Currently active (not completed or abandoned)
- Would change the agent's response if removed

Action: Keep, but compress. Remove prose. Keep only decision-relevant facts.
Merge related items into one compact entry.

**DEAD -- safe to remove**

Criteria (any one true):

- Already in userMemories (duplicate)
- Already captured as [sig:*] entry (duplicate)
- Project completed or abandoned (stale)
- Event in the past with no ongoing relevance (stale)
- Superseded by a newer preference or correction (outdated)
- One-off task context with no reuse value (ephemeral)

Action: Remove. No extraction needed.

**GUARD -- hard factual override**

Criteria:

- Explicitly corrects a factual error about the user
- Contradicts information that might exist in training data
- Would cause real-world harm if lost (wrong identity, wrong history)

Action: Never remove. Never compress. Keep exactly as-is.
Guards override everything, including userMemories if they conflict.

### 3.3 Deduplication Against userMemories

The system-provided userMemories block contains a dense summary maintained by the
platform. It covers: identity, career, active projects, recent context, preferences.

**Deduplication rule:** If a memory entry's information content is fully represented
in userMemories, classify it as DEAD. The information persists -- it just doesn't
need to be stored twice.

**Partial overlap:** If an entry contains information partially in userMemories,
extract only the non-overlapping portion. If the remainder passes the SIGNAL or
CONTEXT test, keep it. If not, classify as DEAD.

**Conflict:** If a memory entry contradicts userMemories, flag for manual review.
Do not auto-resolve conflicts between user-editable memory and system-managed context.

### 3.4 Deduplication Against Existing Signals

If a [sig:*] entry already captures the same preference, pattern, or assumption,
the legacy entry is DEAD. The signal is the compressed form. Keeping both wastes tokens.

## 4. Signal Extraction Rules

### 4.1 Preference Extraction

Legacy format:

```
"Reece prefers factual, short, concise responses. No cliches. Direct tone."
```

Extracted signals:

```
[sig:pref] {"dim":"tone","target":"direct","w":0.85,"n":1,...}
[sig:pref] {"dim":"verbosity","target":"short_concise","w":0.85,"n":1,...}
[sig:pref] {"dim":"marketing_language","target":"never_use","w":0.85,"n":1,...}
```

Rules:

- One [sig:pref] per dimension. Don't bundle multiple preferences into one entry.
- Set initial weight at 0.85 for explicit stated preferences (stated = strong signal).
- Set n=1 initially. Real interaction signals will accumulate and adjust.
- Set scope="*" unless the preference clearly applies only to a specific context.
- If the preference references a specific format ("for CVs, use..."), set appropriate scope.

### 4.2 Pattern Extraction

Legacy format:

```
"Reece wants leadership updates to lead with outcome, three sentences, explicit ask."
```

Extracted signal:

```
[sig:map] {"trigger":"leadership update|status update|write the update",
"pattern_type":"format_request",
"intent":["outcome_first","three_sentences","explicit_ask","blockers_with_options"],
"conf":0.90,"n":1,...}
```

Rules:

- Infer plausible trigger phrases from the described pattern.
- Use pipe-delimited triggers for phrase variants.
- Set pattern_type from the taxonomy: rewrite_request, format_request,
  scope_change, quality_complaint, style_override, exploration_request.
- Set confidence at 0.85-0.90 for explicitly stated patterns.

### 4.3 Assumption Extraction

Legacy format:

```
"Reece is a product manager for an investment manager."
```

This implies a default assumption about domain. If the agent has been defaulting
to investment operations context and it's been correct most of the time:

```
[sig:asn] {"field":"domain","default":"investment_operations","accuracy":0.85,
"total":10,"correct":8,...}
```

Rules:

- Only extract assumptions with supporting evidence from session history.
- Don't fabricate accuracy numbers. If no history is available, set accuracy=0.5
  and total=0 (cold start).
- Assumptions below 0.7 accuracy should not be extracted -- they're unreliable.

### 4.4 Profile Summary Update

After signal extraction, update [sig:meta] profile to reflect any new dimensions
that were extracted but don't warrant standalone entries (below value test threshold).

One-off preferences like "chatprd.ai style for landing pages" that have been
corrected or used only once go into the profile as a note, not a standalone signal.

## 5. Compression Rules for CONTEXT Items

Items classified as CONTEXT survive but get compressed.

### 5.1 Compression Techniques

| Technique | Before | After |
|-----------|--------|-------|
| Remove prose | "Reece is building an AI-powered, commission-free Australian Health Insurance Concierge App that uses government data to help consumers navigate private health insurance" | "PolicyPA: free AI health insurance concierge, AU gov data" |
| Merge related | 3 entries about ExtrasJar (Smart Settle, pivot, messaging update) | 1 entry: "ExtrasJar: wind-down. Smart Settle pivoted to B2B insurer infrastructure." |
| Drop completed | "Workshop planned for August 2024" | Remove (completed) |
| Strip dates | "[2024-09-12] - Reece wants collateral tracking" | "Collateral tracking for loans" (if still active) |

### 5.2 Compression Target

Each surviving CONTEXT item should be under 100 characters.
Total CONTEXT entries should not exceed 5.
If more than 5 CONTEXT items survive, rank by relevance to current active work
and drop the least relevant.

## 6. Migration Report Format

Presented to owner before execution. Full transparency.

```markdown
# MEE Memory Migration Report

## Summary
| Classification | Count | Token Impact |
|---|---|---|
| SIGNAL (extract) | {n} | +{tokens} (new entries) |
| CONTEXT (compress) | {n} | ~{tokens} (reduced) |
| DEAD (remove) | {n} | -{tokens} (freed) |
| GUARD (keep) | {n} | 0 (unchanged) |
| **Net change** | | **-{tokens} freed** |

## Signals Extracted
| Source | New Entry | Type |
|---|---|---|
| "prefers direct tone" | [sig:pref] dim=tone target=direct | pref |
| "CV should be succinct, Larry Fink" | [sig:pref] dim=structure scope=format:cv | pref |
| ... | ... | ... |

## Removals (DEAD)
| Entry/Item | Reason |
|---|---|
| "Managed Investment Product doc" | Stale (May 2024, completed) |
| "Photo-realistic images" | Duplicate (in userMemories + sig:meta) |
| ... | ... |

## Guards (untouched)
| Entry | Reason |
|---|---|
| "Not a medic, never deployed to Afghanistan" | Hard factual correction |

## Context (compressed)
| Before | After |
|---|---|
| {full text} | {compressed text} |

## Projected Final State
{numbered list of all entries post-migration}
Token count: {n} (down from {n})
```

## 7. Safety Rules

1. **Never auto-execute.** First run is always --dry-run. Owner must approve.
2. **Never remove GUARDs.** Factual corrections are permanent.
3. **Never fabricate signal data.** If no evidence exists for a weight or accuracy,
   use cold-start defaults (w=0.5, accuracy=0.5, n=0).
4. **Never resolve conflicts silently.** If memory contradicts userMemories, flag it.
5. **Always show the full removal list** before executing. Every item, every reason.
6. **Preserve entry order stability.** Add new entries at the end. Remove entries
   from highest line number to lowest to avoid index shifting.
7. **One migration per session.** Don't run migrate twice in the same conversation.
   Changes need to settle before re-auditing.

## 8. Ongoing Maintenance

After initial migration, the ledger stays clean through MEE's built-in mechanisms:

- **Value test** prevents low-quality signals from entering.
- **Compression protocol** merges and prunes at capacity.
- **Decay** fades stale preferences without hard deletion.
- **Utility ranking** keeps the highest-value entries under cap pressure.

The migration function can be re-run periodically (monthly, quarterly) as a hygiene
check. Each subsequent run will find less to do -- the system self-maintains once
the initial bloat is cleared.

Re-run triggers:

- Memory entry count exceeds 30 (approaching cap)
- New [sig:*] entries duplicate legacy entries (signal captured what prose said)
- User requests cleanup
- Agent detects high token overhead from memory (> 5,000 tokens)

## 9. Execution

### Parse Arguments

```
args = ARGUMENTS
mode = "dry-run"  # default
scope = "all"
preserve = []

if args contains "--execute": mode = "execute"
if args contains "--scope": scope = next token after --scope
if args contains "--preserve": preserve = next token split by comma
```

### Step 1: Read All Memory

Read every file in the user's memory directory. For NOMARK Code context, this is
`.nomark/memory/*.md`. For chat/cowork context, read from the platform memory system.

Also read the existing ledger (`.nomark/metrics/trust/ledger.jsonl`) for dedup.

### Step 2: Classify

For each memory entry, apply Section 3 classification rules. Decompose compound
entries into line items. Classify each line item independently.

### Step 3: Deduplicate

Check each item against:
1. userMemories context block (if available)
2. Existing [sig:*] ledger entries

Items fully represented elsewhere = DEAD.

### Step 4: Extract Signals

For SIGNAL items, apply Section 4 extraction rules. Generate [sig:*] entries.
Validate each against `.nomark/schemas/mee-event.schema.json`.

### Step 5: Compress Context

For CONTEXT items, apply Section 5 compression rules. Target < 100 chars each,
max 5 entries total.

### Step 6: Present Report

Generate the migration report per Section 6 format. Show to owner.

### Step 7: Await Approval (if --execute)

If mode is "execute", wait for owner confirmation before proceeding.
If mode is "dry-run", stop here and present the report.

### Step 8: Execute (if approved)

1. Write extracted [sig:*] entries to ledger via `node scripts/mee-event.cjs write`
2. Remove DEAD entries from memory
3. Replace CONTEXT entries with compressed versions
4. Update [sig:meta] profile summary
5. Run `node scripts/mee-event.cjs project` to reproject ledger

### Step 9: Verify

1. Confirm all [sig:*] entries parse correctly
2. Confirm token count reduced
3. Confirm no GUARD entries were touched
4. Report final state
