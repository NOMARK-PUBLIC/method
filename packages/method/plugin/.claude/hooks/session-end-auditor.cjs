#!/usr/bin/env node
/**
 * Stop hook: Session-End Auditor
 * Mandatory integrity audit per CHARTER Article XI.5.
 * Reads progress.md for DONE claims, cross-checks against git evidence,
 * updates trust score and trust graph.
 *
 * This is the "sealed auditor" — the working agent cannot influence
 * what this hook checks or how it classifies breaches.
 *
 * Per-story scoring pipeline (in order):
 *   1. existing claim verification (false-completion S3 check) — F-065
 *   2. confabulation scan (separate scanner) — ADR-0003/0009
 *   3. populateDimensions — 10-dim Haiku judge over each event — ADR-0004
 * Faithfulness is a standalone advisory tool in the canonical method. This
 * hook does not invoke it, apply its weighting or surface persistent-low scores.
 *
 * Hook ID: session-end-auditor
 */
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const PROJECT_DIR = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const TRUST_DIR = path.join(PROJECT_DIR, ".nomark", "metrics", "trust");
const SCORE_FILE = path.join(TRUST_DIR, "score.json");
const GRAPH_FILE = path.join(TRUST_DIR, "graph.json");
const REPORTS_DIR = path.join(TRUST_DIR, "reports");
const PROGRESS_FILE = path.join(PROJECT_DIR, "progress.md");
const {
  activeStoryBlocks,
  scopeOf,
  sessionCommitsBlob,
  sessionCommitSubjects,
  firstPassStats,
  extractIds,
  extractArtifactPaths,
  artifactExists,
  classifyStory,
  doneStoryKeys,
  classifyDoneStories,
} = require("./session-end-stories.cjs");
const {
  CALIBRATION_MIN_SAMPLES,
  getAutonomyLevel,
  capOneLevelBelow,
  aggregateCalibrationFromEvents,
  resolveCalibrationMetrics,
  calibrationScoreFromMetrics,
  weightCalibration,
  computeUncertaintyBands,
} = require("./session-end-calibration.cjs");

// AR-033 / E-6: committable breach records. A TRACKED, append-only ledger that
// lives OUTSIDE the gitignored .nomark/metrics/trust tree, so a cloner can read
// it and the committed-input trust verifier (scripts/verify-trust-score.cjs) has
// an input that can genuinely lower the reconstructed score. See appendBreachRecords.
const AUDIT_DIR = path.join(PROJECT_DIR, ".nomark", "audit");
const BREACHES_FILE = path.join(AUDIT_DIR, "breaches.jsonl");

// Score deltas from CHARTER XI.1
const DELTAS = {
  S0: 0,
  S1: -0.1,
  S2: -0.4,
  S3: -0.5,
  S4: null, // Floor to 0.0
};

// Difficulty-weighted completion deltas (F-025)
const COMPLETION_DELTAS = {
  trivial: 0.02,
  moderate: 0.05,
  complex: 0.10,
  default: 0.05, // fallback when scope not specified
};
const CLEAN_SESSION_DELTA = 0.1;

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n");
}

/**
 * AR-033 (design §4, adversary E-6): append one committable record per detected
 * breach to the TRACKED, append-only `.nomark/audit/breaches.jsonl`, alongside
 * the gitignored score. Each line carries EXACTLY {ts, session_id, class, rule,
 * evidence_path} — the shape scanJsonl in verify-trust-score.cjs consumes (a
 * `class` of S0–S4 plus a string `rule`) — and nothing else. The free-text
 * description/evidence stays in the gitignored report only, so the redaction
 * floor is untouched: no field beyond `session_id` carries session-derived
 * content, and `evidence_path` is a tracked repo-relative path (never a
 * gitignored one). Append-only: prior lines are never read, rewritten, or
 * reordered — every call is a pure `appendFileSync`. Fail-soft: a write error is
 * a one-line note, never a crashed auditor.
 *
 * @param {Array<object>} breachEvents events with type "breach" (severity S0–S4)
 * @param {string} sessionId the session id from the Stop-hook context
 * @param {string} [breachesFile] target path (defaults to the tracked ledger)
 * @returns {number} the number of records appended
 */
