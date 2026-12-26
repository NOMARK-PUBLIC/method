'use strict';
/**
 * Progress-lag thresholds — the one place the candidates and the chosen nudge
 * threshold are written down.
 *
 * Two readers share them and must not disagree: `build-corpus.cjs` /
 * `report.cjs`, which MEASURE the firing rate at each candidate, and the
 * `session-slice-injector` hook, which RENDERS the bands and stays silent below
 * the chosen one. A second copy of either number in the hook would let the
 * published rate and the emitted nudge drift apart without any gate noticing.
 *
 * Bare node, zero dependencies, CommonJS.
 */

// Three CANDIDATES. 20 minutes is agenttrail's own file-watcher default and is
// here to be measured rather than adopted; 60 minutes is the hour mark; 240
// minutes is a half working day.
const PROGRESS_LAG_THRESHOLDS_MINUTES = [20, 60, 240];

// A nudge that fires on a third of what it watches is already wallpaper: it
// stops being read long before it stops being emitted. The RATIO is the rule's
// own value; the percent is what a reader sees, and is derived from it so the
// two can never be separately maintained.
const NUDGE_MAX_RATE = 1 / 3;
const NUDGE_MAX_RATE_PCT = NUDGE_MAX_RATE * 100;

const PROGRESS_LAG_NUDGE_RULE =
  'the smallest candidate whose firing rate is below one third (33.33%) of measured commits';

// The rule above, applied to the rates in docs/calibration/REPORT.md
// ("progress-lag") over tasks/evals/calibration/fixtures/progress-lag-corpus.json:
// >=20 min fires on 57.32%, >=60 min on 31.68%, >=240 min on 22% of the 909
// measured commits. 60 is the smallest candidate under one third, by 1.65
// points — a margin the report prints for every candidate, because the rule is
// a strict threshold and a rebuilt corpus can move a rate across it. It already
// has: measured with git's default history simplification rather than the
// hook's --first-parent walk, 60 min read 33.81% and the rule selected 240.
// report.cjs re-applies the rule to the committed fixture and renders a
// MISMATCH line if this constant stops agreeing with it.
const PROGRESS_LAG_NUDGE_MINUTES = 60;

/**
 * The candidate the rule selects, or null when every candidate fires too often.
 *
 * The comparison reads `rate` — the unrounded `fired / n` of the measurement —
 * and never `ratePct`, which is rounded to 2 dp for display. A rounded input
 * would let the rule decide the opposite of the measurement it reports: a rate
 * of 33.334% prints as 33.33% and would be accepted while the measurement is
 * above one third. A row carrying no `rate` is a caller still passing the
 * display shape, and throws rather than silently failing the comparison and
 * selecting the next candidate.
 * @param {Array<{ minutes: number, rate: number, ratePct: number }>} thresholds
 * @returns {{ minutes: number, ratePct: number } | null}
 */
function chooseProgressLagThreshold(thresholds) {
  const ordered = [...thresholds].sort((a, b) => a.minutes - b.minutes);
  const chosen = ordered.find((row) => {
    if (!Number.isFinite(row.rate)) {
      throw new TypeError(
        `progress-lag: candidate ${row.minutes} min carries no measured rate (fired / n);`
        + ' ratePct is display-only and the rule does not read it',
      );
    }
    return row.rate < NUDGE_MAX_RATE;
  });
  return chosen === undefined ? null : { minutes: chosen.minutes, ratePct: chosen.ratePct };
}

module.exports = {
  PROGRESS_LAG_THRESHOLDS_MINUTES,
  PROGRESS_LAG_NUDGE_MINUTES,
  PROGRESS_LAG_NUDGE_RULE,
  NUDGE_MAX_RATE,
  NUDGE_MAX_RATE_PCT,
  chooseProgressLagThreshold,
};
