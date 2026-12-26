/**
 * Brief assertion checks (LES-002 enforcement core).
 *
 * A brief that asserts a repo fact it never resolved by command is the measured
 * origin of 12 of 13 recorded cross-session course corrections; in 5 of 50
 * briefs the orchestrator conceded the premise error in writing. LES-002
 * (tasks/lessons.md, 2026-07-14, commit 1b910e2ec) prescribed the fix and stayed
 * prose, after which the same class recurred at least four more times.
 *
 * This module is the code half — the same relationship analyze-consistency.cjs
 * has to /derisk. It is shared by two enforcement points:
 *   1. allocation-guard.cjs  — PreToolUse on Agent/Workflow (spawn-time briefs)
 *   2. scripts/verify-brief.cjs — CLI for file-borne briefs (/intake, relay,
 *      portfolio work-queue) which never touch the Agent tool path.
 *
 * Discipline (LES-003): every check starts as the narrowest matcher that catches
 * a KNOWN-GENUINE fixture from the measured corpus, and widens only from
 * adjudicated evidence. Checks with no real fixture are NOT implemented.
 */
"use strict";

const fs = require("fs");
const path = require("path");

// Same marker convention analyze-consistency.cjs:29 enforces.
const CLARIFICATION_RE = /\[NEEDS CLARIFICATION\b[^\]]*\]/gi;

// Widened 2026-08-08 from adjudicated FALSE NEGATIVES: an isolated adversary
// constructed four briefs naming a real, existing file and asserting it was gone
// — "was deleted", "there is no X anywhere", "we cannot find X", "no longer
// exists after the cleanup" — and all four passed the gate clean. A fixed
// lexicon is bypassable by synonym; these are the synonyms that were proven to
// bypass, added per LES-003 (widen only from genuine fixtures).
const ABSENCE_RE =
  /\bthe missing\b|\b(?:is|are|was|were)\s+missing\b|\bdoes\s*n[o']?t\s+exist\b|\bdo\s*n[o']?t\s+exist\b|\b(?:is|are)\s+absent\b|\bnot\s+present\b|\bno\s+such\s+file\b|\bnever\s+created\b|\b(?:was|were|has\s+been|have\s+been)\s+(?:deleted|removed)\b|\bno\s+longer\s+exists?\b|\b(?:can\s*n[o']?t|could\s*n[o']?t|unable\s+to)\s+find\b|\bthere\s+(?:is|are)\s+no\b/i;

// Adjudicated FALSE POSITIVE, same adversary run: "X was missing, so I wrote it
// and committed it. It is now present." blocked, because the past-tense absence
// clause fired regardless of the resolution narrated in the same breath. Only
// PAST-TENSE completed resolutions exempt — the imperative forms ("write it",
// "create it") are exactly the US-004 archetype and must still block.
const RESOLVED_RE =
  /\b(?:wrote|created|added|committed|fixed|restored|generated|regenerated|landed|now\s+(?:exists|present))\b/i;

const PATH_RE =
  /[A-Za-z0-9_@.-]+(?:\/[A-Za-z0-9_@.-]+)*\.(?:md|json|jsonl|cjs|mjs|js|ts|tsx|jsx|yaml|yml|py|go|rs|sql|sh|toml)\b/g;

// Only unambiguous conditional subordinators. An earlier draft included
// check/verify/confirm/when and produced a FALSE NEGATIVE on the real AR-039
// brief, where the noun "VERIFY" in "FAIL the VERIFY gate you specified"
// swallowed a genuine false-absence assertion. Verbs and nouns are not operators.
const CONDITIONAL_RE = /\b(?:if|whether|unless|in case)\b/i;

// Branch names a brief may legitimately reference without pinning a worktree.
const BRANCH_EXEMPT = /^(?:main|master|HEAD|origin\/[\w./-]+|upstream\/[\w./-]+)$/i;

