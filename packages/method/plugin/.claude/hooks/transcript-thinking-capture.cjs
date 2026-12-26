#!/usr/bin/env node
/**
 * Stop hook: extended-thinking capture
 *
 * Reads the upstream Claude Code transcript (from ctx.transcript_path
 * or by locating the session JSONL under ~/.claude/projects/<slug>/<uuid>.jsonl),
 * extracts non-empty assistant-turn thinking blocks, and appends them as
 * {ts, role: "thinking", text, story_id?, model?} records to the active NOMARK
 * session JSONL file. Canary-stamps the NOMARK file on first write per the
 * `sessions` scope in scripts/canary-scope.json.
 *
 * Runs BEFORE transcript-finalize.cjs (which appends the session-summary envelope)
 * so thinking records land in their natural ts position relative to existing
 * tool records and before the summary.
 *
 * Hook ID: transcript-thinking-capture
 */
'use strict';

const fs = require('fs');
const path = require('path');

const HOOK_ID = 'transcript-thinking-capture';
const HOOK_EVENTS = ['Stop'];

function readJsonSafe(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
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

  let stderr = '';

  function inferStoryId() {
    // Read progress.md and find the first IN PROGRESS story heading.
    try {
      const src = fs.readFileSync(PROGRESS_FILE, 'utf8');
      // Format used across recent progress.md files: "#### STORY-ABC-001: ..." or
      // "### US-001:" with a "**Status:** IN PROGRESS" line nearby. We capture the
      // story-id token directly from the heading.
      const lines = src.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^#{2,6}\s+(STORY-[A-Z0-9-]+|US-[A-Z0-9-]+)\b/);
        if (!m) continue;
        // Look ahead up to 5 lines for a status line
        for (let j = i + 1; j < Math.min(i + 8, lines.length); j++) {
          if (/Status:.*\bIN PROGRESS\b/i.test(lines[j])) return m[1];
          if (/^#{2,6}\s/.test(lines[j])) break;
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  function resolveUpstreamTranscriptPath(ctx) {
    // Prefer explicit hook context
    if (ctx && typeof ctx.transcript_path === 'string' && ctx.transcript_path) {
      if (fs.existsSync(ctx.transcript_path)) return ctx.transcript_path;
    }
    // Fall back: locate by session-id and cwd in ~/.claude/projects/<slug>/<session_id>.jsonl
    const sessionId = (ctx && ctx.session_id) || env.CLAUDE_SESSION_ID;
    const cwd = (ctx && ctx.cwd) || PROJECT_DIR;
    if (!sessionId) return null;
    // Project slug: dashes for path separators (Claude Code's convention)
    const slug = cwd.replace(/^\//, '').replace(/\//g, '-');
    const candidate = path.join(env.HOME || '', '.claude', 'projects', '-' + slug, sessionId + '.jsonl');
    if (fs.existsSync(candidate)) return candidate;
    return null;
  }

  let ctx = {};
  if (input) { try { ctx = JSON.parse(input); } catch { ctx = {}; } }

  const state = readJsonSafe(STATE_FILE);
  if (!state || !state.file) {
    // No active NOMARK transcript — nothing to capture into.
    return { exitCode: 0, stderr };
  }
  const nomarkFile = path.join(SESSIONS_DIR, state.file);

  const upstreamPath = resolveUpstreamTranscriptPath(ctx);
  if (!upstreamPath) {
    stderr += `[thinking-capture] no upstream transcript located (session_id=${ctx.session_id || 'unknown'})\n`;
    return { exitCode: 0, stderr };
  }

  let projectAndAppend;
  try {
    ({ projectAndAppend } = require(path.join(PROJECT_DIR, 'scripts', 'thinking-capture.cjs')));
  } catch (err) {
    stderr += `[thinking-capture] module load failed: ${err.message}\n`;
    return { exitCode: 0, stderr };
  }

  const story_id = inferStoryId();
  try {
    const stats = projectAndAppend(upstreamPath, nomarkFile, {
      canaryStamp: true,
      story_id: story_id || undefined,
      projectDir: PROJECT_DIR,
    });
    if (env.NOMARK_HOOK_PROFILE === 'strict' || (stats && stats.appended > 0)) {
      stderr += `[thinking-capture] appended=${stats.appended} truncated=${stats.truncated} duplicates_skipped=${stats.skipped_duplicate}\n`;
    }
  } catch (err) {
    stderr += `[thinking-capture] capture failed: ${err.message}\n`;
  }

  return { exitCode: 0, stderr };
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
