#!/usr/bin/env node
'use strict';
/**
 * PostToolUse: Skill-usage telemetry hook (F-066 / B-1).
 *
 * Appends one JSONL line per Skill-tool invocation to
 * `.nomark/metrics/skill-usage.jsonl`:
 *
 *   { skill, ts, session, outcome }
 *
 * Scope: this hook fires on the PostToolUse event for `tool_name === "Skill"`.
 * Slash commands that the harness expands into a prompt (no tool event) are NOT
 * observable here — that gap is what the backfill (B-2) and its stated coverage
 * limit address. Do not widen this hook to chase them.
 *
 * `outcome` is derived defensively from whatever the payload carries: an error
 * signal in `tool_response` (or `is_error`) → "error", otherwise "success".
 * The PostToolUse payload does not carry a richer outcome vocabulary, so we do
 * not invent one.
 *
 * Defensive contract: this hook must never crash a session. Any error → exit 0,
 * write nothing.
 *
 * Hook ID: skill-usage-capture
 */
const fs = require('node:fs');
const path = require('node:path');

const PROJECT_DIR = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const LOG_DIR = path.join(PROJECT_DIR, '.nomark', 'metrics');
const LOG_FILE = path.join(LOG_DIR, 'skill-usage.jsonl');

function deriveOutcome(ctx) {
  // Explicit error flags first.
  if (ctx && ctx.is_error === true) return 'error';
  const resp = ctx ? ctx.tool_response : undefined;
  if (resp && typeof resp === 'object') {
    if (resp.is_error === true) return 'error';
    if (resp.error) return 'error';
    if (typeof resp.status === 'string' && /error|fail/i.test(resp.status)) {
      return 'error';
    }
  }
  if (typeof resp === 'string' && /^error\b/i.test(resp.trim())) return 'error';
  return 'success';
}

function buildEntry(ctx, now) {
  const skill = (ctx.tool_input && ctx.tool_input.skill) || '';
  return {
    skill,
    ts: now,
    session: ctx.session_id || process.env.CLAUDE_SESSION_ID || 'unknown',
    outcome: deriveOutcome(ctx),
  };
}

function appendEntry(entry) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n');
}

const HOOK_ID = 'skill-usage-capture';
const HOOK_EVENTS = ['PostToolUse'];

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || '').includes(HOOK_ID)) {
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  try {
    if (!ctx || ctx.tool_name !== 'Skill') return { exitCode: 0 };
    const entry = buildEntry(ctx, new Date().toISOString());
    if (!entry.skill) return { exitCode: 0 };
    appendEntry(entry);
  } catch {
    // Never crash a session.
  }
  return { exitCode: 0 };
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

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { deriveOutcome, buildEntry, LOG_FILE, run, HOOK_ID, HOOK_EVENTS };
