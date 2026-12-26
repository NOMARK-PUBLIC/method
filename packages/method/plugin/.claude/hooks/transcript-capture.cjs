#!/usr/bin/env node
/**
 * PostToolUse: Transcript capture hook
 * Detects substantive session signals from tool usage and captures
 * decision-relevant tool results to the active transcript.
 *
 * Detection triggers (any one activates capture):
 * - Skill tool invoked with brainstorming, board, plan_feature, plan_architecture
 * - Agent tool invoked with design/architecture/brainstorm in prompt
 * - Deliberation language in tool inputs ("what if", "how should", "let's think")
 *
 * What gets captured:
 * - Skill invocations (name + args)
 * - Search/grep results that shaped decisions (tool name + summary)
 * - Agent results (subagent type + summary)
 * - NOT: routine file reads, edits, test runs, format checks
 *
 * State file: .nomark/sessions/.active-transcript.json
 * Hook ID: transcript-capture
 */
const fs = require('fs');
const path = require('path');

const HOOK_ID = 'transcript-capture';
const HOOK_EVENTS = ['PostToolUse'];

const SUBSTANTIVE_SKILLS = [
  'brainstorming', 'board', 'governance-board',
  'plan_feature', 'plan_architecture', 'plan_assessment',
  'empathy-engine', 'inverted-thinking', 'hostile-critic',
  'silence-audit', 'hmw-generator',
];

const DELIBERATION_PATTERNS = [
  /let'?s think about/i,
  /what if we/i,
  /how should we/i,
  /what'?s the best approach/i,
  /trade-?off/i,
  /alternative/i,
  /should we consider/i,
  /brainstorm/i,
  /design decision/i,
  /architecture decision/i,
];

const NOISE_TOOLS = [
  'Read', 'Edit', 'Write', 'Glob',
  'post-edit-format', 'post-edit-typecheck',
  'governance-capture', 'mcp-health-check',
  'resource-graph-guard', 'cost-tracker',
  'transcript-capture',
];

const DECISION_TOOLS = [
  'Grep', 'WebSearch', 'WebFetch', 'Agent',
  'Skill', 'Bash',
];

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readState(stateFile) {
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return null;
  }
}

function writeState(state, paths) {
  ensureDir(paths.sessionsDir);
  fs.writeFileSync(paths.stateFile, JSON.stringify(state, null, 2));
}

function activateCapture(sessionId, trigger, paths) {
  const date = new Date().toISOString().slice(0, 10);
  const shortId = sessionId ? sessionId.replace(/^code-\d{4}-\d{2}-\d{2}-/, '') : `manual-${Date.now()}`;
  const state = {
    active: true,
    sessionId: sessionId || `code-${date}-${shortId}`,
    date,
    file: `${date}-${shortId}.jsonl`,
    trigger,
    activatedAt: new Date().toISOString(),
    buildLoopCount: 0,
  };
  writeState(state, paths);
  return state;
}

function deactivateCapture(reason, paths) {
  const state = readState(paths.stateFile);
  if (state) {
    state.active = false;
    state.deactivatedAt = new Date().toISOString();
    state.deactivateReason = reason;
    writeState(state, paths);
  }
}

function appendToTranscript(state, entry, sessionsDir) {
  const filePath = path.join(sessionsDir, state.file);
  fs.appendFileSync(filePath, JSON.stringify(entry) + '\n');
}

function isSubstantiveSkill(skillName) {
  return SUBSTANTIVE_SKILLS.some(s => skillName.toLowerCase().includes(s));
}

function hasDeliberationLanguage(text) {
  return DELIBERATION_PATTERNS.some(p => p.test(text));
}

function isNoiseTool(toolName) {
  return NOISE_TOOLS.includes(toolName);
}

function isDecisionTool(toolName) {
  return DECISION_TOOLS.includes(toolName);
}