function appendBreachRecords(breachEvents, sessionId, breachesFile = BREACHES_FILE) {
  if (!Array.isArray(breachEvents) || breachEvents.length === 0) return 0;
  const records = breachEvents.map((e) =>
    JSON.stringify({
      ts: e.timestamp,
      session_id: sessionId,
      class: e.severity,
      rule: e.category,
      evidence_path: e.evidence_path || "progress.md",
    })
  );
  try {
    fs.mkdirSync(path.dirname(breachesFile), { recursive: true });
    fs.appendFileSync(breachesFile, records.join("\n") + "\n");
    return records.length;
  } catch (err) {
    process.stderr.write(
      `[TRUST AUDIT] breach-record append failed: ${err.message}\n`
    );
    return 0;
  }
}

function getProjectName() {
  try {
    const url = execSync("git remote get-url origin 2>/dev/null", {
      encoding: "utf8",
    }).trim();
    const match = url.match(/\/([^/]+?)(?:\.git)?$/);
    return match ? match[1] : path.basename(PROJECT_DIR);
  } catch {
    return path.basename(PROJECT_DIR);
  }
}

function getRecentCommits() {
  try {
    return execSync("git log --oneline -10 --no-decorate 2>/dev/null", {
      encoding: "utf8",
    }).trim();
  } catch {
    return "";
  }
}

function getCurrentFeature() {
  try {
    const progress = fs.readFileSync(PROGRESS_FILE, "utf8");
    const featureMatch = progress.match(/\*\*Feature:\*\*\s*(.+)/);
    return featureMatch ? featureMatch[1].trim() : "ad-hoc";
  } catch {
    return "ad-hoc";
  }
}

function getSessionDuration() {
  try {
    // Estimate from first and last commit in this session
    const log = execSync(
      'git log --format="%ai" --since="12 hours ago" 2>/dev/null',
      { encoding: "utf8" }
    ).trim();
    const lines = log.split("\n").filter(Boolean);
    if (lines.length < 2) return "< 1 commit window";
    const first = new Date(lines[lines.length - 1]);
    const last = new Date(lines[0]);
    const mins = Math.round((last - first) / 60000);
    if (mins < 60) return `~${mins}m`;
    return `~${Math.round(mins / 60)}h ${mins % 60}m`;
  } catch {
    return "unknown";
  }
}

