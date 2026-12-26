#!/usr/bin/env node
'use strict';
/**
 * PreToolUse: Instinct injection (STORY-BM-006).
 *
 * Implements the injection policy `.nomark/instincts/gates.json` already
 * declares: candidate records never inject, proven records are suggested on
 * match, instinct-level records are injected as applied rules. A matching
 * instinct arrives at the moment of the edit it governs, not when someone
 * remembers to run /instincts.
 *
 * Fires only on mutating tools carrying a file path. Scores each record's
 * `context_match` terms against the touched file's bytes plus the pending
 * edit payload (so a brand-new file matches before it exists on disk), each
 * half bounded to HAYSTACK_CAP UTF-16 code units (at most 4x that in bytes).
 * Advisory only: stderr text, exit 0 — NEVER exit 2. Any error anywhere in the
 * run injects nothing rather than something partial.
 *
 * Hook ID: instinct-inject
 */
const fs = require('node:fs');
const path = require('node:path');
// Require the shared seams defensively — a distributed harness copy may
// resolve these paths differently, and a missing lib must not crash a session.
let parseFrontmatter;
try { ({ parseFrontmatter } = require('../../scripts/instinct-index-reconcile.cjs')); } catch { parseFrontmatter = null; }
let injectionState;
try { injectionState = require('../../scripts/injection-state.cjs'); } catch { injectionState = null; }
// The durable half. injection-state is a dedup cache (git-ignored, pruned to 20 sessions);
// promotion evidence has to outlive it, so surfacing is also appended to the tracked
// ledger. Optional by the same defensive rule: no ledger must ever cost an injection.
let applications;
try { applications = require('../../scripts/instinct-applications.cjs'); } catch { applications = null; }
let paths;
try { paths = require('./nomark-paths.cjs'); } catch { paths = null; }

const HOOK_ID = 'instinct-inject';
const HOOK_EVENTS = ['PreToolUse'];

const MUTATING_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
const HAYSTACK_CAP = 64 * 1024;
const MAX_INJECTED = 3;
const MIN_SCORE = 3;
const WHY_CAP = 200;

// Directory is the source of truth for level in tasks/instincts/;
// .nomark/instincts/ records carry a `level` frontmatter field directly.
const DIR_TO_LEVEL = { pending: 'candidate', proven: 'proven', promoted: 'instinct' };
const LEVELS = ['candidate', 'proven', 'instinct'];

function firstBodyLine(text) {
  const body = text.replace(/^---\n[\s\S]*?\n---/, '');
  for (const line of body.split('\n')) {
    const trimmed = line.replace(/^#+\s*/, '').trim();
    if (trimmed) return trimmed;
  }
  return '';
}

function asOneLine(value, cap) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, cap);
}

function recordFrom(filePath, level) {
  const text = fs.readFileSync(filePath, 'utf8');
  const fm = parseFrontmatter(text);
  return {
    id: typeof fm.id === 'string' && fm.id ? fm.id : path.basename(filePath, '.md'),
    level,
    pattern: asOneLine(fm.pattern || firstBodyLine(text), 300),
    contextMatch: typeof fm.context_match === 'string' ? fm.context_match : '',
    domain: typeof fm.domain === 'string' ? fm.domain : '',
    tags: Array.isArray(fm.tags) ? fm.tags : (fm.tags ? [fm.tags] : []),
    confidence: Number(fm.confidence) || 0,
    // `observations` in tasks/instincts frontmatter is a count, not prose —
    // only a non-numeric value can serve as a "why".
    why: asOneLine(
      fm.evidence || (fm.observations && Number.isNaN(Number(fm.observations)) ? fm.observations : ''),
      WHY_CAP
    ),
  };
}

function loadRecords(root) {
  const records = [];
  const tasksDir = path.join(root, 'tasks', 'instincts');
  for (const [dir, level] of Object.entries(DIR_TO_LEVEL)) {
    let files = [];
    try { files = fs.readdirSync(path.join(tasksDir, dir)); } catch { continue; }
    for (const f of files) {
      if (!f.endsWith('.md')) continue;
      try { records.push(recordFrom(path.join(tasksDir, dir, f), level)); } catch { /* skip unreadable */ }
    }
  }
  const nomarkDir = path.join(root, '.nomark', 'instincts');
  let files = [];
  try { files = fs.readdirSync(nomarkDir); } catch { files = []; }
  for (const f of files) {
    if (!f.endsWith('.md')) continue;
    try {
      const fm = parseFrontmatter(fs.readFileSync(path.join(nomarkDir, f), 'utf8'));
      const level = LEVELS.includes(fm.level) ? fm.level : 'candidate';
      records.push(recordFrom(path.join(nomarkDir, f), level));
    } catch { /* skip unreadable */ }
  }
  return records;
}