function isBuildLoop(toolName, state, paths) {
  if (toolName === 'Edit' || toolName === 'Bash') {
    state.buildLoopCount = (state.buildLoopCount || 0) + 1;
    writeState(state, paths);
    if (state.buildLoopCount >= 6) {
      deactivateCapture('build-loop-detected', paths);
      return true;
    }
  } else if (toolName === 'Skill' || toolName === 'Agent') {
    state.buildLoopCount = 0;
    writeState(state, paths);
  }
  return false;
}

function summarizeToolResult(ctx) {
  const toolName = ctx.tool_name || '';
  const input = ctx.tool_input || {};
  const output = ctx.tool_output || '';

  if (toolName === 'Grep') {
    const pattern = input.pattern || '';
    const fileCount = (output.match(/Found \d+ files/i) || [''])[0];
    return `Grep "${pattern}" — ${fileCount || 'results returned'}`;
  }
  if (toolName === 'Agent') {
    const desc = input.description || '';
    const type = input.subagent_type || 'general';
    return `Agent (${type}): ${desc}`;
  }
  if (toolName === 'Skill') {
    return `Skill: ${input.skill || ''} ${input.args || ''}`.trim();
  }
  if (toolName === 'Bash') {
    const cmd = (input.command || '').slice(0, 120);
    return `Bash: ${cmd}`;
  }
  if (toolName === 'WebSearch' || toolName === 'WebFetch') {
    return `${toolName}: ${input.query || input.url || ''}`;
  }
  return `${toolName}`;
}

function readStdin() {
  try {
    return require("fs").readFileSync(0, "utf8");
  } catch {}
  try {
    return require("fs").readFileSync("/dev/stdin", "utf8");
  } catch {}
  return "";
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || '').includes('transcript-capture')) {
    return { exitCode: 0 };
  }

  const projectDir = env.CLAUDE_PROJECT_DIR || process.cwd();
  const sessionsDir = path.join(projectDir, '.nomark', 'sessions');
  const stateFile = path.join(sessionsDir, '.active-transcript.json');
  const paths = { sessionsDir, stateFile };

  // Manual off switch
  if (env.NOMARK_TRANSCRIPT === 'off') {
    deactivateCapture('manual-off', paths);
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const toolName = ctx.tool_name || '';
  const toolInput = ctx.tool_input || {};
  let state = readState(stateFile);

  // Manual on switch
  if (env.NOMARK_TRANSCRIPT === 'on' && (!state || !state.active)) {
    state = activateCapture(null, 'manual-on', paths);
  }

  // Detection: should we activate capture?
  if (!state || !state.active) {
    let trigger = null;

    if (toolName === 'Skill' && isSubstantiveSkill(toolInput.skill || '')) {
      trigger = `skill:${toolInput.skill}`;
    }

    if (toolName === 'Agent') {
      const prompt = toolInput.prompt || '';
      const desc = toolInput.description || '';
      if (hasDeliberationLanguage(prompt) || hasDeliberationLanguage(desc)) {
        trigger = 'agent:deliberation-language';
      }
    }

    const allText = JSON.stringify(toolInput);
    if (hasDeliberationLanguage(allText)) {
      trigger = 'deliberation-language';
    }

    if (trigger) {
      state = activateCapture(null, trigger, paths);
    } else {
      return { exitCode: 0 };
    }
  }

  // Active capture: should we stop?
  if (isBuildLoop(toolName, state, paths)) {
    return { exitCode: 0 };
  }

  // Active capture: should we record this tool result?
  if (isNoiseTool(toolName)) {
    return { exitCode: 0 };
  }

  if (isDecisionTool(toolName)) {
    const entry = {
      ts: new Date().toISOString(),
      role: 'tool',
      tool: toolName,
      summary: summarizeToolResult(ctx),
      tags: [],
    };

    if (toolInput.skill) entry.tags.push(`skill:${toolInput.skill}`);
    if (toolInput.subagent_type) entry.tags.push(`agent:${toolInput.subagent_type}`);

    appendToTranscript(state, entry, sessionsDir);
  }

  return { exitCode: 0 };
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