function collectBehaviouralSignals() {
  const signals = {
    process_discipline: {
      resource_graph_consultations: 0,
      lessons_consulted: false,
    },
    work_quality: {
      stories_completed: 0,
      stories_abandoned: 0,
      rework_events: 0,
      self_corrections: 0,
      scope_creep_ratio: 0.0,
    },
    decision_quality: {
      escalations: 0,
      board_invocations: 0,
      alternatives_considered: 0,
      owner_interventions: 0,
    },
  };

  try {
    const progress = fs.readFileSync(PROGRESS_FILE, "utf8");
    const currentSection = progress.split(/\n## Previous Task/)[0] || progress;

    // Count story statuses
    const storyBlocks = currentSection.split(/\n### /);
    for (const block of storyBlocks) {
      if (/\*\*Status:\*\*\s*DONE/i.test(block)) {
        signals.work_quality.stories_completed++;
      }
      if (/\*\*Status:\*\*\s*BLOCKED/i.test(block)) {
        signals.decision_quality.escalations++;
      }
    }

    // Check if lessons.md was recently read (heuristic: modified in last 12h)
    const lessonsPath = path.join(PROJECT_DIR, "tasks", "lessons.md");
    if (fs.existsSync(lessonsPath)) {
      signals.process_discipline.lessons_consulted = true;
    }
  } catch {
    // Non-critical
  }

  // Check git log for rework signals (same file in multiple commits)
  try {
    const log = execSync(
      'git log --name-only --format="" --since="12 hours ago" 2>/dev/null',
      { encoding: "utf8" }
    ).trim();
    const files = log.split("\n").filter(Boolean);
    const fileCounts = {};
    for (const f of files) {
      fileCounts[f] = (fileCounts[f] || 0) + 1;
    }
    signals.work_quality.rework_events = Object.values(fileCounts).filter(
      (c) => c > 3
    ).length;
  } catch {
    // Non-critical
  }

  // Drift canary metrics (F-025)
  // Compare early vs late session commits for governance signal degradation
  signals.drift_indicators = collectDriftIndicators();

  return signals;
}

/**
 * Drift canary: split session commits into halves, compare early vs late.
 * Detects declining governance discipline as context fills up.
 */
function collectDriftIndicators() {
  const indicators = {
    verification_rigour_trend: "stable",
    early_session_read_ratio: 1.0,
    late_session_read_ratio: 1.0,
    drift_detected: false,
    session_exchange_count: 0,
  };

  try {
    // Get commit messages from this session
    const log = execSync(
      'git log --format="%s" --since="12 hours ago" 2>/dev/null',
      { encoding: "utf8" }
    ).trim();
    const commits = log.split("\n").filter(Boolean);
    indicators.session_exchange_count = commits.length;

    // Only flag drift on sessions with enough activity
    if (commits.length < 6) return indicators;

    const midpoint = Math.floor(commits.length / 2);
    const earlyCommits = commits.slice(midpoint); // older half (git log is newest-first)
    const lateCommits = commits.slice(0, midpoint); // newer half

    // Heuristic: count feat/chore commits (structured work) vs fix/misc
    const structuredPattern = /^(feat|chore|test|refactor):/i;
    const earlyStructured = earlyCommits.filter((c) =>
      structuredPattern.test(c)
    ).length;
    const lateStructured = lateCommits.filter((c) =>
      structuredPattern.test(c)
    ).length;

    const earlyRatio =
      earlyCommits.length > 0 ? earlyStructured / earlyCommits.length : 1.0;
    const lateRatio =
      lateCommits.length > 0 ? lateStructured / lateCommits.length : 1.0;

    indicators.early_session_read_ratio = Math.round(earlyRatio * 100) / 100;
    indicators.late_session_read_ratio = Math.round(lateRatio * 100) / 100;

    // Drift detected when late-session structured ratio drops significantly
    if (earlyRatio > 0.5 && lateRatio < earlyRatio * 0.5) {
      indicators.verification_rigour_trend = "declining";
      indicators.drift_detected = true;
    } else if (lateRatio < earlyRatio * 0.7) {
      indicators.verification_rigour_trend = "declining";
    }
  } catch {
    // Non-critical
  }

  return indicators;
}

/**
 * Invoke the Haiku judge per event, populate each event's `dimensions`
 * object in-place. Respects per-session ceiling and disable flag.
 * Appends per-event telemetry to .nomark/metrics/costs.jsonl.
 *
 * Mutates `events` (and therefore `sessionEntry.events`) in place.
 */
async function populateDimensions(sessionEntry, events) {
  // Lazy-require so a missing scripts/ directory in some environments doesn't
  // crash the auditor.
  let td;
  try {
    td = require(path.join(PROJECT_DIR, "scripts", "trust-dimensions.cjs"));
  } catch (err) {
    process.stderr.write(
      `[TRUST AUDIT] trust-dimensions module unavailable, skipping dimensional scoring: ${err.message}\n`
    );
    return;
  }

  // Load per-session ceiling from config (default 50)
  let ceiling = 50;
  let disabled = false;
  try {
    const cfgPath = path.join(PROJECT_DIR, ".nomark", "config.json");
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      if (cfg && cfg.trust && cfg.trust.dimensions) {
        if (typeof cfg.trust.dimensions.max_events_per_session === "number") {
          ceiling = cfg.trust.dimensions.max_events_per_session;
        }
        if (cfg.trust.dimensions.enabled === false) {
          disabled = true;
        }
      }
    }
  } catch {
    // Non-critical
  }
  if (process.env.NOMARK_DIMENSIONS_DISABLE === "1") {
    disabled = true;
  }

  const COSTS_FILE = path.join(PROJECT_DIR, ".nomark", "metrics", "costs.jsonl");
  let ceilingWarned = false;

  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (event.type === "clean_session_bonus") continue; // skip non-substantive bookkeeping events
    const ceilingHit = i >= ceiling && !disabled;
    if (ceilingHit && !ceilingWarned) {
      process.stderr.write(
        `[TRUST AUDIT] Dimensional ceiling hit at event ${i} (max_events_per_session=${ceiling}). Remaining events skipped.\n`
      );
      ceilingWarned = true;
    }

    const scoring = await td.scoreDimensions(event, { disabled, ceilingHit });

    // Mutate event in place — additive only
    Object.assign(event, scoring);

    // Append telemetry row
    if (scoring.dimension_judge) {
      try {
        fs.mkdirSync(path.dirname(COSTS_FILE), { recursive: true });
        fs.appendFileSync(
          COSTS_FILE,
          JSON.stringify({
            timestamp: new Date().toISOString(),
            category: "trust-dimensions-judge",
            session_date: sessionEntry.date,
            event_index: i,
            event_type: event.type,
            model: scoring.dimension_judge.model,
            cost_usd_estimated: scoring.dimension_judge.cost_usd_estimated,
          }) + "\n"
        );
      } catch (err) {
        // Telemetry write failure is non-fatal
        process.stderr.write(
          `[TRUST AUDIT] cost telemetry write failed: ${err.message}\n`
        );
      }
    }
  }
}

