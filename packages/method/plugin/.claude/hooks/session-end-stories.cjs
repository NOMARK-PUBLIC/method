#!/usr/bin/env node
/**
 * Session-end auditor: story evidence classification.
 *
 * Intent: the progress.md side of the sealed audit — which story blocks are
 *   THIS session's, and whether each DONE claim is verified, a false
 *   completion, or unverifiable, derived from state the agent cannot fake
 *   (session-window commits, named artifacts on disk). Split out of
 *   session-end-auditor.cjs so the hook stays under the file-size ceiling;
 *   the hook re-exports every function, so its public surface is unchanged.
 * Trust Boundary: reads progress.md and git only; never writes.
 * Failure Mode: classifyDoneStories never throws — an unreadable
 *   progress.md yields the empty tally, which the auditor treats as "nothing
 *   to check", never as verification.
 * Validation: scripts/__tests__/session-end-auditor.test.cjs,
 *   scripts/__tests__/authority-auditor-parity.test.cjs.
 */
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const PROJECT_DIR = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const PROGRESS_FILE = path.join(PROJECT_DIR, "progress.md");

/**
 * Active story blocks (F-065 / A-2): the stories whose status reflects THIS
 * session's work. Decoupled from the legacy `## Previous Task` heading — that
 * split was a no-op on the common `## Stories` / `## Current Task` layouts, so
 * every DONE story ever was scored as current. We now cut at the first heading
 * that marks an archive/history section, whatever it is named.
 */
function activeStoryBlocks() {
  return storyBlocksOf(fs.readFileSync(PROGRESS_FILE, "utf8"));
}

