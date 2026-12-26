#!/usr/bin/env node
/**
 * Stop hook: Transcript Finalize
 * If an active transcript exists, finalizes it with session-meta (prepend)
 * and session-summary (append), then updates INDEX.md.
 *
 * Reads progress.md for feature context and story counts.
 * Extracts decisions/rejected/open_threads from transcript content.
 *
 * Hook ID: transcript-finalize
 */
const fs = require('fs');
const path = require('path');

const HOOK_ID = 'transcript-finalize';
const HOOK_EVENTS = ['Stop'];

function extractTopicsFromContent(lines) {
  const topics = new Set();
  const words = new Map();

  for (const line of lines) {
    const text = line.content || line.summary || '';
    const tokens = text.toLowerCase().split(/[\s,.:;!?()\[\]{}"']+/).filter(t => t.length > 3);
    for (const t of tokens) {
      words.set(t, (words.get(t) || 0) + 1);
    }

    if (line.tags) {
      for (const tag of line.tags) {
        if (tag.startsWith('skill:')) topics.add(tag.replace('skill:', ''));
      }
    }
  }

  const sorted = [...words.entries()]
    .filter(([w, c]) => c >= 2 && !['this', 'that', 'with', 'from', 'have', 'been', 'will', 'would', 'should', 'could', 'they', 'their', 'there', 'were', 'more', 'than', 'also', 'just', 'into', 'only', 'very', 'some', 'what', 'when', 'which', 'your', 'file', 'true', 'false', 'null', 'undefined', 'const', 'function', 'return', 'import', 'export', 'require', 'module', 'path', 'node'].includes(w))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([w]) => w);

  for (const w of sorted) topics.add(w);
  return [...topics].slice(0, 10);
}

function inferScope(state, lines) {
  const trigger = state.trigger || '';
  if (trigger.includes('brainstorming')) return 'brainstorm';
  if (trigger.includes('board') || trigger.includes('governance')) return 'review';
  if (trigger.includes('plan_architecture')) return 'architecture';
  if (trigger.includes('plan_feature')) return 'design';

  const text = lines.map(l => (l.content || l.summary || '').toLowerCase()).join(' ');
  if (text.includes('debug') || text.includes('error') || text.includes('stack trace')) return 'debugging';
  if (text.includes('architect') || text.includes('infrastructure')) return 'architecture';
  if (text.includes('brainstorm') || text.includes('what if')) return 'brainstorm';
  if (text.includes('design') || text.includes('how should')) return 'design';

  return 'general';
}

function extractDecisionSignals(lines) {
  const decisions = [];
  const rejected = [];
  const openThreads = [];
  const artifacts = [];

  for (const line of lines) {
    const text = (line.content || line.summary || '').toLowerCase();

    if (text.includes('decided') || text.includes('approved') || text.includes('going with')) {
      const snippet = (line.content || line.summary || '').slice(0, 120);
      decisions.push(snippet);
    }
    if (text.includes('rejected') || text.includes('not going') || text.includes('ruled out')) {
      const snippet = (line.content || line.summary || '').slice(0, 120);
      rejected.push(snippet);
    }
    if (text.includes('open question') || text.includes('still need') || text.includes('todo') || text.includes('tbd')) {
      const snippet = (line.content || line.summary || '').slice(0, 120);
      openThreads.push(snippet);
    }
    if (line.tool === 'Write' || (line.summary && line.summary.startsWith('Skill:'))) {
      artifacts.push(line.summary || '');
    }
  }

  return {
    decisions: decisions.slice(0, 10),
    rejected: rejected.slice(0, 5),
    open_threads: openThreads.slice(0, 5),
    artifacts_produced: artifacts.slice(0, 10),
  };
}

function readStdin() {
  try {
    return require('fs').readFileSync(0, 'utf8');
  } catch {}
  try {
    return require('fs').readFileSync('/dev/stdin', 'utf8');
  } catch {}
  return '';
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || '').includes(HOOK_ID)) {
    return { exitCode: 0 };
  }

  const PROJECT_DIR = env.CLAUDE_PROJECT_DIR || process.cwd();
  const SESSIONS_DIR = path.join(PROJECT_DIR, '.nomark', 'sessions');
  const STATE_FILE = path.join(SESSIONS_DIR, '.active-transcript.json');
  const PROGRESS_FILE = path.join(PROJECT_DIR, 'progress.md');
  const transcript = require(path.join(PROJECT_DIR, 'scripts', 'session-transcript.cjs'));

  function readState() {
    try {
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    } catch {
      return null;
    }
  }

  function extractFeatures() {
    try {
      const progress = fs.readFileSync(PROGRESS_FILE, 'utf8');
      const features = [];
      const featureMatch = progress.match(/## Current Task\n.+?\((EP-\d+):\s*(F-\d+)\)/);
      if (featureMatch) {
        features.push(featureMatch[2]);
        features.push(featureMatch[1]);
      }
      const inProgress = progress.match(/### (F-\d+):.+\n\*\*Status:\*\* IN PROGRESS/g);
      if (inProgress) {
        for (const m of inProgress) {
          const fMatch = m.match(/F-\d+/);
          if (fMatch && !features.includes(fMatch[0])) features.push(fMatch[0]);
        }
      }
      return features;
    } catch {
      return [];
    }
  }

  function countStories() {
    try {
      const progress = fs.readFileSync(PROGRESS_FILE, 'utf8');
      const doneCount = (progress.match(/\| DONE \|/g) || []).length;
      return doneCount;
    } catch {
      return 0;
    }
  }

  const state = readState();
  if (!state || !state.file) {
    return { exitCode: 0 };
  }

  const filePath = path.join(SESSIONS_DIR, state.file);
  if (!fs.existsSync(filePath)) {
    return { exitCode: 0 };
  }

  const lines = transcript.readTranscript(filePath);
  if (!lines || lines.length === 0) {
    return { exitCode: 0 };
  }

  const features = extractFeatures();
  const topics = extractTopicsFromContent(lines);
  const scope = inferScope(state, lines);
  const storyCount = countStories();
  const signals = extractDecisionSignals(lines);

  const startTime = state.activatedAt ? new Date(state.activatedAt) : new Date();
  const duration = Math.round((Date.now() - startTime.getTime()) / 60000);

  const meta = {
    type: 'session-meta',
    id: state.sessionId,
    date: state.date,
    features,
    topics,
    scope,
    story_count: storyCount,
    duration_minutes: duration,
  };

  const summary = {
    type: 'session-summary',
    ...signals,
  };

  // Prepend meta, append summary
  const existing = fs.readFileSync(filePath, 'utf8');
  const metaLine = JSON.stringify(meta) + '\n';
  const summaryLine = JSON.stringify(summary) + '\n';
  fs.writeFileSync(filePath, metaLine + existing + summaryLine);

  // Update INDEX.md
  transcript.updateIndex();

  // Clean up state file
  try {
    fs.unlinkSync(STATE_FILE);
  } catch { /* ok */ }

  return { exitCode: 0 };
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