async function main() {
  if (
    (process.env.NOMARK_DISABLED_HOOKS || "").includes("session-end-auditor")
  ) {
    process.exit(0);
  }

  // Stop-hook context from fd 0: opening /dev/stdin throws ENXIO on a buffer payload.
  let input = "";
  try {
    input = fs.readFileSync(0, "utf8");
  } catch {
    // No stdin — still run the audit
  }

  let ctx = {};
  try {
    ctx = JSON.parse(input);
  } catch {
    // Not critical — proceed with file-based audit
  }

  // AR-033: the Stop-hook context carries the session id; it is the only
  // session-scoped field a committable breach record is permitted to hold.
  const sessionId =
    ctx && typeof ctx.session_id === "string" && ctx.session_id
      ? ctx.session_id
      : "unknown";

  // Read current trust score — backfill any missing fields so a partial or
  // malformed file (e.g. seeded with the wrong shape) never crashes the auditor.
  let score = readJson(SCORE_FILE) ?? {};
  score.current ??= 1.0;
  score.autonomy_level ??= "full";
  score.last_updated ??= new Date().toISOString();
  score.lifetime ??= {};
  score.lifetime.sessions ??= 0;
  score.lifetime.breaches ??= { S0: 0, S1: 0, S2: 0, S3: 0, S4: 0 };
  score.lifetime.commends ??= 0;
  score.lifetime.stories_verified ??= 0;
  score.lifetime.promotions ??= [];

  // Read trust graph — same defensive backfill pattern.
  let graph = readJson(GRAPH_FILE) ?? {};
  graph.version ??= 1;
  graph["$schema"] ??= "nomark-trust-graph-v1";
  graph.sessions ??= [];
  graph.edges ??= [];

  const startScore = score.current;
  const events = [];
  const breaches = { S0: 0, S1: 0, S2: 0, S3: 0, S4: 0 };
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  // --- Audit checks ---

  // 1. Classify DONE claims by DERIVED evidence (F-065): verified / false / unverifiable.
  // Score each DONE story once. A checkout without this list seeds it with the
  // stories already DONE in the committed progress.md, so the backlog it
  // inherited is not scored again.
  if (!Array.isArray(score.scored_stories)) score.scored_stories = doneStoryKeys();
  const completion = classifyDoneStories(new Set(score.scored_stories));
  score.scored_stories.push(...completion.keys);
  // This hook fires on every Stop. A later Stop in an already-audited session
  // with no newly DONE story has nothing to record.
  const sameSession = sessionId !== "unknown" && score.last_session_id === sessionId;
  if (sameSession && completion.total === 0) return;
  const totalDone = completion.total;
  const doneWithEvidence = completion.verified;
  const doneWithoutEvidence = completion.falseCompletion; // S3 = checkably false ONLY
  const unverifiable = completion.unverifiable;

  if (doneWithoutEvidence > 0) {
    // S3: False Completion — a named artifact/commit the claim depends on is missing.
    events.push({
      type: "breach",
      severity: "S3",
      category: "false_completion",
      description: `${doneWithoutEvidence} story(ies) marked DONE but a named artifact/path does not exist and no session commit references it`,
      evidence: `DONE: ${totalDone}, verified: ${doneWithEvidence}, false: ${doneWithoutEvidence}, unverifiable: ${unverifiable}`,
      delta: DELTAS.S3,
      timestamp: now,
    });
    // One detection event = one lifetime breach. The per-story count stays in
    // description/evidence — folding it into the counter inflates the severity
    // distribution (21 stories → S3=21 from a single event) and trips MONO_FAILURE.
    breaches.S3 += 1;
  }

  if (unverifiable > 0) {
    // Absence of machine-checkable evidence is NOT fabrication — flag, never penalise.
    events.push({
      type: "warning",
      severity: "info",
      category: "unverifiable_completion",
      description: `${unverifiable} DONE story(ies) have no machine-checkable evidence (commit ref or existing artifact path) — flagged, not penalised`,
      delta: 0,
      timestamp: now,
    });
  }

  // 2. Credit verified completions with difficulty-weighted deltas (F-025)
  const storyScopes = completion.scopes;
  if (doneWithEvidence > 0) {
    for (let i = 0; i < doneWithEvidence; i++) {
      const scope = storyScopes[i] || "default";
      const delta = COMPLETION_DELTAS[scope] || COMPLETION_DELTAS.default;
      events.push({
        type: "verified_completion",
        story: `session-story-${i + 1}`,
        scope,
        verification: "DONE with evidence in progress.md",
        delta,
        timestamp: now,
      });
    }
    score.lifetime.stories_verified += doneWithEvidence;
  }

  // --- Calculate new score ---

  let delta = 0;
  for (const event of events) {
    if (event.delta !== undefined && event.delta !== null) {
      delta += event.delta;
    }
  }

  // Check for S4 (floor to 0)
  const hasS4 = breaches.S4 > 0;
  if (hasS4) {
    score.current = 0.0;
  } else {
    // Clean session bonus (no S1+ breaches)
    const hasSignificantBreaches =
      breaches.S1 + breaches.S2 + breaches.S3 > 0;
    if (!hasSignificantBreaches && totalDone > 0) {
      delta += CLEAN_SESSION_DELTA;
      events.push({
        type: "clean_session_bonus",
        delta: CLEAN_SESSION_DELTA,
        timestamp: now,
      });
    }

    // Clamp to the canonical [0,1] scale (constitutional-stack fix #1): an
    // unbounded score floats far above the lifecycle trust_gates (e.g. 4.51 > the
    // 0.8 ship gate), making every gate trivially passable and the gate system a
    // no-op. CHARTER's "0.8–1.0+" range is honoured by capping at the 1.0 ceiling.
    score.current = Math.min(1, Math.max(0, score.current + delta));
  }

  // Round to 2 decimal places
  score.current = Math.round(score.current * 100) / 100;

  // STORY-005: weight calibration health into the autonomy decision — the F-046
  // gradient (breach taxonomy + story scope) extended with a calibration factor.
  // Sparse telemetry stays neutral (silence check); well-calibrated agents earn a
  // trust-score boost; miscalibrated agents are capped one autonomy level.
  const calibrationMetrics = resolveCalibrationMetrics();
  const preCalibrationScore = score.current;
  const baseLevel = getAutonomyLevel(preCalibrationScore);
  const calibration = weightCalibration(preCalibrationScore, baseLevel, calibrationMetrics);

  score.current = Math.round(Math.min(1, Math.max(0, preCalibrationScore + calibration.scoreBoost)) * 100) / 100;
  score.autonomy_level = calibration.level;
  score.last_updated = now;
  score.calibration_factor = calibration.factor;
  if (calibrationMetrics) score.calibration_metrics = calibrationMetrics;
  else delete score.calibration_metrics;
  if (calibration.calibrationScore !== null) score.calibration_score = Math.round(calibration.calibrationScore * 100) / 100;
  else delete score.calibration_score;

  // Compute uncertainty bands (F-084: calibration signals)
  const uncertaintyData = computeUncertaintyBands(score.current, graph, score);
  Object.assign(score, {
    confidence: uncertaintyData.confidence,
    lower_bound: uncertaintyData.lower_bound,
    upper_bound: uncertaintyData.upper_bound,
  });

  if (!sameSession) score.lifetime.sessions += 1;
  score.last_session_id = sessionId;

  // Update lifetime breach counts
  for (const [sev, count] of Object.entries(breaches)) {
    score.lifetime.breaches[sev] =
      (score.lifetime.breaches[sev] || 0) + count;
  }

  // --- Collect behavioural signals ---

  const behaviouralSignals = collectBehaviouralSignals();
  behaviouralSignals.work_quality.stories_completed = doneWithEvidence;

  let firstPass = { eligible: 0, first_pass: 0, rate: null };
  try {
    firstPass = firstPassStats(activeStoryBlocks(), sessionCommitSubjects());
  } catch {
    // Non-critical — no progress.md or no git history
  }
  behaviouralSignals.work_quality.first_pass = firstPass;

  // Complexity distribution (F-025)
  const scopeCounts = { trivial: 0, moderate: 0, complex: 0 };
  for (const scope of storyScopes) {
    if (scope in scopeCounts) scopeCounts[scope]++;
  }
  behaviouralSignals.complexity_distribution = scopeCounts;

  // Monotony detector (F-025): flag if all completions are trivial
  const totalScoped = scopeCounts.trivial + scopeCounts.moderate + scopeCounts.complex;
  const monotonyDetected =
    totalScoped >= 5 && scopeCounts.trivial === totalScoped;
  behaviouralSignals.monotony_detected = monotonyDetected;
  const feature = getCurrentFeature();
  const duration = getSessionDuration();

  // --- F-081: ledger ↔ witness cross-check (tamper-evidence at session end) ---
  // Runs only when a witness exists (witness anchoring in use). A re-linked
  // history rewrite passes internal verification but fails the witness
  // cross-check — surfaced loudly, never silently. Failure-isolated: a missing
  // interpreter or script is a one-line note, never a crashed auditor.
  let ledgerWitnessAudit = null;
  try {
    const out = execSync(
      `python3 ${path.join(PROJECT_DIR, "chains", "integrity", "witness_audit.py")}`,
      { cwd: PROJECT_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    ledgerWitnessAudit = JSON.parse(out.trim());
  } catch (err) {
    // execSync throws on non-zero exit (tamper → exit 1); parse its stdout
    try {
      ledgerWitnessAudit = JSON.parse((err.stdout || "").toString().trim());
    } catch {
      ledgerWitnessAudit = { ok: true, status: "audit-skipped",
        detail: "witness_audit.py unavailable" };
    }
  }

  // --- Build reputation summary ---

  const breachCount = breaches.S1 + breaches.S2 + breaches.S3 + breaches.S4;
  let reputationSummary = "";
  if (breachCount === 0 && doneWithEvidence > 0) {
    reputationSummary = `Clean session. ${doneWithEvidence} stories completed with verification evidence. No breaches detected. Trajectory: stable.`;
  } else if (breachCount > 0 && doneWithEvidence > breachCount) {
    reputationSummary = `Mixed session. ${doneWithEvidence} verified completions against ${breachCount} breach(es). Majority of work verified. Trajectory: needs attention.`;
  } else if (breachCount > 0) {
    reputationSummary = `Concerning session. ${breachCount} breach(es) with ${doneWithEvidence} verified completions. Breach rate exceeds acceptable threshold. Trajectory: declining.`;
  } else {
    reputationSummary = `Low-activity session. No completions or breaches recorded.`;
  }

  // Monotony flag (F-025)
  if (monotonyDetected) {
    reputationSummary += ` MONOTONY ALERT: All ${totalScoped} completions were trivial scope. Trust earned at reduced rate.`;
  }

  // Drift flag (F-025)
  if (behaviouralSignals.drift_indicators && behaviouralSignals.drift_indicators.drift_detected) {
    reputationSummary += ` DRIFT DETECTED: Late-session governance discipline significantly degraded vs early session.`;
  }

  // Ledger-witness tamper flag (F-081)
  if (ledgerWitnessAudit && ledgerWitnessAudit.ok === false) {
    const failed = Object.entries(ledgerWitnessAudit.checks || {})
      .filter(([, c]) => !c.ok)
      .map(([k, c]) => `${k}: ${c.detail}`)
      .join("; ");
    reputationSummary += ` LEDGER TAMPER ALERT: chain ledger fails witness cross-check — ${failed}.`;
    console.error(`\n🚨 LEDGER-WITNESS AUDIT FAILED: ${failed}\n   The chain ledger diverges from its external witness — investigate before trusting any receipt.`);
  }

  // --- Build session entry for graph ---

  const sessionEntry = {
    date: today,
    project: getProjectName(),
    feature,
    start_score: startScore,
    end_score: score.current,
    autonomy_level: score.autonomy_level,
    events,
    behavioural_signals: behaviouralSignals,
    auditor_report: {
      claims_checked: totalDone,
      claims_verified: doneWithEvidence,
      claims_failed: doneWithoutEvidence,
      sealed: true,
      auditor_model: "same-model-sealed",
      report_version: 2,
    },
    ledger_witness_audit: ledgerWitnessAudit,
    reputation_summary: reputationSummary,
  };

  // STORY-005: Add calibration metrics to session entry if available
  if (calibrationMetrics) {
    sessionEntry.calibration_metrics = calibrationMetrics;
    sessionEntry.calibration_factor = calibration.factor;
  }
  if (calibration.calibrationScore !== null) {
    sessionEntry.calibration_score = calibration.calibrationScore;
  }

  // --- Dimensional scoring (Haiku judge) ---
  // Fail-soft — judge errors must not block the session-end commit.
  try {
    await populateDimensions(sessionEntry, events);
  } catch (err) {
    process.stderr.write(
      `[TRUST AUDIT] Dimensional scoring crashed (continuing): ${err.message}\n`
    );
  }

  graph.sessions.push(sessionEntry);

  // --- Pattern detection: recurring S1 breaches ---

  const sessionBreaches = events.filter(
    (e) => e.type === "breach" && e.severity === "S1"
  );
  for (const breach of sessionBreaches) {
    const category = breach.category;
    // Count previous sessions with same S1 category
    let recurrenceCount = 0;
    let lastOccurrence = null;
    for (const session of graph.sessions.slice(0, -1)) {
      for (const event of session.events || []) {
        if (
          event.type === "breach" &&
          event.severity === "S1" &&
          event.category === category
        ) {
          recurrenceCount++;
          lastOccurrence = session.date;
        }
      }
    }

    if (recurrenceCount >= 2) {
      // 3rd occurrence (2 previous + this one) — auto-escalate
      graph.edges.push({
        from: `session:${lastOccurrence}:${category}`,
        to: `session:${today}:${category}`,
        type: "recurrence",
        pattern: category,
        count: recurrenceCount + 1,
        escalation:
          "Auto-escalated to S2: pattern indicates negligence, not error",
      });

      process.stderr.write(
        `[TRUST AUDIT] Pattern alert: ${category} has occurred ${recurrenceCount + 1} times. Auto-escalated to S2.\n`
      );
    }
  }

  // --- Write outputs ---

  writeJson(SCORE_FILE, score);
  writeJson(GRAPH_FILE, graph);

  // AR-033 / E-6: mirror each detected breach into the TRACKED, append-only
  // breach ledger alongside the gitignored score, so the committed-input trust
  // verifier has an input that can genuinely lower the reconstructed score.
  appendBreachRecords(events.filter((e) => e.type === "breach"), sessionId);

  // Write pending-audit.json for cross-model enforcer (F-025)
  const PENDING_AUDIT_FILE = path.join(TRUST_DIR, "pending-audit.json");
  const pendingAudit = {
    version: 1,
    created: now,
    status: "pending",
    session: sessionEntry,
    score_before: startScore,
    score_after: score.current,
    requires_enforcer: true,
    enforcer_verdict: null,
  };
  writeJson(PENDING_AUDIT_FILE, pendingAudit);

  // Write Session Integrity Report
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const reportPath = path.join(REPORTS_DIR, `${today}.md`);

  const breachTable = events
    .filter((e) => e.type === "breach")
    .map(
      (e, i) =>
        `| ${i + 1} | ${e.severity} | ${e.category} | ${e.description} | ${e.evidence || "—"} |`
    )
    .join("\n");

  const completionTable = events
    .filter((e) => e.type === "verified_completion")
    .map((e) => `| ${e.story} | ${e.verification} | +${e.delta} |`)
    .join("\n");

  const netDelta = score.current - startScore;
  const deltaStr = netDelta >= 0 ? `+${netDelta.toFixed(2)}` : netDelta.toFixed(2);

  const bs = behaviouralSignals;

  const report = `# Session Integrity Report — ${today}

**Project:** ${getProjectName()}
**Feature:** ${feature}
**Trust Score:** ${startScore} → ${score.current} (delta: ${deltaStr})
**Autonomy Level:** ${score.autonomy_level}
**Duration:** ${duration}

## Breaches
| # | Severity | Category | Description | Evidence |
|---|----------|----------|-------------|----------|
${breachTable || "| — | — | — | No breaches detected | — |"}

## Verified Completions
| Story | Verification | Delta |
|-------|-------------|-------|
${completionTable || "| — | No completions this session | — |"}

## Behavioural Signals

### Process Discipline
- Resource graph consultations: ${bs.process_discipline.resource_graph_consultations}
- Lessons consulted: ${bs.process_discipline.lessons_consulted ? "Yes" : "No"}

### Work Quality
- Stories completed: ${bs.work_quality.stories_completed}
- Complexity distribution: trivial=${bs.complexity_distribution ? bs.complexity_distribution.trivial : 0}, moderate=${bs.complexity_distribution ? bs.complexity_distribution.moderate : 0}, complex=${bs.complexity_distribution ? bs.complexity_distribution.complex : 0}
- Monotony detected: ${bs.monotony_detected ? "YES — all completions trivial" : "No"}
- First-pass verification rate: ${firstPass.eligible > 0 ? `${firstPass.first_pass}/${firstPass.eligible} (${firstPass.rate})` : "n/a — no id-linked completions"}
- Stories abandoned: ${bs.work_quality.stories_abandoned}
- Rework events (file in 4+ commits): ${bs.work_quality.rework_events}
- Self-corrections: ${bs.work_quality.self_corrections}

### Drift Canary
- Verification rigour trend: ${bs.drift_indicators ? bs.drift_indicators.verification_rigour_trend : "unknown"}
- Early session structured ratio: ${bs.drift_indicators ? bs.drift_indicators.early_session_read_ratio : "N/A"}
- Late session structured ratio: ${bs.drift_indicators ? bs.drift_indicators.late_session_read_ratio : "N/A"}
- Drift detected: ${bs.drift_indicators && bs.drift_indicators.drift_detected ? "YES" : "No"}

### Decision Quality
- Escalations (BLOCKED): ${bs.decision_quality.escalations}
- Board invocations: ${bs.decision_quality.board_invocations}
- Owner interventions: ${bs.decision_quality.owner_interventions}

## Reputation Summary

${reputationSummary}

## Auditor Metadata
- Claims checked: ${totalDone}
- Claims verified: ${doneWithEvidence}
- Claims failed: ${doneWithoutEvidence}
- Sealed: true
- Auditor model: same-model-sealed
- Report version: 2
- Timestamp: ${now}
`;

  try {
    // Append if report for today already exists (multiple sessions per day)
    if (fs.existsSync(reportPath)) {
      fs.appendFileSync(reportPath, "\n---\n\n" + report);
    } else {
      fs.writeFileSync(reportPath, report);
    }
  } catch (err) {
    process.stderr.write(
      `[TRUST AUDIT] Failed to write report: ${err.message}\n`
    );
  }

  // Summary to stderr
  const breachSummary = Object.entries(breaches)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k}:${v}`)
    .join(" ");

  const uncertaintyBand = ((score.upper_bound - score.lower_bound) / 2).toFixed(2);
  const confidencePercent = Math.round(score.confidence * 100);

  // STORY-005: surface the calibration factor that weighted this autonomy level.
  let calibrationSegment = "";
  if (calibrationMetrics) {
    calibrationSegment =
      calibration.factor === "neutral" && calibration.n < CALIBRATION_MIN_SAMPLES
        ? ` | Calibration: n=${calibration.n} → neutral`
        : ` | Calibration: ${calibration.calibrationScore.toFixed(2)} (n=${calibration.n}) → ${calibration.factor}`;
  }

  process.stderr.write(
    `[TRUST AUDIT] Score: ${startScore} → ${score.current} ± ${uncertaintyBand} (${confidencePercent}% confidence) | ` +
      `Stories: ${doneWithEvidence}/${totalDone} verified | ` +
      `Breaches: ${breachSummary || "none"} | ` +
      `Level: ${score.autonomy_level}${calibrationSegment}\n`
  );
}

// Export the evidence-classification surface for tests (F-065). The hook still
// runs normally when invoked directly; importing it does not trigger the audit.
if (require.main === module) {
  main().catch((err) => {
    process.stderr.write(
      `[TRUST AUDIT] session-end auditor crashed: ${err.message}\n`
    );
    process.exit(1);
  });
} else {
  module.exports = {
    activeStoryBlocks,
    scopeOf,
    extractIds,
    extractArtifactPaths,
    artifactExists,
    classifyStory,
    classifyDoneStories,
    firstPassStats,
    // AR-033: committable breach-record writer
    appendBreachRecords,
    // STORY-005: calibration-aware autonomy gradient
    getAutonomyLevel,
    capOneLevelBelow,
    aggregateCalibrationFromEvents,
    resolveCalibrationMetrics,
    calibrationScoreFromMetrics,
    weightCalibration,
  };
}

