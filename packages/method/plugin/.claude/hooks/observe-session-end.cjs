#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 NOMARK
// SPDX-License-Identifier: Apache-2.0
/**
 * Stop hook: Observe — Session End
 *
 * Session history is the append-only, signed NEP stream written by
 * session-evidence.cjs to the git-ignored local ledger
 * (.nomark/sessions/evidence/). progress.md is read for story statuses only; the bounded
 * human projection lives in the git-ignored .nomark/sessions/projection.md.
 *
 * Hook ID: observe-session-end
 */
const fs = require("fs");
const path = require("path");
const {
  appendSessionEvidence,
  findLatestOpenSession,
  readSessionEvidence,
} = require("./session-evidence.cjs");
const { currentBranch, scopeToBranch } = require("./progress-scope.cjs");

const HOOK_ID = "observe-session-end";
const HOOK_EVENTS = ["Stop"];

function parseHookInput(input) {
  if (!input || !input.trim()) return {};
  try {
    const parsed = JSON.parse(input);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function determineOutcome(progress, branch = null) {
  const scoped = scopeToBranch(progress, branch);
  const currentSection = scoped.text;
  const doneCount = (currentSection.match(/\*\*Status:\*\*\s*DONE/gi) || []).length;
  const blockedCount = (currentSection.match(/\*\*Status:\*\*\s*BLOCKED/gi) || []).length;
  const inProgressCount = (currentSection.match(/\*\*Status:\*\*\s*IN PROGRESS/gi) || []).length;
  const todoCount = (currentSection.match(/\*\*Status:\*\*\s*TODO/gi) || []).length;
  const total = doneCount + blockedCount + inProgressCount + todoCount;

  let outcome = "IN PROGRESS";
  if (total > 0 && doneCount === total) outcome = "DONE";
  else if (blockedCount > 0) outcome = "BLOCKED";
  else if (doneCount > 0) outcome = "PARTIAL";

  return { outcome, done: doneCount, total, blocked: blockedCount, scope: scoped.kind };
}

function sessionBlockAt(progress, match) {
  const blockStart = match.index;
  const afterHeader = blockStart + match[0].length;
  const rest = progress.slice(afterHeader);
  const nextSession = rest.indexOf("\n### Session ");
  const nextSection = rest.search(/\n## [^#]/);
  let endRel = rest.length;
  if (nextSession !== -1 && nextSession < endRel) endRel = nextSession;
  if (nextSection !== -1 && nextSection < endRel) endRel = nextSection;
  const block = progress.slice(blockStart, afterHeader + endRel);
  return {
    index: blockStart,
    block,
    ended: block.includes("**End:**"),
  };
}

function findSessionProjection(progress, sessionId, date = new Date()) {
  if (!progress) return null;
  const candidates = [];
  const pattern = /^### Session (\d{4}-\d{2}-\d{2})(?: · (.+))?\s*$/gm;
  for (const match of progress.matchAll(pattern)) {
    candidates.push({
      match,
      date: match[1],
      sessionId: match[2] ? match[2].trim() : null,
    });
  }

  if (sessionId) {
    const exact = candidates.filter((candidate) => candidate.sessionId === sessionId).at(-1);
    if (exact) return sessionBlockAt(progress, exact.match);
  }

  const dateStr = date.toISOString().split("T")[0];
  const legacy = candidates.filter((candidate) => candidate.date === dateStr && candidate.sessionId === null).at(-1);
  return legacy ? sessionBlockAt(progress, legacy.match) : null;
}

function canonicalSessionState(projectDir) {
  const latestOpenSession = findLatestOpenSession(projectDir, { ledger: "local" });
  const states = new Map();
  for (const record of readSessionEvidence(projectDir, { ledger: "local" })) {
    const payload = record.payload || {};
    const sessionId = payload.session_id;
    if (!sessionId) continue;
    const state = states.get(sessionId) || { started: false, ended: false };
    if (payload.source_event_type === "session_started") state.started = true;
    if (payload.source_event_type === "session_ended") state.ended = true;
    states.set(sessionId, state);
  }
  return { latestOpenSession, states };
}

function pruneCanvasRefs(canvasDir, refsDir) {
  let files;
  try {
    files = fs.readdirSync(canvasDir).filter((file) => file.endsWith(".mmd"));
  } catch {
    return;
  }
  for (const file of files) {
    const canvasPath = path.join(canvasDir, file);
    let content;
    try {
      content = fs.readFileSync(canvasPath, "utf8");
    } catch {
      continue;
    }
    const nodeIds = [...content.matchAll(/^\s*%% node:(\S+)$/gm)].map((match) => match[1]);
    for (const nodeId of nodeIds) {
      try {
        fs.unlinkSync(path.join(refsDir, `${nodeId}.md`));
      } catch {
        // Already absent.
      }
    }
    try {
      fs.unlinkSync(canvasPath);
    } catch {
      // Already absent.
    }
  }
}

function parseLoadedInstincts(block) {
  const instincts = [];
  for (const line of block.split("\n")) {
    const match = line.match(/^- (inst-[^:]+):\s*(.+?)\s*\[confidence:\s*([\d.]+)\]/);
    if (match) {
      instincts.push({ id: match[1], pattern: match[2], confidence: parseFloat(match[3]) });
    }
  }
  return instincts;
}

function updateHealthTable(progress, loadedInstincts) {
  const healthTable = {};
  const healthMatch = progress.match(/## instinct-health\n\n\|[^\n]+\n\|[-| ]+\n([\s\S]*?)(?=\n## |\n*$)/);
  if (healthMatch) {
    const rows = healthMatch[1].trim().split("\n").filter((row) => row.startsWith("|"));
    for (const row of rows) {
      const cols = row.split("|").map((column) => column.trim()).filter(Boolean);
      if (cols.length >= 9) {
        healthTable[cols[0]] = {
          pattern: cols[1],
          injections: parseInt(cols[2], 10) || 0,
          applied: parseInt(cols[3], 10) || 0,
          completions: parseInt(cols[4], 10) || 0,
          fallbacks: parseInt(cols[5], 10) || 0,
          status: cols[8] || "active",
        };
      }
    }
  }

  for (const instinct of loadedInstincts) {
    if (!healthTable[instinct.id]) {
      healthTable[instinct.id] = {
        pattern: instinct.pattern,
        injections: 0,
        applied: 0,
        completions: 0,
        fallbacks: 0,
        status: "active",
      };
    }
    healthTable[instinct.id].injections += 1;
  }

  let table = "## instinct-health\n\n";
  table += "| ID | Pattern | Injections | Applied | Completions | Fallbacks | Applied Rate | Outcome Rate | Status |\n";
  table += "|----|---------|------------|---------|-------------|-----------|-------------|-------------|--------|\n";
  for (const [id, health] of Object.entries(healthTable)) {
    const appliedRate = health.injections > 0 ? (health.applied / health.injections).toFixed(2) : "0.00";
    const outcomeRate = health.applied > 0 ? (health.completions / health.applied).toFixed(2) : "—";
    if (health.injections >= 30 && parseFloat(appliedRate) < 0.2) health.status = "dormant";
    else if (health.status === "dormant" && parseFloat(appliedRate) >= 0.2) health.status = "active";
    table += `| ${id} | ${health.pattern} | ${health.injections} | ${health.applied} | ${health.completions} | ${health.fallbacks} | ${appliedRate} | ${outcomeRate} | ${health.status} |\n`;
  }
  return table;
}

// A Stop retry (stop_hook_active) must not re-block, or a broken stream
// pins the session in an unkillable stop loop — degrade to a loud warning.
function failClosed(error, stopHookActive = false) {
  if (stopHookActive) {
    return {
      exitCode: 0,
      stderr: `[SESSION EVIDENCE] FAIL-CLOSED: ${error.message}; stop already blocked once — continuing without a session end record.\n`,
      stdout: JSON.stringify({
        continue: true,
        systemMessage: `Session evidence failed (${error.message}); session end not recorded — repair the evidence stream.`,
      }) + "\n",
    };
  }
  return {
    exitCode: 2,
    stderr: `[SESSION EVIDENCE] FAIL-CLOSED: ${error.message}\n`,
    stdout: JSON.stringify({ continue: false, stopReason: "append-only session evidence failed" }) + "\n",
  };
}

function noFabricatedEnd(reason) {
  return {
    exitCode: 0,
    stderr: `[SESSION EVIDENCE] ${reason}; session end not fabricated.\n`,
    stdout: JSON.stringify({ continue: true }) + "\n",
  };
}

function run(input, env = process.env, clock = () => new Date()) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) return { exitCode: 0 };

  const projectDir = env.CLAUDE_PROJECT_DIR || process.cwd();
  const progressFile = path.join(projectDir, "progress.md");
  const projectionFile = path.join(projectDir, ".nomark", "sessions", "projection.md");
  const observationsDir = path.join(projectDir, ".nomark", "observations");
  const hookInput = parseHookInput(input);
  const requestedSessionId = hookInput.session_id || env.CLAUDE_SESSION_ID || null;
  const stopHookActive = hookInput.stop_hook_active === true;

  let canonical;
  try {
    canonical = canonicalSessionState(projectDir);
  } catch (error) {
    return failClosed(error, stopHookActive);
  }

  const sessionId = requestedSessionId || canonical.latestOpenSession;
  if (!sessionId) return noFabricatedEnd("no canonical open session exists");
  const state = canonical.states.get(sessionId);
  if (!state || !state.started) return noFabricatedEnd(`canonical start event is absent for ${sessionId}`);

  let progress = "";
  let progressExists = true;
  try {
    progress = fs.readFileSync(progressFile, "utf8");
  } catch {
    progressExists = false;
  }

  const outcome = determineOutcome(progress, currentBranch(projectDir));
  const requestedEnd = clock().toISOString();
  let evidence;
  try {
    evidence = appendSessionEvidence(projectDir, {
      event_type: "session_ended",
      session_id: sessionId,
      ts: requestedEnd,
      payload: {
        outcome: outcome.outcome,
        done: outcome.done,
        total: outcome.total,
        blocked: outcome.blocked,
        scope: outcome.scope,
        progress_projection_available: progressExists,
      },
    }, { ledger: "local" });
  } catch (error) {
    return failClosed(error, stopHookActive);
  }

  const endTimestamp = evidence.record.ts;
  if (!progressExists) {
    const summary = `Session ${sessionId} ended in canonical evidence at ${endTimestamp}; progress.md not present.`;
    return { exitCode: 0, stdout: JSON.stringify({ continue: true, systemMessage: summary }) + "\n" };
  }

  let projectionText = "";
  try {
    projectionText = fs.readFileSync(projectionFile, "utf8");
  } catch {
    projectionText = "";
  }
  const projection = findSessionProjection(projectionText, sessionId, new Date(endTimestamp));
  if (!projection) {
    const summary = `Session ${sessionId} ended in canonical evidence; no projection was fabricated.`;
    return { exitCode: 0, stdout: JSON.stringify({ continue: true, systemMessage: summary }) + "\n" };
  }
  if (projection.ended) return { exitCode: 0, stdout: JSON.stringify({ continue: true }) + "\n" };

  if (outcome.done === outcome.total && outcome.total > 0) {
    pruneCanvasRefs(path.join(projectDir, ".nomark", "canvas"), path.join(projectDir, ".nomark", "refs"));
  }

  const loadedInstincts = parseLoadedInstincts(projection.block);
  let endBlock = `**End:** ${endTimestamp}\n`;
  endBlock += `**Outcome:** ${outcome.outcome}\n`;
  endBlock += `**Stories:** ${outcome.done}/${outcome.total} (${outcome.blocked} blocked)\n`;
  endBlock += `**Scope:** ${outcome.scope}\n`;
  endBlock += `**Evidence:** ${evidence.record.stream_id}:${evidence.record.seq}\n`;
  if (loadedInstincts.length > 0) {
    endBlock += "**Instinct application:**\n";
    endBlock += "| ID | Pattern | Injected | Applied | Completion | Fallback |\n";
    endBlock += "|----|---------|----------|---------|------------|----------|\n";
    for (const instinct of loadedInstincts) {
      endBlock += `| ${instinct.id} | ${instinct.pattern} | yes | — | ${outcome.outcome} | — |\n`;
    }
  }

  const insertPoint = projection.index + projection.block.replace(/\s+$/, "").length;
  let updated = projectionText.slice(0, insertPoint) + "\n" + endBlock + projectionText.slice(insertPoint);
  const healthTable = updateHealthTable(updated, loadedInstincts);
  const healthHeader = "## instinct-health";
  const healthStart = updated.indexOf(healthHeader);
  if (healthStart !== -1) {
    const afterHeader = updated.slice(healthStart + healthHeader.length);
    const nextSection = afterHeader.search(/\n## [^#]/);
    const healthEnd = nextSection === -1 ? updated.length : healthStart + healthHeader.length + nextSection;
    updated = updated.slice(0, healthStart) + healthTable + updated.slice(healthEnd);
  } else {
    updated += "\n\n" + healthTable;
  }

  if (updated.slice(0, projection.index) !== projectionText.slice(0, projection.index)) {
    return failClosed(new Error("projection append-only prefix changed"), stopHookActive);
  }

  try {
    fs.writeFileSync(projectionFile, updated);
    fs.mkdirSync(observationsDir, { recursive: true });
    const archiveFile = path.join(observationsDir, `${endTimestamp.split("T")[0]}.md`);
    fs.appendFileSync(archiveFile, `\n---\n${projection.block}\n${endBlock}\n`);
  } catch (error) {
    return failClosed(new Error(`canonical end recorded but projection write failed: ${error.message}`), stopHookActive);
  }

  return { exitCode: 0, stdout: JSON.stringify({ continue: true }) + "\n" };
}

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
} else {
  module.exports = {
    determineOutcome,
    findSessionProjection,
    HOOK_EVENTS,
    HOOK_ID,
    run,
  };
}
