#!/usr/bin/env node
/**
 * Stop hook: Calibration Signal Extraction
 *
 * Runs after thinking-block capture, before finalization.
 * Extracts confidence annotations from thinking blocks matching:
 *   "I predict <prediction> with ~<confidence>% confidence"
 *
 * Emits calibration_event records to .nomark/metrics/trust/events/YYYY-MM-DD.jsonl
 *
 * Hook ID: calibration-signal-extract
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HOOK_ID = 'calibration-signal-extract';
const HOOK_EVENTS = ['Stop'];

function readJsonSafe(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
}

function validateCalibrationEvent(event, schema) {
  const def = schema.definitions.calibration_event;
  const errors = [];
  for (const field of def.required || []) {
    if (event[field] === undefined || event[field] === null) {
      errors.push(`missing required field: ${field}`);
    }
  }
  if (event.id && !/^sig-/.test(event.id)) {
    errors.push('id must start with "sig-"');
  }
  if (event.context && !['chat', 'cowork', 'code'].includes(event.context)) {
    errors.push(`invalid context: ${event.context}`);
  }
  if (event.confidence !== undefined && (event.confidence < 0 || event.confidence > 1)) {
    errors.push('confidence must be 0-1');
  }
  if (event.accuracy_gap !== undefined && typeof event.accuracy_gap !== 'number') {
    errors.push('accuracy_gap must be a number');
  }
  return errors;
}

function extractCalibrationSignals(thinkingText) {
  // Regex: "I predict <prediction> with ~<confidence>% confidence"
  // Also capture the outcome if it follows, e.g. "...outcome: approved"
  const signals = [];

  // Match "I predict ... with ~<num>% confidence"
  const predictionPattern = /I predict\s+([^.]+?)\s+with\s+~(\d+)%\s+confidence/gi;

  let match;
  while ((match = predictionPattern.exec(thinkingText)) !== null) {
    const prediction = match[1].trim();
    const confidencePercent = parseInt(match[2], 10);
    const confidence = confidencePercent / 100;

    signals.push({
      prediction,
      confidence,
      matchIndex: match.index,
      matchText: match[0],
    });
  }

  return signals;
}

function inferOutcomeFromContext(thinkingText, signalMatchIndex) {
  // Look for outcome indicators in text following the signal
  // e.g., "I predict X with ~85% confidence ... the user accepted"
  const contextWindow = thinkingText.slice(signalMatchIndex, signalMatchIndex + 500);

  const outcomePhrases = [
    { pattern: /user\s+accepted/i, outcome: 'accepted', actual_outcome: true },
    { pattern: /user\s+rejected/i, outcome: 'rejected', actual_outcome: false },
    { pattern: /user\s+edited/i, outcome: 'edited', actual_outcome: null },
    { pattern: /user\s+corrected/i, outcome: 'corrected', actual_outcome: null },
    { pattern: /was\s+correct/i, outcome: 'accepted', actual_outcome: true },
    { pattern: /was\s+incorrect/i, outcome: 'rejected', actual_outcome: false },
    { pattern: /turned out\s+true/i, outcome: 'accepted', actual_outcome: true },
    { pattern: /turned out\s+false/i, outcome: 'rejected', actual_outcome: false },
  ];

  for (const { pattern, outcome, actual_outcome } of outcomePhrases) {
    if (pattern.test(contextWindow)) {
      return { outcome, actual_outcome };
    }
  }

  return { outcome: 'unknown', actual_outcome: null };
}

function readTranscriptThinkingBlocks(filePath) {
  // Read NOMARK session JSONL, extract thinking records
  try {
    const lines = fs.readFileSync(filePath, 'utf8').split('\n').filter(l => l.trim());
    const thinkingBlocks = [];
    for (const line of lines) {
      try {
        const record = JSON.parse(line);
        if (record.role === 'thinking' && record.text) {
          thinkingBlocks.push({
            text: record.text,
            story_id: record.story_id,
            timestamp: record.ts,
          });
        }
      } catch { /* skip */ }
    }
    return thinkingBlocks;
  } catch {
    return [];
  }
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
  const SCHEMA_PATH = path.join(PROJECT_DIR, '.nomark', 'schemas', 'mee-event.schema.json');
  const EVENTS_BASE = path.join(PROJECT_DIR, '.nomark', 'metrics', 'trust', 'events');
  const PROGRESS_FILE = path.join(PROJECT_DIR, 'progress.md');

  let stderr = '';

  function loadSchema() {
    try { return JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8')); } catch { return null; }
  }

  function inferSessionContext() {
    // Infer context from progress.md: look for IN PROGRESS story location
    try {
      const src = fs.readFileSync(PROGRESS_FILE, 'utf8');
      if (src.includes('code') || src.includes('script') || src.includes('build')) return 'code';
      if (src.includes('cowork') || src.includes('slack')) return 'cowork';
      return 'chat';
    } catch {
      return 'code'; // default
    }
  }

  function eventFilePath(timestamp) {
    // Extract date from ISO timestamp and create YYYY-MM-DD.jsonl path
    const date = timestamp ? timestamp.split('T')[0] : new Date().toISOString().split('T')[0];
    return path.join(EVENTS_BASE, `${date}.jsonl`);
  }

  const state = readJsonSafe(STATE_FILE);
  if (!state || !state.file) {
    return { exitCode: 0, stderr };
  }

  const schema = loadSchema();
  if (!schema) {
    stderr += '[calibration-signal-extract] schema not found\n';
    return { exitCode: 0, stderr };
  }

  const nomarkFile = path.join(SESSIONS_DIR, state.file);
  if (!fs.existsSync(nomarkFile)) {
    return { exitCode: 0, stderr };
  }

  const thinkingBlocks = readTranscriptThinkingBlocks(nomarkFile);
  if (thinkingBlocks.length === 0) {
    return { exitCode: 0, stderr };
  }

  const context = inferSessionContext();
  const sessionId = state.sessionId || 'unknown';
  const now = new Date().toISOString();

  let totalExtracted = 0;
  let totalValidated = 0;
  let totalFailed = 0;

  for (const block of thinkingBlocks) {
    const signals = extractCalibrationSignals(block.text);

    for (const signal of signals) {
      totalExtracted++;

      const { outcome, actual_outcome } = inferOutcomeFromContext(block.text, signal.matchIndex);

      const eventId = `sig-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      const accuracyGap = signal.confidence - (actual_outcome === null ? 0.5 : (actual_outcome ? 1 : 0));

      const event = {
        id: eventId,
        timestamp: now,
        context,
        session_id: sessionId,
        prediction: signal.prediction,
        confidence: signal.confidence,
        outcome,
        actual_outcome,
        accuracy_gap: Math.round(accuracyGap * 1000) / 1000,
        notes: `extracted from thinking block: ${signal.matchText}`,
      };

      const errors = validateCalibrationEvent(event, schema);
      if (errors.length > 0) {
        stderr += `[calibration-signal-extract] validation failed for signal: ${errors.join('; ')}\n`;
        totalFailed++;
        continue;
      }

      try {
        const filePath = eventFilePath(now);
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.appendFileSync(filePath, JSON.stringify(event) + '\n');
        totalValidated++;
      } catch (err) {
        stderr += `[calibration-signal-extract] write failed: ${err.message}\n`;
        totalFailed++;
      }
    }
  }

  if (totalExtracted > 0) {
    stderr += `[calibration-signal-extract] extracted=${totalExtracted} validated=${totalValidated} failed=${totalFailed}\n`;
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
