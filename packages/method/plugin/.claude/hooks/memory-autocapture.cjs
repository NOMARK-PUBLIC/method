#!/usr/bin/env node
'use strict';
/**
 * Stop hook: memory auto-capture (STORY-BM-007).
 *
 * The memory stores are empty because the only writers (/memory, /capture) are
 * human-invoked and never run. This hook makes a session leave a factual trace
 * on its own by writing/updating `.nomark/memory/YYYY-MM-DD.md` in the exact
 * format `.claude/hooks/memory-session-end.sh` parses (YAML frontmatter
 * delimited by ---, single-line `key: value`, arrays as [a, b]).
 *
 * ARTICLE II.1 CONSTRAINT: this hook records ONLY facts it can verify by
 * reading the filesystem or git — the date; the active feature and IN PROGRESS
 * story ids parsed from the checked-out branch's section of progress.md
 * (progress-scope.cjs); commit hashes + subjects from a
 * defensively derived git range; the count and names of changed files. It
 * never writes a narrative summary, an inferred decision, or an invented
 * metric. If a fact cannot be established, the key is OMITTED — never written
 * with a placeholder value.
 *
 * Idempotent per session: the entry is keyed by session id, and a day file
 * that already contains this session's entry is left untouched. Multi-session
 * days append a new ---delimited section; existing content is never destroyed.
 *
 * Defensive contract: this hook must never fail a session. Any error → silent
 * exit 0.
 *
 * Hook ID: memory-autocapture
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// The distributed harness copy may resolve the seam differently — require
// defensively, per the nomark-paths.cjs header.
let paths;
try {
  paths = require('./nomark-paths.cjs');
} catch {
  paths = null;
}
const { currentBranch, scopeToBranch } = require('./progress-scope.cjs');

const HOOK_ID = 'memory-autocapture';
const HOOK_EVENTS = ['Stop'];

const MAX_COMMITS = 30;
const MAX_FILES = 40;
const GIT_TIMEOUT_MS = 5000;

function localDate(d) {
  const now = d || new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function parseInput(input) {
  if (input && typeof input === 'object') return input;
  try {
    const parsed = JSON.parse(String(input || ''));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Parse progress.md for the active feature id and IN PROGRESS story ids.
 * Feature context tracking mirrors memory-session-end.sh's graph phase; the
 * story-id shape is widened to allow letter segments (e.g. STORY-BM-007).
 * Only the section whose `**Branch:**` line names the checked-out branch is
 * read; a stacked file with no section for that branch yields {} rather than a
 * neighbour's stories. Returns {} for anything that cannot be established.
 */
