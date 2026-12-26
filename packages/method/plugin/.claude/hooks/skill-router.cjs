#!/usr/bin/env node
'use strict';
/**
 * UserPromptSubmit: prompt-time skill router.
 *
 * Intent: the skill listing is truncated by its character budget and hidden
 *   skills never appear in it, so a skill that fits the owner's prompt can go
 *   unused simply because the model never saw its name. This hook scores the
 *   prompt against every skill on disk (hidden ones included) and names at
 *   most MAX_CANDIDATES of them as advisory additionalContext. A hidden skill
 *   is named as a slash command the owner runs, never as something the model
 *   loads.
 *
 * Failure Mode: fails silent. Any error, a non-JSON payload, a missing or
 *   short prompt, a prompt that is already a slash command, a missing skills
 *   directory, or no candidate above threshold all return the bare
 *   { continue: true } verdict. It advises only and never returns exit 2. A
 *   dedup-state failure never costs the injection: without state the
 *   candidates are emitted undeduplicated.
 *
 * Trust Boundary: the prompt is owner text and is capped at PROMPT_CAP code
 *   units before tokenizing; SKILL.md frontmatter is read through the shared
 *   skill-listing library (which reads each file to at most READ_CAP bytes)
 *   and each descriptor.yaml is read to at most DESCRIPTOR_CAP chars; a
 *   descriptor that cannot be read (a directory by that name, a permission
 *   error) contributes nothing and costs nothing. Everything is tokenized and
 *   set-matched, never evaluated.
 *
 * Invariants:
 *   - the rendered block is under MAX_BLOCK chars
 *   - at most MAX_CANDIDATES skills per prompt
 *   - a skill with disable-model-invocation: true is only ever rendered as /slug
 *   - a skill neither the model nor the owner can invoke is never named
 *
 * Performance Shape: one readdir plus one bounded SKILL.md read and one
 *   bounded descriptor read per skill (~345 here), then a set lookup per
 *   distinct prompt token per skill. No cache: the tree is re-read per prompt.
 *
 * Validation: node --test .claude/hooks/__tests__/skill-router.test.cjs
 *
 * Hook ID: skill-router
 */
const fs = require('node:fs');
const path = require('node:path');

let listing;
try { listing = require('../../scripts/lib/skill-listing.cjs'); } catch { listing = null; }
let injectionState;
try { injectionState = require('../../scripts/injection-state.cjs'); } catch { injectionState = null; }

const HOOK_ID = 'skill-router';
const HOOK_EVENTS = ['UserPromptSubmit'];

const PROMPT_CAP = 4000;
const MIN_PROMPT = 12;
const DESCRIPTOR_CAP = 2048;
const NAME_WEIGHT = 3;
const TEXT_WEIGHT = 1;
const MIN_MATCHED = 2;
const MIN_SCORE = 4;
const MAX_CANDIDATES = 3;
const DF_CUTOFF = 0.3;
const DESC_CAP = 160;
const NAME_CAP = 64;
const MAX_BLOCK = 900;
const HEADER =
  '[skill-router] Candidate skills for this prompt (advisory; load one with the Skill tool only if it fits):';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'use', 'when', 'into', 'your', 'you',
  'are', 'not', 'but', 'all', 'any', 'can', 'has', 'have', 'will', 'should', 'skill', 'skills',
  'claude', 'code', 'nomark',
]);

function silent() {
  return { exitCode: 0, stdout: JSON.stringify({ continue: true }) + '\n' };
}

function tokenize(text) {
  return String(text == null ? '' : text)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
}

