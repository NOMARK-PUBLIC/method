#!/usr/bin/env node
/**
 * Session-end auditor: calibration-aware autonomy and uncertainty bands.
 *
 * Intent: STORY-005's calibration gradient (ledger-projected metrics, raw
 *   event aggregation, boost/cap weighting over the score-only autonomy
 *   ladder) and the trust-score uncertainty band. Split out of
 *   session-end-auditor.cjs so the hook stays under the file-size ceiling;
 *   the hook re-exports every function, so its public surface is unchanged.
 * Trust Boundary: reads the MEE ledger and event archive under
 *   .nomark/metrics/trust only; never writes.
 * Failure Mode: unreadable or sparse data is neutral — no boost, no cap —
 *   never a fabricated calibration score.
 * Validation: scripts/__tests__/calibration-autonomy.test.cjs,
 *   scripts/__tests__/session-end-auditor.test.cjs.
 */
const fs = require("fs");
const path = require("path");

const PROJECT_DIR = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const TRUST_DIR = path.join(PROJECT_DIR, ".nomark", "metrics", "trust");
const LEDGER_FILE = path.join(TRUST_DIR, "ledger.jsonl");

// STORY-005: calibration-aware autonomy gradient.
const CALIBRATION_MIN_SAMPLES = 5; // sparse-data neutrality floor — below this, calibration is inert
const CALIBRATION_WELL_THRESHOLD = 0.75; // calibration_score >= → well-calibrated → boost
const CALIBRATION_POOR_THRESHOLD = 0.4; // calibration_score < → miscalibrated → cap
const CALIBRATION_BOOST = 0.1; // trust-score boost for well-calibrated agents
const AUTONOMY_LADDER = ["probation", "restricted", "supervised", "full"];

/**
 * Read calibration metrics from MEE ledger [sig:meta] entry.
 * Returns CalibrationMetrics object or null if not found.
 */
function readCalibrationMetrics() {
  try {
    if (!fs.existsSync(LEDGER_FILE)) {
      return null;
    }
    const ledgerContent = fs.readFileSync(LEDGER_FILE, "utf8");
    const lines = ledgerContent.trim().split("\n");

    for (const line of lines) {
      if (line.startsWith("[sig:meta]")) {
        const jsonStr = line.substring("[sig:meta] ".length);
        const meta = JSON.parse(jsonStr);
        if (calibrationScoreFromMetrics(meta.calibration_metrics) !== null) {
          return meta.calibration_metrics;
        }
      }
    }
  } catch (err) {
    process.stderr.write(`[TRUST AUDIT] Error reading calibration metrics: ${err.message}\n`);
  }
  return null;
}

// Canonical 4-level ladder over the clamped [0,1] score (mirrors
// scripts/autonomy-signal.cjs and CLAUDE.md's 0.2/0.5/0.8 bands). Kept
// score-only: calibration is layered on top by weightCalibration, never inside
// the base ladder, so the two concerns stay independently testable.
function getAutonomyLevel(score) {
  if (score >= 0.8) return "full";
  if (score >= 0.5) return "supervised";
  if (score >= 0.2) return "restricted";
  return "probation";
}

function capOneLevelBelow(level) {
  const i = AUTONOMY_LADDER.indexOf(level);
  return i > 0 ? AUTONOMY_LADDER[i - 1] : level;
}

/**
 * Aggregate raw calibration events (STORY-002 shape: confidence + actual_outcome)
 * into CalibrationMetrics when the ledger has no projected metrics yet.
 * Brier = mean((confidence − outcome)^2), outcome coerced bool→{0,1}.
 */
function aggregateCalibrationFromEvents(eventsDir = path.join(TRUST_DIR, "events")) {
  let files;
  try {
    files = fs.readdirSync(eventsDir).filter((f) => f.endsWith(".jsonl"));
  } catch {
    return null;
  }
  let n = 0;
  let brierSum = 0;
  for (const f of files) {
    let content;
    try {
      content = fs.readFileSync(path.join(eventsDir, f), "utf8");
    } catch {
      continue;
    }
    for (const line of content.split("\n")) {
      if (!line.trim()) continue;
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (!ev || !Number.isFinite(ev.confidence) || ev.confidence < 0 || ev.confidence > 1 ||
          ![true, false, 0, 1].includes(ev.actual_outcome)) {
        continue;
      }
      const actual = Number(ev.actual_outcome);
      brierSum += (ev.confidence - actual) ** 2;
      n++;
    }
  }
  if (n === 0) return null;
  return { n, overall_brier: Math.round((brierSum / n) * 1000) / 1000, bands: {} };
}

/** Ledger-projected metrics first (STORY-003), else raw-events fallback. */
function resolveCalibrationMetrics() {
  return readCalibrationMetrics() || aggregateCalibrationFromEvents();
}

/** Calibration health as 1 − overall Brier, bounded [0,1]; null when unavailable. */
function calibrationScoreFromMetrics(metrics) {
  if (!metrics || !Number.isSafeInteger(metrics.n) || metrics.n <= 0) return null;
  const brier = metrics.overall_brier;
  if (!Number.isFinite(brier) || brier < 0 || brier > 1) return null;
  return 1 - brier;
}

