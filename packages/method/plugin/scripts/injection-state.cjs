#!/usr/bin/env node
'use strict';
/**
 * Per-session injection state: what a hook has already put in front of a
 * session, so it does not say it again unchanged.
 *
 * Injection without suppression is noise. A hook that re-states the same six
 * lines every prompt trains the model to skim exactly the block that was meant
 * to be load-bearing, and burns the context the block was protecting. So the
 * rule here is novelty, not frequency: content is injected when its rendered
 * form CHANGED, and suppressed while it is byte-identical to what this session
 * already saw.
 *
 * Three details carry the design:
 *
 *  - **Hash over sorted lines.** Rendered blocks are assembled from directory
 *    listings and object iteration whose order is not stable between runs. An
 *    order-sensitive hash would call unchanged content "new" every time and
 *    defeat the whole mechanism.
 *  - **Namespaced by session.** One state file per repo, keys prefixed with the
 *    session id, because several Claude sessions share a working tree. Without
 *    it, one session starting up wipes its neighbours' dedup and every hook
 *    re-fires in the other windows.
 *  - **Validated atomic writes.** Serialize to a per-PID temp file, re-parse it,
 *    and only then rename over the real file. A torn or half-serialized state
 *    file is worse than none: it silently suppresses everything.
 *
 * State lives in `.nomark/cache/` — already git-ignored, and correctly so.
 * Losing it costs one redundant injection, never correctness.
 *
 * Node stdlib only. Never throws: a suppression bookkeeping failure must not
 * take down the hook it serves, let alone the session.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STATE_REL = path.join('.nomark', 'cache', 'injection-state.json');

/** Sessions retained before the least-recently-seen are dropped. */
const MAX_TRACKED_SESSIONS = 20;

/** Separator that cannot appear in a session id or a caller's key. */
const NS = '';

function statePath(root) {
  return path.join(root || process.cwd(), STATE_REL);
}

/**
 * Stable fingerprint of rendered content.
 *
 * Lines are trimmed, emptied of blanks and sorted before hashing so that a
 * block whose parts arrived in a different order still counts as unchanged.
 *
 * @param {string} content
 * @returns {string} 16 hex chars — collision risk is irrelevant for "did this
 *   block change", and a short digest keeps the state file readable.
 */
function hashContent(content) {
  const normalized = String(content == null ? '' : content)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .sort()
    .join('\n');
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

/** Namespaced state key. */
function nsKey(sessionId, key) {
  return `${sessionId || 'unknown'}${NS}${key}`;
}

/**
 * Load state. A missing or corrupt file yields empty state rather than an
 * error — the cost of forgetting is one repeated injection.
 * @returns {{injected: Record<string,string>, seen: Record<string, number>}}
 */
function load(root) {
  const empty = { injected: {}, seen: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath(root), 'utf8'));
    return {
      injected: parsed && typeof parsed.injected === 'object' && parsed.injected ? parsed.injected : {},
      seen: parsed && typeof parsed.seen === 'object' && parsed.seen ? parsed.seen : {},
    };
  } catch {
    return empty;
  }
}

/**
 * Persist state: temp file → re-parse to prove it is valid JSON → atomic
 * rename. A failure leaves the previous file untouched.
 * @returns {boolean} whether the write landed
 */
function save(root, state, nowMs) {
  const target = statePath(root);
  const tmp = `${target}.tmp.${process.pid}`;
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const text = JSON.stringify(state, null, 2) + '\n';
    fs.writeFileSync(tmp, text);
    JSON.parse(fs.readFileSync(tmp, 'utf8')); // validate before it can overwrite good state
    fs.renameSync(tmp, target);
    return true;
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* nothing to clean */
    }
    return false;
  } finally {
    void nowMs;
  }
}

/**
 * Has this content changed since the session last saw it under `key`?
 * Pure — call `markInjected` to record that it was actually emitted.
 */
function isNovel(state, sessionId, key, content) {
  return state.injected[nsKey(sessionId, key)] !== hashContent(content);
}

/**
 * Record content as injected. Only call this when the content really reached
 * the session: recording a block that was dropped (budget, error) would
 * suppress it next time too.
 */
function markInjected(state, sessionId, key, content, nowMs) {
  state.injected[nsKey(sessionId, key)] = hashContent(content);
  state.seen[sessionId || 'unknown'] = nowMs === undefined ? Date.now() : nowMs;
  return state;
}

/** Drop every key for one session — used at that session's own start. */
function clearSession(state, sessionId) {
  const prefix = `${sessionId || 'unknown'}${NS}`;
  for (const key of Object.keys(state.injected)) {
    if (key.startsWith(prefix)) delete state.injected[key];
  }
  return state;
}

/**
 * Keep the state file bounded: retain the most recently seen sessions and drop
 * the rest, keys included.
 */
function pruneSessions(state, max = MAX_TRACKED_SESSIONS) {
  const sessions = Object.entries(state.seen).sort((a, b) => b[1] - a[1]);
  if (sessions.length <= max) return state;
  for (const [sessionId] of sessions.slice(max)) {
    clearSession(state, sessionId);
    delete state.seen[sessionId];
  }
  return state;
}

/**
 * The whole cycle for one block, for callers that just want an answer:
 * load → test novelty → record + persist when novel.
 *
 * @returns {boolean} true when the caller should emit the content
 */
function shouldInject(root, sessionId, key, content, nowMs) {
  const state = load(root);
  if (!isNovel(state, sessionId, key, content)) return false;
  markInjected(state, sessionId, key, content, nowMs);
  pruneSessions(state);
  save(root, state, nowMs);
  return true;
}

module.exports = {
  STATE_REL,
  MAX_TRACKED_SESSIONS,
  statePath,
  hashContent,
  nsKey,
  load,
  save,
  isNovel,
  markInjected,
  clearSession,
  pruneSessions,
  shouldInject,
};
