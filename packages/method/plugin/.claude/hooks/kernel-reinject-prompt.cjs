#!/usr/bin/env node
'use strict';
/**
 * UserPromptSubmit hook: kernel re-injection (STORY-BM-003, F-095).
 *
 * CLAUDE.md's absolute rules load once at session start and then fade as
 * context fills — exactly when discipline matters most. This hook re-injects a
 * compact digest of CHARTER Article II (II.1 No Fake Data, II.2 No False
 * Completion, II.3 No Confabulation, II.4 Escalate Before Looping) plus the
 * current work pointer and context bracket on EVERY prompt.
 *
 * This block is deliberately NEVER deduplicated through injection-state.
 * Repetition is the feature, not a bug: it is the one block whose suppression
 * would defeat its purpose, because it must be resident precisely when
 * everything else has been paged out of attention.
 *
 * Bracket scaling:
 *   FRESH              → pointer + bracket line only (rules still fresh from
 *                        session start)
 *   MODERATE and up    → full rules block
 *   DEPLETED/CRITICAL  → additionally, every 5th prompt this session, clear the
 *                        session's injection-state dedup so other hooks'
 *                        suppressed content gets one deliberate re-fire
 *   no reading         → full rules block, no bracket line (never print a fake
 *                        reading; unknown depletion fails toward discipline)
 *
 * Defensive contract: never crash a session. Any error → {continue:true}.
 *
 * Hook ID: kernel-reinject-prompt
 */
const fs = require('node:fs');
const path = require('node:path');

// The distributed harness copy may resolve siblings differently — require
// defensively so a missing library degrades the hook, never kills it.
let paths;
try {
  paths = require('./nomark-paths.cjs');
} catch {
  paths = { projectDir: () => process.env.CLAUDE_PROJECT_DIR || process.cwd() };
}
let depletion;
try {
  depletion = require('../../scripts/context-depletion.cjs');
} catch {
  depletion = null;
}
let injState;
try {
  injState = require('../../scripts/injection-state.cjs');
} catch {
  injState = null;
}

const HOOK_ID = 'kernel-reinject-prompt';
const HOOK_EVENTS = ['UserPromptSubmit'];

/** Hard budget for the rendered block. Anything larger IS the erosion. */
const MAX_CHARS = 600;
/** Story titles longer than this are cut so the budget always holds. */
const MAX_TITLE = 120;
/** In DEPLETED/CRITICAL, re-fire other hooks' suppressed content this often. */
const REFIRE_EVERY = 5;
/** Per-session counter key inside injection-state (namespaced via nsKey). */
const PROMPT_COUNT_KEY = 'prompt-count';

// Compressed CHARTER Article II — grounded in the II.1–II.4 headings.
const RULES =
  '[kernel] CHARTER II absolutes — no fake data: never fabricate metrics/results without [MOCK]; ' +
  'no false completion: never claim done without pasted output from a command run THIS turn; ' +
  'no confabulation: never quote a file you have not read; ' +
  '2 failed attempts = STOP, write BLOCKED, escalate.';

function parsePayload(input) {
  try {
    const parsed = JSON.parse(String(input));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * The IN PROGRESS story from progress.md.
 * Format: '### STORY-XXX: title' (or '### US-NNN: title') heading followed,
 * within the same story block, by a '- **Status:** IN PROGRESS' bullet.
 * First match wins. Unreadable file → null.
 */
function currentStory(root) {
  let text;
  try {
    text = fs.readFileSync(path.join(root, 'progress.md'), 'utf8');
  } catch {
    return null;
  }
  let heading = null;
  for (const line of text.split('\n')) {
    const m = /^### ((?:STORY|US)-[A-Za-z0-9_-]+):\s*(.+)$/.exec(line);
    if (m) {
      heading = { id: m[1], title: m[2].trim() };
      continue;
    }
    if (line.startsWith('### ')) {
      heading = null;
      continue;
    }
    if (heading && /^-\s+\*\*Status:\*\*\s*IN PROGRESS\b/.test(line)) return heading;
  }
  return null;
}

function truncate(text, max) {
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

/**
 * Count this session's prompts while depleted; every REFIRE_EVERY-th one,
 * clear the session's dedup keys so suppressed content re-fires once.
 *
 * The counter lives INSIDE state.injected (a numeric value where hashes
 * normally sit) because injection-state's load() only round-trips the
 * {injected, seen} shape — a foreign top-level field would be dropped on the
 * next load/save cycle. clearSession wipes the counter too, so it is
 * re-written after the clear.
 */
function bumpPromptCount(root, sessionId) {
  if (!injState) return;
  try {
    const state = injState.load(root);
    const key = injState.nsKey(sessionId, PROMPT_COUNT_KEY);
    const count = (Number(state.injected[key]) || 0) + 1;
    if (count % REFIRE_EVERY === 0) injState.clearSession(state, sessionId);
    state.injected[key] = count;
    state.seen[sessionId || 'unknown'] = Date.now();
    injState.pruneSessions(state);
    injState.save(root, state);
  } catch {
    // bookkeeping failure must never affect the injection itself
  }
}

function run(input, env = process.env) {
  const silent = { exitCode: 0, stdout: JSON.stringify({ continue: true }) + '\n' };
  if ((env.NOMARK_DISABLED_HOOKS || '').includes(HOOK_ID)) return silent;

  try {
    const payload = parsePayload(input);
    const root = env.CLAUDE_PROJECT_DIR || paths.projectDir();
    const sessionId = typeof payload.session_id === 'string' ? payload.session_id : 'unknown';

    const reading = depletion
      ? depletion.measureDepletion({
          transcriptPath:
            typeof payload.transcript_path === 'string' ? payload.transcript_path : undefined,
          cwd: root,
          window: env.NOMARK_CONTEXT_WINDOW,
        })
      : null;
    const bracket = reading ? depletion.bracketFromPercent(reading.percent) : null;

    const story = currentStory(root);
    const pointer = story
      ? `work: ${story.id}: ${truncate(story.title, MAX_TITLE)}`
      : 'work: no story IN PROGRESS';

    const lines = [];
    if (bracket !== 'FRESH') lines.push(RULES);
    lines.push(pointer);
    if (reading) {
      lines.push(`context: ${bracket} (${reading.percent}% of ${Math.round(reading.window / 1000)}k)`);
    }

    let msg = lines.join('\n');
    if (msg.length > MAX_CHARS) msg = msg.slice(0, MAX_CHARS);

    if (bracket === 'DEPLETED' || bracket === 'CRITICAL') bumpPromptCount(root, sessionId);

    return { exitCode: 0, stdout: JSON.stringify({ continue: true, systemMessage: msg }) + '\n' };
  } catch {
    return silent;
  }
}

if (require.main === module) {
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    // no stdin — degrade to an empty payload
  }
  const verdict = run(raw);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
} else {
  module.exports = { HOOK_ID, HOOK_EVENTS, run, MAX_CHARS, RULES, currentStory };
}