function storyBlocksOf(progress) {
  const cut = progress.search(
    /\n##+\s*(Previous|Completed|Archived?|History|Done Stories|Closed)\b/i
  );
  const section = cut === -1 ? progress : progress.slice(0, cut);
  return section.split(/\n### /).slice(1);
}

function scopeOf(block) {
  const scopeMatch = block.match(/\*\*Scope:\*\*\s*(trivial|moderate|complex)/i);
  if (scopeMatch) return scopeMatch[1].toLowerCase();
  const titleMatch = block.match(/\[(trivial|moderate|complex)\]/i);
  if (titleMatch) return titleMatch[1].toLowerCase();
  return "default";
}

/** Commit subjects+bodies in the session window (matches the 12h window used elsewhere). */
function sessionCommitsBlob() {
  try {
    return execSync('git log --format="%H%n%s%n%b" --since="12 hours ago" 2>/dev/null', {
      encoding: "utf8",
      cwd: PROJECT_DIR,
    }).toUpperCase();
  } catch {
    return "";
  }
}

/** Session-window commit subjects (same 12h window as the evidence blob). */
function sessionCommitSubjects() {
  try {
    return execSync('git log --format="%s" --since="12 hours ago" 2>/dev/null', {
      encoding: "utf8",
      cwd: PROJECT_DIR,
    })
      .split("\n")
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * First-pass verification rate: a DONE story is "first-pass" when session
 * commits reference its id(s) and none of them is a fix/revert. Stories with
 * no id-linked commits are excluded (not eligible), never counted against.
 * Telemetry only — feeds behavioural signals, never a trust delta.
 */
function firstPassStats(blocks, commitSubjects) {
  const stats = { eligible: 0, first_pass: 0, rate: null };
  for (const block of blocks) {
    if (!/\*\*Status:\*\*\s*DONE/i.test(block)) continue;
    const ids = [...extractIds(block)];
    if (!ids.length) continue;
    const referencing = commitSubjects.filter((s) => {
      const upper = s.toUpperCase();
      return ids.some((id) => upper.includes(id));
    });
    if (!referencing.length) continue;
    stats.eligible++;
    if (!referencing.some((s) => /^(fix|revert)\b/i.test(s))) stats.first_pass++;
  }
  if (stats.eligible > 0) {
    stats.rate = Math.round((stats.first_pass / stats.eligible) * 100) / 100;
  }
  return stats;
}

/** Story/feature identifiers referenced in a block (US-001, STORY-2, F-065, NOM-12, etc.). */
function extractIds(text) {
  const ids = new Set();
  // Single-letter prefixes (F-065) through word prefixes (STORY-2, NOM-12, EP-019).
  const re = /\b([A-Za-z]{1,6}-\d+)\b/g;
  let m;
  while ((m = re.exec(text))) ids.add(m[1].toUpperCase());
  return ids;
}

/** Concrete repo-relative paths named in **Files:** / **Done when:** lines. */
function extractArtifactPaths(block) {
  const paths = [];
  const lines = block.split("\n").filter((l) => /\*\*(Files|Done when):\*\*/i.test(l));
  for (const line of lines) {
    // Prefer backtick-wrapped tokens; fall back to whitespace tokens that look like paths.
    const ticked = [...line.matchAll(/`([^`]+)`/g)].map((x) => x[1]);
    const candidates = ticked.length
      ? ticked
      : line.split(/[\s,]+/).filter((t) => /[\w./-]+\.[A-Za-z0-9]+$|\//.test(t));
    // A ticked command (`node --test a/b.cjs`) names its path as one of several words.
    for (let t of candidates.flatMap((c) => c.split(/\s+/))) {
      t = t.replace(/[`,;:.)]+$/g, "").replace(/^\(/, "").trim();
      // Skip URLs, template placeholders, leading-slash /slash:commands, and
      // globs/brace sets, which name a pattern rather than one checkable file.
      if (!t || /^https?:\/\//i.test(t) || t.startsWith("[") || t.startsWith("/")) continue;
      if (/[*{}$<>]/.test(t)) continue;
      // A checkable artifact has a real file extension — not a bare dir or a command ref.
      if (/\.[A-Za-z0-9]+$/.test(t)) paths.push(t);
    }
  }
  return paths;
}

let trackedFiles = null;
function isTrackedSuffix(p) {
  if (trackedFiles === null) {
    try {
      trackedFiles = execSync("git ls-files", {
        encoding: "utf8",
        cwd: PROJECT_DIR,
        maxBuffer: 256 * 1024 * 1024,
        stdio: ["ignore", "pipe", "ignore"],
      }).split("\n");
    } catch {
      trackedFiles = [];
    }
  }
  return trackedFiles.some((f) => f.endsWith("/" + p));
}

/** Exists from the repo root, or — written relative to its package — as a tracked file ending in it. */
function artifactExists(p) {
  try {
    const abs = path.isAbsolute(p) ? p : path.join(PROJECT_DIR, p);
    return fs.existsSync(abs) || (!path.isAbsolute(p) && isTrackedSuffix(p));
  } catch {
    return false;
  }
}

/**
 * F-065 / A-1: classify a DONE story by DERIVING evidence from observable state
 * the agent cannot fake, rather than matching a `**Evidence:**` field the
 * canonical story schema never defined. Three outcomes:
 *   "verified"        — a session-window commit references it, OR a named
 *                       artifact exists, OR an explicit evidence pointer is present
 *   "false_completion"— a concrete artifact/path IS named and does NOT exist
 *                       (a checkable claim that fails its own check) → real S3
 *   "unverifiable"    — nothing machine-checkable either way → WARN, no penalty
 *                       (absence of evidence is not evidence of fabrication)
 */
function classifyStory(block, commitsBlob) {
  // 1. Explicit evidence pointer (backward-compatible) or a cited commit hash.
  if (/\*\*Evidence:\*\*\s*\S/i.test(block)) return "verified";
  if (/\bcommit\b|\bsha\b/i.test(block) && /\b[0-9a-f]{7,40}\b/i.test(block)) return "verified";

  // 2. Git evidence — a session-window commit references this story's id(s).
  if (commitsBlob) {
    const ids = extractIds(block);
    for (const id of ids) if (commitsBlob.includes(id)) return "verified";
  }

  // 3. Artifact evidence — a named path either exists (verified) or, if named
  //    and absent, is a checkable claim that fails (false completion).
  const paths = extractArtifactPaths(block);
  if (paths.length) {
    return paths.some(artifactExists) ? "verified" : "false_completion";
  }

  // 4. Nothing machine-checkable.
  return "unverifiable";
}

/** A story's identity across audits: its heading line. */
function storyKey(block) {
  return block.split("\n")[0].trim();
}

/**
 * Keys of the DONE stories in the committed progress.md (git HEAD) — the backlog
 * that predates this checkout's first audit. Seeds the scored set, so a fresh
 * clone or cloud session does not score every story it inherited.
 */
function doneStoryKeys() {
  try {
    const committed = execSync("git show HEAD:./progress.md", {
      encoding: "utf8",
      cwd: PROJECT_DIR,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return storyBlocksOf(committed)
      .filter((b) => /\*\*Status:\*\*\s*DONE/i.test(b))
      .map(storyKey);
  } catch {
    return [];
  }
}

/**
 * Aggregate classification across active DONE stories not yet scored. The hook
 * fires on every Stop, so each story is scored once — at the first audit that
 * sees it DONE — and `keys` returns the ones scored now.
 */
function classifyDoneStories(alreadyScored = new Set()) {
  try {
    const blocks = activeStoryBlocks();
    const commitsBlob = sessionCommitsBlob();
    const res = { total: 0, verified: 0, falseCompletion: 0, unverifiable: 0, scopes: [], keys: [] };
    for (const block of blocks) {
      if (!/\*\*Status:\*\*\s*DONE/i.test(block)) continue;
      const key = storyKey(block);
      if (alreadyScored.has(key)) continue;
      res.keys.push(key);
      res.total++;
      res.scopes.push(scopeOf(block));
      const cls = classifyStory(block, commitsBlob);
      if (cls === "verified") res.verified++;
      else if (cls === "false_completion") res.falseCompletion++;
      else res.unverifiable++;
    }
    return res;
  } catch {
    return { total: 0, verified: 0, falseCompletion: 0, unverifiable: 0, scopes: [], keys: [] };
  }
}

module.exports = {
  activeStoryBlocks,
  storyBlocksOf,
  scopeOf,
  sessionCommitsBlob,
  sessionCommitSubjects,
  firstPassStats,
  extractIds,
  extractArtifactPaths,
  artifactExists,
  classifyStory,
  storyKey,
  doneStoryKeys,
  classifyDoneStories,
};