/**
 * Weight calibration health into the autonomy decision.
 *   sparse (n < floor) / no data → neutral: no boost, no penalty
 *   well-calibrated (score >= well) → +CALIBRATION_BOOST to trust score, re-level
 *   miscalibrated (score < poor)    → autonomy capped one level below score-alone
 * Returns { factor, calibrationScore, n, scoreBoost, level }.
 */
function weightCalibration(baseScore, baseLevel, metrics) {
  const n = metrics && typeof metrics.n === "number" ? metrics.n : 0;
  const calibrationScore = calibrationScoreFromMetrics(metrics);
  if (calibrationScore === null || n < CALIBRATION_MIN_SAMPLES) {
    return { factor: "neutral", calibrationScore, n, scoreBoost: 0, level: baseLevel };
  }
  if (calibrationScore >= CALIBRATION_WELL_THRESHOLD) {
    // Round the boosted score the same way score.current is persisted, so the
    // level matches the stored score (0.7 + 0.1 = 0.7999… in IEEE-754).
    const boosted = Math.round(Math.min(1, Math.max(0, baseScore + CALIBRATION_BOOST)) * 100) / 100;
    return { factor: "boost", calibrationScore, n, scoreBoost: CALIBRATION_BOOST, level: getAutonomyLevel(boosted) };
  }
  if (calibrationScore < CALIBRATION_POOR_THRESHOLD) {
    return { factor: "cap", calibrationScore, n, scoreBoost: 0, level: capOneLevelBelow(baseLevel) };
  }
  return { factor: "neutral", calibrationScore, n, scoreBoost: 0, level: baseLevel };
}

function computeUncertaintyBands(score, graph, sessionLedger) {
  // Signal stability: ratio of verified to all classified
  let signalStability = 0.5;
  let verified = 0;
  let total = 0;
  if (graph && graph.story_classifications) {
    verified = Object.values(graph.story_classifications).filter(c => c === 'verified').length;
    total = Object.keys(graph.story_classifications).length;
    signalStability = total > 0 ? verified / total : 0.5;
  }

  // Sample size factor with exponential saturation
  let stories_verified = (sessionLedger?.lifetime?.stories_verified ?? 0) || total;
  let sampleSizeFactor = 1 - Math.exp(-stories_verified / 10);

  // Recency factor
  let recencyFactor = 1.0;
  if (graph && graph.sessions && graph.sessions.length > 1) {
    let verified_recent = 0;
    let checked_recent = 0;
    for (let i = Math.max(0, graph.sessions.length - 3); i < graph.sessions.length; i++) {
      const s = graph.sessions[i];
      if (s.claims_verified) verified_recent += s.claims_verified;
      if (s.claims_checked) checked_recent += s.claims_checked;
    }
    if (checked_recent > 0) {
      recencyFactor = Math.min(1.0, verified_recent / checked_recent * 1.2);
    }
  }

  // Confidence = signal stability × sample size × recency
  let confidence = Math.round(signalStability * sampleSizeFactor * recencyFactor * 100) / 100;

  // Breach density
  let breaches = sessionLedger?.lifetime?.breaches ?? { S0: 0, S1: 0, S2: 0, S3: 0, S4: 0 };
  let totalBreaches = Object.values(breaches).reduce((a, b) => a + b, 0);
  let sessions = sessionLedger?.lifetime?.sessions ?? 1;
  let breachDensity = totalBreaches / Math.max(sessions, 1);

  // Uncertainty band
  let baseUncertainty = 0.15;
  let confidencePenalty = confidence < 0.7 ? 1.0 : 0.5;
  let breachPenalty = Math.min(0.1, breachDensity * 0.05);
  let uncertaintyBand = Math.min(0.3, baseUncertainty * (0.5 + confidencePenalty) + breachPenalty);

  return {
    confidence: confidence,
    lower_bound: Math.max(0, Math.round((score - uncertaintyBand) * 100) / 100),
    upper_bound: Math.min(1, Math.round((score + uncertaintyBand) * 100) / 100),
    _debug: {
      signal_stability: Math.round(signalStability * 100) / 100,
      sample_size_factor: Math.round(sampleSizeFactor * 100) / 100,
      recency_factor: Math.round(recencyFactor * 100) / 100,
      breach_density: Math.round(breachDensity * 100) / 100,
      uncertainty_band: Math.round(uncertaintyBand * 100) / 100,
    }
  };
}

module.exports = {
  CALIBRATION_MIN_SAMPLES,
  CALIBRATION_WELL_THRESHOLD,
  CALIBRATION_POOR_THRESHOLD,
  CALIBRATION_BOOST,
  AUTONOMY_LADDER,
  readCalibrationMetrics,
  getAutonomyLevel,
  capOneLevelBelow,
  aggregateCalibrationFromEvents,
  resolveCalibrationMetrics,
  calibrationScoreFromMetrics,
  weightCalibration,
  computeUncertaintyBands,
};