function readDescriptor(skillFile) {
  const file = path.join(path.dirname(skillFile), 'descriptor.yaml');
  let fd;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return '';
  }
  try {
    const buf = Buffer.alloc(DESCRIPTOR_CAP * 4);
    const bytes = fs.readSync(fd, buf, 0, buf.length, 0);
    return buf.toString('utf8', 0, bytes).slice(0, DESCRIPTOR_CAP);
  } catch {
    return '';
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * entries: skill-listing entries, each optionally carrying `extra` (descriptor
 * text). Tokens present in more than DF_CUTOFF of skills are dropped from every
 * entry, so vocabulary the whole tree shares cannot manufacture a match.
 */
function buildIndex(entries) {
  const raw = entries.map((e) => ({
    slug: e.slug,
    name: e.name,
    description: e.description,
    modelInvocable: e.modelInvocable,
    nameTokens: new Set(String(e.name).split('-').flatMap(tokenize)),
    textTokens: new Set([...tokenize(e.description), ...tokenize(e.extra)]),
  }));
  const df = new Map();
  for (const r of raw) {
    for (const t of new Set([...r.nameTokens, ...r.textTokens])) df.set(t, (df.get(t) || 0) + 1);
  }
  const limit = raw.length * DF_CUTOFF;
  const common = new Set([...df].filter(([, n]) => n > limit).map(([t]) => t));
  for (const r of raw) {
    for (const t of common) {
      r.nameTokens.delete(t);
      r.textTokens.delete(t);
    }
  }
  return { entries: raw, common };
}

function scorePrompt(index, prompt) {
  const tokens = new Set(tokenize(prompt));
  const scored = [];
  for (const entry of index.entries) {
    let score = 0;
    let matched = 0;
    for (const t of tokens) {
      const inName = entry.nameTokens.has(t);
      const inText = entry.textTokens.has(t);
      if (!inName && !inText) continue;
      matched += 1;
      if (inName) score += NAME_WEIGHT;
      if (inText) score += TEXT_WEIGHT;
    }
    if (matched >= MIN_MATCHED && score >= MIN_SCORE) scored.push({ entry, score, matched });
  }
  return scored
    .sort((a, b) => b.score - a.score || (a.entry.name < b.entry.name ? -1 : a.entry.name > b.entry.name ? 1 : 0))
    .slice(0, MAX_CANDIDATES);
}

function cut(text, cap) {
  const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  return s.length > cap ? s.slice(0, cap - 1) + '…' : s;
}

function renderLine(entry) {
  const desc = cut(entry.description, DESC_CAP);
  return entry.modelInvocable
    ? `- ${cut(entry.name, NAME_CAP)}: ${desc}`
    : `- /${cut(entry.slug, NAME_CAP)} (slash-only, the owner runs it): ${desc}`;
}

/**
 * Lines are dropped from the tail until the block fits under MAX_BLOCK.
 * Returns { block, emitted }: emitted is how many leading entries the block
 * names, so the caller records exactly those; block is '' when none fits.
 */
function render(entries) {
  const lines = entries.map(renderLine);
  while (lines.length > 0) {
    const block = [HEADER, ...lines].join('\n');
    if (block.length < MAX_BLOCK) return { block, emitted: lines.length };
    lines.pop();
  }
  return { block: '', emitted: 0 };
}

function parsePrompt(input) {
  let payload;
  try { payload = JSON.parse(String(input)); } catch { return null; }
  if (!payload || typeof payload !== 'object' || typeof payload.prompt !== 'string') return null;
  const prompt = payload.prompt.slice(0, PROMPT_CAP);
  const trimmed = prompt.trim();
  if (trimmed.length < MIN_PROMPT || trimmed.startsWith('/')) return null;
  const sessionId = typeof payload.session_id === 'string' && payload.session_id ? payload.session_id : 'unknown';
  return { prompt, sessionId };
}

function routable(root) {
  const skills = listing.loadSkills(root);
  const dead = new Set(listing.deadSkills(skills));
  return skills
    .filter((s) => !dead.has(s))
    .map((s) => ({ ...s, extra: readDescriptor(s.file) }));
}

function novelOnly(root, sessionId, candidates) {
  if (!injectionState) return { fresh: candidates, commit: () => {} };
  let state;
  try { state = injectionState.load(root); } catch { return { fresh: candidates, commit: () => {} }; }
  const fresh = [];
  for (const c of candidates) {
    const key = `${HOOK_ID}:${c.entry.slug}`;
    try {
      if (!injectionState.isNovel(state, sessionId, key, c.entry.slug)) continue;
    } catch { /* unreadable state never suppresses */ }
    fresh.push(c);
  }
  const commit = (emitted) => {
    try {
      for (const c of emitted) {
        injectionState.markInjected(state, sessionId, `${HOOK_ID}:${c.entry.slug}`, c.entry.slug);
      }
      injectionState.pruneSessions(state);
      injectionState.save(root, state);
    } catch { /* bookkeeping never costs an injection */ }
  };
  return { fresh, commit };
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || '').includes(HOOK_ID)) return silent();
  try {
    if (!listing) return silent();
    const parsed = parsePrompt(input);
    if (!parsed) return silent();

    const root = env.CLAUDE_PROJECT_DIR || process.cwd();
    const skills = routable(root);
    if (skills.length === 0) return silent();

    const candidates = scorePrompt(buildIndex(skills), parsed.prompt);
    if (candidates.length === 0) return silent();

    const { fresh, commit } = novelOnly(root, parsed.sessionId, candidates);
    const { block: additionalContext, emitted } = render(fresh.map((c) => c.entry));
    if (!additionalContext) return silent();
    commit(fresh.slice(0, emitted));

    return {
      exitCode: 0,
      stdout:
        JSON.stringify({
          continue: true,
          hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext },
        }) + '\n',
    };
  } catch {
    return silent();
  }
}

if (require.main === module) {
  let input = '';
  try { input = fs.readFileSync(0, 'utf8'); } catch { /* no stdin — the payload is empty */ }
  const verdict = run(input);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = {
  run,
  HOOK_ID,
  HOOK_EVENTS,
  PROMPT_CAP,
  MIN_SCORE,
  MAX_CANDIDATES,
  MAX_BLOCK,
  tokenize,
  buildIndex,
  scorePrompt,
  render,
};