// Explicit branch pinning only. Two forms, deliberately separated because they
// warrant different strictness (both narrowed from adjudicated false positives):
//
//  PROSE form — "branch X", "branch: X", "on branch X". The (?<![\w-]) guard is
//  required: a bare \b matched inside the compound word "main-branch" in
//  progress.md and captured the prose token "seed-314159" as a branch name.
//  Prose matches must ALSO contain "/" to count, since every real worktree
//  branch here is path-shaped and a bare hyphenated word is almost always prose.
//
//  GIT form — "-b X", "git branch -m old X". Unambiguous, so no "/" requirement.
//  "-b" must anchor on whitespace/start, not \b: a word boundary cannot match
//  between a space and a hyphen, so /\b-b\s+/ never fires at all.
const BRANCH_PROSE_RE =
  /(?<![\w-])branch(?:\s+named)?\s*[:=]?\s+[`"']?([A-Za-z0-9._][A-Za-z0-9._/-]*)[`"']?/gi;
const BRANCH_GIT_RE =
  /(?:(?:^|\s)-b\s+|\bgit\s+branch\s+-m\s+\S+\s+)[`"']?([A-Za-z0-9._][A-Za-z0-9._/-]*)[`"']?/gim;

// Inline code spans. A brief that DESCRIBES the marker convention — as
// tasks/lessons.md does — writes the marker in backticks; a real marker is
// inserted as prose. Stripping code spans keeps documentation about the gate
// from tripping the gate.
const INLINE_CODE_RE = /`[^`\n]*`/g;

function isConditional(chunk, absenceIndex) {
  return CONDITIONAL_RE.exec(chunk.slice(0, absenceIndex)) !== null;
}

// An absence claim binds only to a path NEAR it. Adjudicated from a false
// positive on progress.md:80: "…`knight.lock.json` is the spec parsed by
// js-yaml … so the fallback is JSON.parse; there is no second parser…" — the
// phrase "there is no" refers to a parser, not to the path ~90 chars earlier.
// A real assertion names the file adjacent to the claim; scanning the whole
// chunk lets any unrelated negation capture any unrelated path.
const PROXIMITY = 60;

function pathsNear(chunk, absenceIndex) {
  const found = [];
  PATH_RE.lastIndex = 0;
  let m;
  while ((m = PATH_RE.exec(chunk)) !== null) {
    const distance = m.index >= absenceIndex ? m.index - absenceIndex : absenceIndex - (m.index + m[0].length);
    if (distance <= PROXIMITY) found.push(m[0]);
  }
  return found;
}

/**
 * The worktree branch-prefix allowlist, read from its owning checker so there is
 * exactly one source of truth. If that module cannot be resolved (e.g. a plugin
 * install that ships hooks without scripts/), the branch check is SKIPPED rather
 * than run against a stale duplicate constant — enforcing an unverifiable
 * contract is worse than not enforcing it.
 */
function loadBranchPrefixes() {
  const candidates = [
    path.resolve(__dirname, "..", "..", "scripts", "verify-worktree-isolation.cjs"),
    path.resolve(__dirname, "..", "..", "..", "..", "..", "scripts", "verify-worktree-isolation.cjs"),
  ];
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const { DEFAULTS } = require(candidate);
      if (Array.isArray(DEFAULTS?.branchPrefixes) && DEFAULTS.branchPrefixes.length) {
        return DEFAULTS.branchPrefixes;
      }
    } catch {
      // fall through — skip the check rather than guess the contract
    }
  }
  return null;
}

function checkMarkers(text) {
  const markers = text.replace(INLINE_CODE_RE, " ").match(CLARIFICATION_RE);
  if (!markers) return [];
  return [
    {
      rule: "UNRESOLVED_MARKER",
      message: `brief carries ${markers.length} unresolved ${markers[0]} marker(s) — resolve before handing off`,
    },
  ];
}

function checkFalseAbsence(text, root) {
  const out = [];
  for (const chunk of text.split(/\n|(?<=[.!?])\s+/)) {
    const absence = ABSENCE_RE.exec(chunk);
    if (!absence) continue;
    if (isConditional(chunk, absence.index)) continue;
    // A completed resolution stated AFTER the absence clause makes it narration,
    // not an assertion about current state.
    if (RESOLVED_RE.test(chunk.slice(absence.index))) continue;
    for (const token of pathsNear(chunk, absence.index)) {
      let resolved = false;
      try {
        resolved = fs.existsSync(path.resolve(root, token));
      } catch {
        continue;
      }
      if (!resolved) continue;
      out.push({
        rule: "FALSE_ABSENCE",
        message:
          `brief asserts "${token}" is missing/absent, but it EXISTS at ${token} ` +
          "— LES-002: truncated output proves presence, never absence",
      });
    }
  }
  return out;
}

/**
 * Known-genuine fixture: the AR-004/AR-001 briefs pinned `kitt/story/ar-004`,
 * which fails verify-worktree-isolation's allowlist. Both workers correctly
 * refused to build; the orchestrator conceded "my kitt/story/* convention was
 * the error, not the check" (msg-1785661392389-e5gj).
 *
 * Narrow by construction: fires only when the brief is actually about a worktree
 * AND pins a branch that fails the allowlist. Main/origin refs are exempt.
 */
function checkBranchPrefix(text) {
  const prefixes = loadBranchPrefixes();
  if (!prefixes) return [];
  if (!/\bworktree\b/i.test(text)) return [];

  const out = [];
  const seen = new Set();

  // requireSlash applies to the prose form only — see the regex comments above.
  const collect = (re, requireSlash) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const branch = m[1];
      if (!branch || seen.has(branch)) continue;
      seen.add(branch);
      if (BRANCH_EXEMPT.test(branch)) continue;
      if (requireSlash && !branch.includes("/")) continue;
      if (prefixes.some((p) => branch.startsWith(p))) continue;
      out.push({
        rule: "BRANCH_PREFIX",
        message:
          `brief pins worktree branch "${branch}", which fails verify-worktree-isolation's ` +
          `allowlist [${prefixes.join(", ")}] — the worker will BLOCK at setup`,
      });
    }
  };

  collect(BRANCH_PROSE_RE, true);
  collect(BRANCH_GIT_RE, false);
  return out;
}

function scanBriefAssertions(text, root) {
  if (!text || typeof text !== "string") return [];
  const base = root || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  return [...checkMarkers(text), ...checkFalseAbsence(text, base), ...checkBranchPrefix(text)];
}

module.exports = {
  scanBriefAssertions,
  checkMarkers,
  checkFalseAbsence,
  checkBranchPrefix,
  loadBranchPrefixes,
};
