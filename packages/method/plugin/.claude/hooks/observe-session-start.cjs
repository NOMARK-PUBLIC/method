#!/usr/bin/env node
/**
 * SessionStart hook: Observe — Session Start
 *
 * Session history is the append-only, signed NEP stream written by
 * session-evidence.cjs to the git-ignored local ledger
 * (.nomark/sessions/evidence/); publish-session-evidence.cjs re-seals it onto
 * the tracked canonical chain. progress.md is read for task scope only.
 *
 * Hook ID: observe-session-start
 */
const fs = require("fs");
const path = require("path");
const { createHash } = require("crypto");
const {
  appendSessionEvidence,
  sourceEventId,
} = require("./session-evidence.cjs");
const { currentBranch, scopeToBranch } = require("./progress-scope.cjs");

const HOOK_ID = "observe-session-start";
const HOOK_EVENTS = ["SessionStart"];
const MAX_OBS = 3;
const PROJECTION_NOTE = "> Projection only. Signed history: `.nomark/sessions/evidence/session-evidence.jsonl` (local), published to `.nomark/evidence/session-evidence.jsonl`.";
const NO_DECLARED_BRIEF = "no declared brief — launcher did not export NOMARK_BRIEF_PATH";
const NO_RELAY_FIELDS = "declared brief carries no relay fields";

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function parseFrontmatter(md) {
  const match = md.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
  const fm = {};
  for (const line of match[1].split("\n")) {
    const kv = line.match(/^([a-zA-Z_]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    let val = kv[2].trim();
    if (val.startsWith("[") && val.endsWith("]")) {
      val = val.slice(1, -1).split(",").map((item) => item.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    } else if (/^-?\d+(\.\d+)?$/.test(val)) {
      val = parseFloat(val);
    } else {
      val = val.replace(/^["']|["']$/g, "");
    }
    fm[key] = val;
  }
  return fm;
}

function rebuildIndexFromDisk(instinctsDir, indexFile) {
  const instincts = {};
  const stats = { pending: 0, proven: 0, promoted: 0, dormant: 0 };
  for (const dirName of ["pending", "proven", "promoted"]) {
    const dir = path.join(instinctsDir, dirName);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith(".md") || !file.startsWith("inst-")) continue;
      let content;
      try {
        content = fs.readFileSync(path.join(dir, file), "utf8");
      } catch {
        continue;
      }
      const fm = parseFrontmatter(content);
      if (!fm || !fm.id) continue;
      const status = dirName;
      instincts[fm.id] = {
        status,
        confidence: fm.confidence || 0,
        observations: fm.observations || 0,
        domain: fm.domain || "unknown",
        tags: Array.isArray(fm.tags) ? fm.tags : [],
        type: fm.type || "CAPTURE",
        source_session: fm.source_session || null,
        updated: fm.updated || fm.created || null,
      };
      stats[status] = (stats[status] || 0) + 1;
    }
  }
  const index = { instincts, stats, rebuilt_at: new Date().toISOString() };
  try {
    fs.mkdirSync(instinctsDir, { recursive: true });
    fs.writeFileSync(indexFile, JSON.stringify(index, null, 2) + "\n");
  } catch {
    // The observation remains valid even if the regenerable index cannot persist.
  }
  return index;
}

// The relay lineage a successor was spawned with, resolved for the signed
// `session_started` payload (a CHARTER II.7 data-structure decision: three
// string fields, no new source event type).
//
// `NOMARK_BRIEF_PATH` is a launcher contract, not a producer, and today it is
// a manual one. The relay successor spawn is retired (scripts/wave-spawn.cjs).
// The one registered `claude -p` launcher is design-greenfield-trigger.cjs
// (claude-harness/hooks/dispatch-registry.json), and the brief it exports at
// design-greenfield-trigger.cjs:166 is a greenfield brief with no relay leg.
// So no wired path hands a relay brief to a successor: reaching this stamp
// means the lead exporting, by hand, the path scripts/relay-brief-writer.cjs
// prints, before the successor's SessionStart, and recording that hop in
// progress.md. The contract is stated in docs/reference/session-protocols.md
// and in the relay skill. An unset variable is therefore an Unknown naming the
// missing export, and a brief without relay fields says exactly that — neither
// is the claim that this session had no predecessor.
//
// predecessor_session_id and brief_id are stamped only when both resolve as
// non-empty strings. A number, float or Date reaching here means the brief is
// malformed, and it is dropped rather than handed to canonicalize(), which
// throws on both — a malformed brief must not fail-close a session start.
// Every rejection renders as a named absence in `predecessor_source` that says
// which field failed and how, never as a silent omission. brief_hash is
// derived from bytes already read, so it has no absence to name.
function rejectReason(value) {
  if (value === undefined || value === null) return "absent";
  if (typeof value !== "string") return `not a string (${typeof value})`;
  return value.trim() === "" ? "empty" : null;
}

function predecessorStamp(projectDir, env) {
  const declared = env.NOMARK_BRIEF_PATH;
  if (!declared) return { predecessor_source: NO_DECLARED_BRIEF };
  const briefPath = path.isAbsolute(declared) ? declared : path.join(projectDir, declared);
  let raw;
  try {
    raw = fs.readFileSync(briefPath, "utf8");
  } catch {
    return { predecessor_source: "declared brief unreadable" };
  }
  let brief;
  try {
    brief = JSON.parse(raw);
  } catch {
    return { predecessor_source: "declared brief unparseable" };
  }
  const parentSession = brief?.relay?.parent_session;
  if (parentSession === undefined || parentSession === null) return { predecessor_source: NO_RELAY_FIELDS };
  const stamp = {
    predecessor_session_id: parentSession,
    brief_id: brief?.id,
    brief_hash: createHash("sha256").update(raw).digest("hex"),
  };
  const rejected = ["predecessor_session_id", "brief_id"]
    .map((key) => ({ key, reason: rejectReason(stamp[key]) }))
    .filter((entry) => entry.reason !== null)
    .map((entry) => `${entry.key} ${entry.reason}`);
  if (rejected.length > 0) return { predecessor_source: `declared brief not stamped: ${rejected.join("; ")}` };
  return { ...stamp, predecessor_source: "declared brief" };
}

function run(input, env = process.env, clock = () => new Date()) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) return { exitCode: 0 };

  const projectDir = env.CLAUDE_PROJECT_DIR || process.cwd();
  const instinctsDir = path.join(projectDir, "tasks", "instincts");
  const indexFile = path.join(instinctsDir, "index.json");
  const progressFile = path.join(projectDir, "progress.md");
  const projectionFile = path.join(projectDir, ".nomark", "sessions", "projection.md");
  const hookInput = parseHookInput(input);
  const now = clock().toISOString();
  const sessionId = hookInput.session_id
    || env.CLAUDE_SESSION_ID
    || `local-${sourceEventId("session_started", `${path.resolve(projectDir)}:${now}`).slice(0, 24)}`;

  let index = readJson(indexFile);
  if (!index || !index.instincts) index = rebuildIndexFromDisk(instinctsDir, indexFile);
  if (!index || !index.instincts) index = { instincts: {}, stats: {} };

  let progress = "";
  let progressExists = true;
  try {
    progress = fs.readFileSync(progressFile, "utf8");
  } catch {
    progressExists = false;
  }

  const counts = { pending: 0, proven: 0, promoted: 0, dormant: 0 };
  const loaded = [];
  for (const [id, instinct] of Object.entries(index.instincts)) {
    const status = instinct.status || "pending";
    counts[status] = (counts[status] || 0) + 1;
    if ((instinct.confidence || 0) >= 0.3 && status !== "dormant") {
      loaded.push({
        id,
        pattern: instinct.domain || "unknown",
        confidence: instinct.confidence,
        tags: instinct.tags || [],
      });
    }
  }
  const total = Object.keys(index.instincts).length;
  const scoped = scopeToBranch(progress, currentBranch(projectDir));
  const currentSection = scoped.text;
  const featureIdMatch = currentSection.match(/\b(F-\d+|EP-\d+)\b/);
  const featureId = featureIdMatch ? featureIdMatch[1] : "unknown";
  const storyCount = (currentSection.match(/###\s+(?:STORY|US)-[A-Za-z0-9-]*\d+/gi) || []).length;
  const trivialCount = (currentSection.match(/\[scope:\s*trivial\]|\*\*Scope:\*\*\s*trivial/gi) || []).length;
  const moderateCount = (currentSection.match(/\[scope:\s*moderate\]|\*\*Scope:\*\*\s*moderate/gi) || []).length;
  const complexCount = (currentSection.match(/\[scope:\s*complex\]|\*\*Scope:\*\*\s*complex/gi) || []).length;

  let evidence;
  try {
    evidence = appendSessionEvidence(projectDir, {
      event_type: "session_started",
      session_id: sessionId,
      ts: now,
      payload: {
        feature_id: featureId,
        story_count: storyCount,
        scope_counts: { trivial: trivialCount, moderate: moderateCount, complex: complexCount },
        scope: scoped.kind,
        instinct_counts: counts,
        loaded_instinct_ids: loaded.map((instinct) => instinct.id),
        progress_projection_available: progressExists,
        ...predecessorStamp(projectDir, env),
      },
    }, { ledger: "local" });
  } catch (error) {
    return {
      exitCode: 2,
      stderr: `[SESSION EVIDENCE] FAIL-CLOSED: ${error.message}\n`,
      stdout: JSON.stringify({ continue: false, stopReason: "append-only session evidence failed" }) + "\n",
    };
  }

  if (progressExists && evidence.status === "appended") {
    const dateStr = now.split("T")[0];
    let observation = `\n### Session ${dateStr} · ${sessionId}\n\n`;
    observation += `**Start:** ${now}\n`;
    observation += `**Evidence:** ${evidence.record.stream_id}:${evidence.record.seq}\n`;
    observation += `**Available instincts:** ${total} (proven: ${counts.proven}, pending: ${counts.pending}, promoted: ${counts.promoted}, dormant: ${counts.dormant})\n`;
    observation += `**Task scope:** ${featureId} — ${storyCount} stories (${trivialCount}/${moderateCount}/${complexCount})\n`;
    observation += `**Instincts loaded:**\n`;
    for (const instinct of loaded) {
      observation += `- ${instinct.id}: ${instinct.tags.slice(0, 3).join(", ")} [confidence: ${instinct.confidence}]\n`;
    }
    if (loaded.length === 0) observation += `- (none above threshold)\n`;
    let projection = "";
    try {
      projection = fs.readFileSync(projectionFile, "utf8");
    } catch {
      fs.mkdirSync(path.dirname(projectionFile), { recursive: true });
    }
    writeProjection(projectionFile, projection, observation);
  }

  const summary = `## Observe — Session Start\n\n`
    + `Session: ${sessionId}\n`
    + `Signed evidence: ${evidence.record.stream_id}:${evidence.record.seq} (${evidence.status})\n`
    + `Instincts: ${total} total (${counts.proven} proven, ${counts.pending} pending, ${counts.promoted} promoted, ${counts.dormant} dormant)\n`
    + `Loaded ${loaded.length} instincts (confidence >= 0.3)\n`
    + `Task scope: ${storyCount} stories\n`
    + `progress.md: ${progressExists ? "read for task scope; projection in .nomark/sessions/projection.md" : "not present"}`;
  return { exitCode: 0, stdout: JSON.stringify({ continue: true, systemMessage: summary }) + "\n" };
}

function writeProjection(projectionFile, projection, observation) {
  const header = "## session-observations";
  if (projection.includes(header)) {
    const sectionStart = projection.indexOf(header);
    const bodyStart = sectionStart + header.length;
    const after = projection.slice(bodyStart);
    const nextSection = after.match(/\n## [^#]/);
    const bodyEnd = nextSection ? bodyStart + nextSection.index : projection.length;
    const body = projection.slice(bodyStart, bodyEnd);
    const capped = capObservations(body, observation, MAX_OBS);
    fs.writeFileSync(projectionFile, projection.slice(0, bodyStart) + "\n" + capped + projection.slice(bodyEnd));
    return;
  }
  fs.writeFileSync(projectionFile, `${projection}\n\n${header}\n\n${PROJECTION_NOTE}\n${observation}`);
}

function capObservations(sectionBody, newBlock, maxObs) {
  const marker = "\n### Session ";
  const markerIndex = sectionBody.indexOf(marker);
  let preamble = markerIndex === -1 ? sectionBody : sectionBody.slice(0, markerIndex);
  if (!preamble.includes(PROJECTION_NOTE)) preamble = `${preamble.trimEnd()}\n\n${PROJECTION_NOTE}`;
  const rest = markerIndex === -1 ? "" : sectionBody.slice(markerIndex + 1);
  const blocks = rest
    ? rest.split(/\n(?=### Session )/).map((block) => block.trim()).filter(Boolean)
    : [];
  const fresh = newBlock.trim();
  const header = fresh.split("\n", 1)[0];
  const unique = blocks.filter((block) => block.split("\n", 1)[0] !== header);
  const kept = [...unique, fresh].slice(-maxObs);
  return `${preamble.trimEnd()}\n\n${kept.join("\n\n")}\n`;
}

function parseHookInput(input) {
  if (!input || !input.trim()) return {};
  try {
    const parsed = JSON.parse(input);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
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
  module.exports = { capObservations, HOOK_EVENTS, HOOK_ID, MAX_OBS, predecessorStamp, run };
}