function readProgress(root) {
  let text;
  try {
    text = fs.readFileSync(path.join(root, 'progress.md'), 'utf8');
  } catch {
    return {};
  }
  text = scopeToBranch(text, currentBranch(root)).text;
  let currentFeature = null;
  let activeFeature = null;
  const stories = [];
  let openStory = null;
  for (const line of text.split('\n')) {
    // A new task section starts a new feature context. Without this reset a
    // story inherits whatever feature was last seen in a DIFFERENT section —
    // progress.md holds many stacked '# Progress — F-0NN …' sections.
    if (/^#\s/.test(line)) currentFeature = null;
    // Feature ids appear as '# Progress — F-095 …' (one hash, this repo's own
    // section title), '## … F-0NN …', or an explicit '**Feature:** F-0NN'.
    const fm =
      line.match(/\*\*Feature:\*\*\s*(F-\d+)/) || line.match(/^#{1,3}\s+.*?\b(F-\d+)\b/);
    if (fm) currentFeature = fm[1];
    if (/^##[^#]/.test(line)) openStory = null;
    const sm = line.match(/^###\s+((?:US|STORY|ADV|SEP|AUDIT)-[A-Za-z0-9-]*\d+)[:\s]/);
    if (sm) {
      openStory = { id: sm[1], feature: currentFeature };
      continue;
    }
    if (openStory && /\*\*Status:\*\*\s*IN PROGRESS\b/.test(line)) {
      if (!stories.includes(openStory.id)) stories.push(openStory.id);
      if (!activeFeature && openStory.feature) activeFeature = openStory.feature;
      openStory = null;
    }
  }
  const out = {};
  // Only the feature owning an IN PROGRESS story is recorded. There is
  // deliberately no "first feature in the file" fallback: attributing a session
  // to a feature merely because its id appears somewhere above is an inference,
  // and an inference written into a memory record is indistinguishable from a
  // fact when it is read back (Article II.1). No IN PROGRESS story → no key.
  if (activeFeature) out.feature = activeFeature;
  if (stories.length > 0) out.stories = stories;
  return out;
}

function git(args, cwd) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: GIT_TIMEOUT_MS });
  if (res.status !== 0 || typeof res.stdout !== 'string') return null;
  return res.stdout;
}

/**
 * Commits attributable to recent local work, derived defensively:
 * commits ahead of the branch's upstream when one exists, else commits
 * committed today. The basis label states exactly which range was used, so
 * the record never over-claims "made during this session".
 */
function readGit(root, date) {
  const none = { basis: '', commits: [], files: [], filesTotal: 0 };
  if (git(['rev-parse', '--git-dir'], root) === null) return none;

  const upstreamRaw = git(
    ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'],
    root
  );
  const upstream = upstreamRaw ? upstreamRaw.trim() : null;
  const rangeArgs = upstream
    ? ['@{upstream}..HEAD']
    : ['--since', `${date}T00:00:00`];
  const basis = upstream
    ? `commits ahead of upstream ${upstream}`
    : `commits committed on ${date} (no upstream configured)`;

  const logOut = git(['log', '--no-merges', '--format=%h%x1f%s', ...rangeArgs], root);
  if (logOut === null) return none;
  const commits = [];
  for (const line of logOut.split('\n')) {
    if (!line.includes('\x1f')) continue;
    const [hash, subject] = line.split('\x1f');
    if (!/^[0-9a-f]{4,40}$/.test(hash)) continue;
    commits.push({ hash, subject: subject.replace(/[\x00-\x1f]/g, ' ').trim() });
    if (commits.length >= MAX_COMMITS) break;
  }
  if (commits.length === 0) return none;

  const nameOut = git(['log', '--no-merges', '--name-only', '--format=', ...rangeArgs], root);
  const files = [];
  if (nameOut !== null) {
    for (const line of nameOut.split('\n')) {
      const name = line.trim();
      if (name && !files.includes(name)) files.push(name);
    }
  }
  return { basis, commits, files: files.slice(0, MAX_FILES), filesTotal: files.length };
}

function renderEntry(facts, gitInfo) {
  const fm = [`date: ${facts.date}`, `session: ${facts.session}`];
  if (facts.feature) fm.push(`feature: ${facts.feature}`);
  if (facts.stories) fm.push(`stories: [${facts.stories.join(', ')}]`);
  if (gitInfo.commits.length > 0) {
    fm.push(`commits: [${gitInfo.commits.map((c) => c.hash).join(', ')}]`);
  }
  fm.push('tags: [auto-capture]');

  const body = [
    'Auto-captured by the memory-autocapture hook (Stop) — facts read from progress.md and git only; no narrative, no inferred decisions, no metrics.',
  ];
  if (gitInfo.commits.length > 0) {
    body.push('', `## Commits — ${gitInfo.basis}`, '');
    for (const c of gitInfo.commits) body.push(`- ${c.hash} ${c.subject}`);
    body.push('', `## Files changed (${gitInfo.filesTotal})`, '');
    for (const f of gitInfo.files) body.push(`- ${f}`);
    if (gitInfo.filesTotal > gitInfo.files.length) {
      body.push(`- …plus ${gitInfo.filesTotal - gitInfo.files.length} more`);
    }
  }
  return `---\n${fm.join('\n')}\n---\n\n${body.join('\n')}\n`;
}

/** Temp-file + rename so a crash mid-write can never tear the day file. */
function atomicWrite(target, content) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp.${process.pid}`;
  try {
    fs.writeFileSync(tmp, content);
    fs.renameSync(tmp, target);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* nothing to clean */
    }
    throw err;
  }
}

function run(input, env = process.env) {
  const silent = { exitCode: 0 };
  try {
    if ((env.NOMARK_DISABLED_HOOKS || '').includes(HOOK_ID)) return silent;

    const ctx = parseInput(input);
    const sessionId =
      typeof ctx.session_id === 'string' ? ctx.session_id.trim() : '';
    // No session id → no idempotency key → do not write at all.
    if (!sessionId || /[\n\r]/.test(sessionId)) return silent;

    const root =
      env.CLAUDE_PROJECT_DIR || (paths ? paths.projectDir() : process.cwd());
    const nomarkRoot = paths ? paths.nomarkDir(root) : path.join(root, '.nomark');
    const date = localDate();
    const file = path.join(nomarkRoot, 'memory', `${date}.md`);

    let existing = '';
    try {
      existing = fs.readFileSync(file, 'utf8');
    } catch {
      existing = '';
    }
    // Idempotency: the entry is keyed by session id; a second Stop for the
    // same session must not duplicate it.
    if (existing.split('\n').includes(`session: ${sessionId}`)) return silent;

    const facts = { date, session: sessionId, ...readProgress(root) };
    const entry = renderEntry(facts, readGit(root, date));

    if (existing === '') {
      atomicWrite(file, entry);
    } else {
      // Append a new ---delimited section (the /memory save convention);
      // the existing day content is preserved byte-for-byte.
      const glue = existing.endsWith('\n') ? '\n' : '\n\n';
      atomicWrite(file, existing + glue + entry);
    }
    return silent;
  } catch {
    return silent;
  }
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS, localDate, readProgress, renderEntry };