function editPayload(toolInput) {
  // Bounded at HAYSTACK_CAP code units — the string-side mirror of the byte
  // ceiling fileBytes() applies to the file half of the haystack (checklist
  // item 1, docs/reference/fail-closed-evaluation.md); the scoring loop below
  // walks code units, so that is the quantity that bounds its work.
  // What is scored here is lowercased once and then substring-scanned per term
  // per instinct record, so an unbounded Write payload or MultiEdit batch would
  // multiply straight into that loop on every mutating tool call.
  const parts = [];
  let budget = HAYSTACK_CAP;
  const take = (value) => {
    if (budget <= 0) return;
    parts.push(value.slice(0, budget));
    budget -= Math.min(value.length, budget);
  };
  if (typeof toolInput.content === 'string') take(toolInput.content);
  if (typeof toolInput.new_string === 'string') take(toolInput.new_string);
  if (typeof toolInput.new_source === 'string') take(toolInput.new_source);
  if (Array.isArray(toolInput.edits)) {
    for (const edit of toolInput.edits) {
      if (edit && typeof edit.new_string === 'string') take(edit.new_string);
    }
  }
  return parts.join('\n');
}

function fileBytes(filePath) {
  // First 64KB only; a not-yet-existing file is an empty haystack, not an error.
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(HAYSTACK_CAP);
      const bytes = fs.readSync(fd, buf, 0, HAYSTACK_CAP, 0);
      return buf.toString('utf8', 0, bytes);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

function scoreRecord(record, content, filePath) {
  let score = 0;
  const terms = record.contextMatch.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
  for (const term of terms) {
    if (content.includes(term)) score += 4;
    if (filePath.includes(term)) score += 2;
  }
  const softTerms = [record.domain, ...record.tags].map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  for (const term of softTerms) {
    if (content.includes(term) || filePath.includes(term)) score += 1;
  }
  return score;
}

function renderLine(record) {
  return `- [${record.id}] ${record.pattern}${record.why ? ` — why: ${record.why}` : ''}`;
}

function run(input, env = process.env) {
  const silent = { exitCode: 0 };
  if ((env.NOMARK_DISABLED_HOOKS || '').includes(HOOK_ID)) return silent;

  try {
    if (!parseFrontmatter || !injectionState) return silent;
    let ctx;
    try { ctx = JSON.parse(input); } catch { return silent; }

    const toolName = ctx.tool_name || '';
    if (!MUTATING_TOOLS.includes(toolName)) return silent;
    const toolInput = ctx.tool_input && typeof ctx.tool_input === 'object' ? ctx.tool_input : {};
    const filePath = toolInput.file_path || toolInput.notebook_path || '';
    if (!filePath) return silent;

    const root = env.CLAUDE_PROJECT_DIR || (paths ? paths.projectDir() : process.cwd());
    const records = loadRecords(root);
    if (records.length === 0) return silent;

    const content = (fileBytes(filePath) + '\n' + editPayload(toolInput)).toLowerCase();
    const pathLower = filePath.toLowerCase();

    const matched = records
      .filter((r) => r.level !== 'candidate')
      .map((r) => ({ record: r, score: scoreRecord(r, content, pathLower) }))
      .filter((m) => m.score >= MIN_SCORE)
      .sort((a, b) => b.score - a.score || b.record.confidence - a.record.confidence)
      .slice(0, MAX_INJECTED);
    if (matched.length === 0) return silent;

    const sessionId = ctx.session_id || 'unknown';
    const state = injectionState.load(root);
    const novel = [];
    for (const m of matched) {
      const line = renderLine(m.record);
      const key = `instinct:${m.record.id}`;
      if (!injectionState.isNovel(state, sessionId, key, line)) continue;
      injectionState.markInjected(state, sessionId, key, line);
      novel.push(m);
    }
    if (novel.length === 0) return silent;
    injectionState.pruneSessions(state);
    injectionState.save(root, state);

    // This is the only moment the fact "record X reached session S" exists. Recorded here
    // for every record that really is being emitted below — never for one filtered out or
    // suppressed, or the tally would count exposure that never happened. Idempotent per
    // (instinct, session), so a lost dedup cache cannot inflate it either.
    if (applications) {
      for (const m of novel) {
        try {
          applications.recordSurfaced(root, {
            instinctId: m.record.id,
            sessionId,
            level: m.record.level,
          });
        } catch { /* bookkeeping never costs an injection */ }
      }
    }

    const applied = novel.filter((m) => m.record.level === 'instinct');
    const suggested = novel.filter((m) => m.record.level === 'proven');
    let msg = '';
    if (applied.length > 0) {
      msg += '[instinct-inject] Applied instincts (auto-inject — follow these):\n';
      msg += applied.map((m) => renderLine(m.record)).join('\n') + '\n';
    }
    if (suggested.length > 0) {
      msg += '[instinct-inject] Suggested patterns (proven — accept or skip):\n';
      msg += suggested.map((m) => renderLine(m.record)).join('\n') + '\n';
    }
    return { exitCode: 0, stderr: msg };
  } catch {
    return silent;
  }
}

if (require.main === module) {
  let input = '';
  try { input = fs.readFileSync(0, 'utf8'); } catch { process.exit(0); }
  const verdict = run(input);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
