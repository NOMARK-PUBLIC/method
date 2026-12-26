#!/usr/bin/env node
'use strict';
/**
 * SessionStart hook: deliver the governance slices instead of instructing reads
 * (STORY-BM-004 + the surfacing half of STORY-BM-005).
 *
 * CLAUDE.md's Session Start checklist tells the agent to read the trust score,
 * SOLUTION.md's active feature, progress.md's current story and the drift
 * score. Compliance is optional today; this hook makes the four slices arrive
 * whether or not the agent remembers, plus one section that CANNOT be
 * suppressed: open briefs and parked forks, which re-surface every session
 * until their own record's status changes.
 *
 * Sections 1-4 go through injection-state novelty suppression (unchanged
 * content does not repeat across sessions), except on a compaction SessionStart
 * (payload.source 'compact'), which re-delivers them because compaction is what
 * dropped them from context. Section 5 deliberately bypasses suppression:
 * dismissal of parked work must mutate the record, never a suppression file.
 *
 * The current-story section carries one annotation (STORY-AT-005): a
 * progress-lag line measured from git against the calibration module's chosen
 * threshold, which tags as 'progress-lag' when either cannot answer.
 *
 * One optional section (F-055 US-245): when scripts/skill-retire-report.cjs has
 * written `.nomark/metrics/skill-retire-candidates.json` within the last 30 days and it
 * names at least 5 skills, the candidates arrive as a short list. The report only writes that file past its own data
 * gates, so an absent or stale file is the normal cold start: it is skipped without a
 * no-match tag. The list is a prompt to investigate, never to delete: the ledger does not
 * see skills used through slash commands.
 *
 * A section that was read but produced nothing emits a no-match tag —
 * '[no-match: active-feature]' distinguishes "the source was empty" from "the
 * hook is broken".
 *
 * Defensive contract: never crash a session. Any error → {continue:true}.
 *
 * Hook ID: session-slice-injector
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const HOOK_ID = 'session-slice-injector';
const HOOK_EVENTS = ['SessionStart'];

const FEATURE_CAP = 800;
const STORY_CAP = 1000;
const OPEN_WORK_MAX = 15;
const GIT_TIMEOUT_MS = 2000;
const RETIRE_FILE = path.join('.nomark', 'metrics', 'skill-retire-candidates.json');
const RETIRE_SHOWN = 8;
const RETIRE_MIN = 5;
const RETIRE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

// Shared libs resolve through the harness symlink (.claude/hooks →
// claude-harness/hooks, whose ../../scripts is the canonical scripts dir).
// Defensive: a distributed harness copy may lack a sibling, and a missing lib
// must degrade one section, not kill the hook.
function tryRequire(rel) {
  try {
    return require(rel);
  } catch {
    return null;
  }
}

// env-first so run(input, env) stays testable; when env is process.env this is
// exactly the nomark-paths seam (CLAUDE_PROJECT_DIR || cwd).
function resolveRoot(env) {
  if (env && env.CLAUDE_PROJECT_DIR) return env.CLAUDE_PROJECT_DIR;
  const paths = tryRequire('./nomark-paths.cjs');
  if (paths) {
    try {
      return paths.projectDir();
    } catch {
      /* fall through */
    }
  }
  return process.cwd();
}

function parsePayload(input) {
  if (input && typeof input === 'object') return input;
  try {
    const parsed = JSON.parse(String(input || ''));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function readFileSafe(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function capText(text, max) {
  return text.length <= max ? text : text.slice(0, max - 2).trimEnd() + ' …';
}

// ---------- 1. Trust + autonomy ----------

// The CHARTER XI.3 bands already exist in code twice (session-end-auditor's
// private copy and scripts/autonomy-signal.cjs, which exports them). A third
// copy here is how a band silently drifts out of agreement with the policy that
// enforces it, so reuse the exported one and state what the level PERMITS
// rather than re-describing it in prose.
let autonomy;
try {
  autonomy = require('../../scripts/autonomy-signal.cjs');
} catch {
  autonomy = null;
}

const BAND_RANGE = {
  full: '0.8–1.0',
  supervised: '0.5–0.79',
  restricted: '0.2–0.49',
  probation: '0.0–0.19',
};

function autonomyFor(score) {
  if (!autonomy) return null;
  const level = autonomy.getAutonomyLevel(score);
  const permitted = autonomy.PERMITTED && autonomy.PERMITTED[level];
  return {
    level: `${level} (${BAND_RANGE[level] || '?'})`,
    note: Array.isArray(permitted) ? `permits: ${permitted.join(', ')}` : '',
  };
}

function renderTrust(root) {
  const raw = readFileSafe(path.join(root, '.nomark', 'metrics', 'trust', 'score.json'));
  if (raw === null) return null;
  let score;
  try {
    score = JSON.parse(raw).current;
  } catch {
    return null;
  }
  if (typeof score !== 'number' || !Number.isFinite(score)) return null;
  const band = autonomyFor(score);
  if (!band) return `## Trust & autonomy (CHARTER XI.3)\nTrust score ${score}.`;
  const note = band.note ? `: ${band.note}` : '';
  return `## Trust & autonomy (CHARTER XI.3)\nTrust score ${score} → ${band.level}${note}.`;
}

// ---------- 2. Active feature ----------

// SOLUTION.md Part IV structure: '### F-0XX · Title' headings, each block
// carrying '**Status:** …' and an '**Acceptance criteria…**' checklist.
function featureBlocks(text) {
  const blocks = [];
  const re = /^### (F-\d+)\s*·\s*(.+)$/gm;
  let match;
  let prev = null;
  while ((match = re.exec(text)) !== null) {
    if (prev) prev.body = text.slice(prev.end, match.index);
    prev = { id: match[1], title: match[2].trim(), end: re.lastIndex, body: '' };
    blocks.push(prev);
  }
  if (prev) prev.body = text.slice(prev.end);
  for (const block of blocks) {
    // The last feature's slice runs to EOF; cut at the next top-level part so
    // its criteria extraction cannot leak into Part V.
    const cut = block.body.search(/\n## /);
    if (cut !== -1) block.body = block.body.slice(0, cut);
  }
  return blocks;
}

function statusOf(block) {
  const match = block.body.match(/^\*\*Status:\*\*\s*(.+)$/m);
  return match ? match[1].trim() : '';
}

function acceptanceLines(body) {
  const heading = body.match(/^\*\*Acceptance criteria[^\n]*$/im);
  if (!heading) return [];
  const rest = body.slice(heading.index + heading[0].length).split('\n');
  const items = [];
  for (const line of rest) {
    if (/^- \[[ xX]\]/.test(line.trim())) items.push(line.trim());
    else if (line.trim() === '' && items.length === 0) continue;
    else if (items.length > 0 && /^\s+\S/.test(line)) items[items.length - 1] += ' ' + line.trim();
    else break;
  }
  return items;
}

function renderActiveFeature(root) {
  const text = readFileSafe(path.join(root, 'SOLUTION.md'));
  if (text === null) return null;
  const blocks = featureBlocks(text);
  if (blocks.length === 0) return null;

  // A feature is unambiguously active when exactly one entry says so in its
  // own Status line. Failing that, progress.md's title names the feature it is
  // executing ('# Progress — F-0XX …'); a registry entry for that id wins.
  const flagged = blocks.filter((b) => /^(ACTIVE|IN PROGRESS)\b/i.test(statusOf(b)));
  let chosen = flagged.length === 1 ? flagged[0] : null;
  if (!chosen) {
    const progress = readFileSafe(path.join(root, 'progress.md'));
    const named = progress && progress.match(/^# Progress\s*[—–-]\s*(F-\d+)/m);
    if (named) chosen = blocks.find((b) => b.id === named[1]) || null;
  }
  if (!chosen) return null;

  let out = `## Active feature — ${chosen.id} · ${chosen.title}`;
  const status = statusOf(chosen);
  if (status) out += `\nStatus: ${capText(status, 160)}`;
  const criteria = acceptanceLines(chosen.body);
  if (criteria.length > 0) out += '\nAcceptance criteria:\n' + criteria.join('\n');
  return capText(out, FEATURE_CAP);
}

// ---------- 3. Current story ----------

function renderStory(root) {
  const text = readFileSafe(path.join(root, 'progress.md'));
  if (text === null) return null;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!/^### /.test(lines[i])) continue;
    let end = i + 1;
    while (end < lines.length && !/^(#{1,3} |---)/.test(lines[end])) end++;
    const block = lines.slice(i, end).join('\n').trim();
    // Prefix, never equality. Status lines in this repo are freeform prose —
    // 'IN PROGRESS — kernel done, docs pending', 'DONE ON BRANCH (2026-08-23)' —
    // and an exact match silently reports no current story whenever an author
    // adds a qualifier, which is exactly when the story matters most.
    if (/^\s*-\s*\*\*Status:\*\*\s*IN PROGRESS\b/m.test(block)) {
      return '## Current story (progress.md)\n' + capText(block, STORY_CAP);
    }
    i = end - 1;
  }
  return null;
}

// ---------- 3b. Progress lag, annotating the story block ----------

/**
 * Contract header — progress-lag reader (STORY-AT-005).
 *
 * Intent: tell the agent, beside the IN PROGRESS block it is already handed,
 * how far commits have run past the last commit that wrote progress.md — so
 * "update progress.md before /clear" is prompted by a measurement instead of
 * by memory.
 *
 * Trust Boundary: spawns `git` twice in the project root. Both argv are fixed
 * literals — no repository content is interpolated into them — stderr is
 * discarded, each call is capped by GIT_TIMEOUT_MS, and only two integers are
 * taken from stdout.
 *
 * Failure Mode: fails closed and silent. No git, no repository, a timeout or
 * unparseable stdout all return null, and the caller emits
 * `[no-match: progress-lag]`. A named absence, never a fabricated lag.
 *
 * Evidence Contract: both sides are COMMITTER timestamps, so the rendered line
 * is labelled "Observed from git, not fs". A reader may conclude that the
 * newest commit landed that long after the newest commit which wrote
 * progress.md, and nothing about uncommitted work or about when this session
 * began. A lag that comes back negative is rendered as a named absence, never
 * as 0: committer timestamps are rewritten by rebase, squash and cherry-pick,
 * so "no lag" and "the clock runs backwards here" are different facts. That
 * absence obeys the same silence threshold as a positive lag — |lag| under
 * PROGRESS_LAG_NUDGE_MINUTES renders nothing, in either direction — because a
 * skew the nudge would not fire on forwards is not worth a line backwards, and
 * an unbounded negative branch would render at every SessionStart until the
 * next progress.md write.
 *
 * Invariants: the bands and the silence threshold are NOT written here. Both
 * come from scripts/calibration/lib/progress-lag.cjs, the same module
 * build-corpus.cjs and report.cjs measure with, reading progress.md's side with
 * the same `--first-parent` walk the corpus takes its baseline from. The bands
 * are the gaps between its candidates — 20–60m, 60–240m, 240m+ — and nothing
 * renders below its PROGRESS_LAG_NUDGE_MINUTES, the smallest candidate that
 * fires on under a third of this repository's measured commits
 * (docs/calibration/REPORT.md, "progress-lag"). The threshold is itself a
 * candidate, so a lag under the lowest band is silence by construction and no
 * band renders below it. The SHIPPED choice is 60m, so the 20–60m band cannot
 * render at all today and the renderable set is 60–240m and 240m+. The bands
 * are still all three because the choice is measured and moves when the corpus
 * is rebuilt — it already has, from 240m to 60m when the corpus baseline was
 * corrected to this hook's --first-parent walk — and a re-measured threshold of
 * 20 would put the lowest band back in use without an edit here.
 * A second copy of either number here would let the published rate and the
 * emitted nudge drift apart silently; when the module cannot be loaded, the
 * caller emits [no-match: progress-lag] rather than falling back to a literal.
 *
 * Channel: the line rides the existing systemMessage, inside the story section
 * it annotates, rather than hookSpecificOutput.additionalContext. The number is
 * only safe to read together with its "Observed from git, not fs" label and the
 * block it qualifies; additionalContext would reach the model while leaving the
 * owner's transcript without the caveat, and splitting one block across two
 * channels is how a labelled measurement becomes an unlabelled one.
 *
 * Validation: `node --test packages/method/nomark_v2/code/claude-harness/hooks/__tests__/session-slice-injector.test.cjs`
 * — the positive, null and git-unavailable cases are driven by an injected
 * exec, so they assert this reader rather than the checkout's own history.
 *
 * Extension Point: `exec` is the seam. A second measurement (uncommitted churn,
 * a mid-session re-read) belongs behind the same one, not in a third copy of
 * the argv.
 */

// A literal require rather than tryRequire: build-plugin.cjs derives the
// shipped file closure from `require('…')` text, so writing it this way is what
// makes the constants travel with the hook into the offline plugin. Absent, the
// caller emits [no-match: progress-lag] instead of a fallback literal.
function loadLagConfig() {
  try {
    return require('../../scripts/calibration/lib/progress-lag.cjs');
  } catch {
    return null;
  }
}

// lazy: one SessionStart sample, ceiling: no mid-session refresh — the number
// is as old as the session by the time the agent acts on it, upgrade trigger:
// a PostToolUse reader that re-measures after writes.
function measureProgressLagMinutes(root, exec) {
  const opts = {
    cwd: root,
    timeout: GIT_TIMEOUT_MS,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  };
  let headOut;
  let progressOut;
  try {
    headOut = exec('git', ['log', '-1', '--format=%ct'], opts);
    // --first-parent so a merge head counts the MERGE that resolved progress.md.
    // Under git's default history simplification this reports the branch-side
    // commit instead, which overstates the lag on every merge commit.
    progressOut = exec('git', ['log', '-1', '--first-parent', '--format=%ct', '--', 'progress.md'], opts);
  } catch {
    return null;
  }
  const head = Number.parseInt(String(headOut).trim(), 10);
  const progress = Number.parseInt(String(progressOut).trim(), 10);
  if (!Number.isFinite(head) || !Number.isFinite(progress)) return null;
  return Math.round((head - progress) / 60);
}

/**
 * @param {number} minutes
 * @param {{ bands: number[], nudge: number }} config
 * @returns {string | null}
 */
function progressLagLine(minutes, config) {
  // One silence threshold for both directions: a backwards skew smaller than
  // the nudge is not worth a line either, and an unbounded negative branch
  // would render at every SessionStart until the next progress.md write.
  if (Math.abs(minutes) < config.nudge) return null;
  if (minutes < 0) {
    return 'Progress lag: clock order unknown — history rewritten (HEAD is stamped earlier than'
      + ' the last commit that wrote progress.md). Observed from git, not fs.';
  }
  // The chosen threshold is one of the bands, so anything that reaches here has
  // cleared at least the lowest one: there is no band below the first to render.
  const over = config.bands.filter((band) => minutes >= band);
  const under = config.bands.find((band) => minutes < band);
  const top = over[over.length - 1];
  const bucket = under === undefined ? `${top}m+` : `${top}–${under}m`;
  return `Progress lag: ${minutes}m of commits since progress.md last moved (${bucket}). Observed from git, not fs.`;
}

// ---------- 4. Drift + bracket ----------

// Mirrors drift-scorer.cjs#buildSuggestions (not exported there).
function driftSuggestions(indicators) {
  const suggestions = [];
  if (indicators.stale_instincts.count > 0) suggestions.push('/prune');
  if (indicators.orphaned_briefs.count > 0) suggestions.push('archive old briefs');
  if (indicators.unverified_resources.count > 0) suggestions.push('/resources verify');
  if (indicators.zombie_stories.count > 0) suggestions.push('review zombie stories in progress.md');
  if (indicators.memory_bloat.score > 0) suggestions.push('prune old memory files');
  if (indicators.refs_bloat.score > 0) suggestions.push('prune stale .nomark/refs/ files');
  return suggestions;
}

function renderDrift(root, payload) {
  const drift = tryRequire('../../scripts/drift-scorer.cjs');
  const depletion = tryRequire('../../scripts/context-depletion.cjs');

  let score = null;
  let indicators = null;
  if (drift) {
    try {
      const counts = drift.collectIndicatorCounts(drift.createFsSnapshot(root));
      indicators = drift.scoreCounts(counts);
      score =
        Math.round(Object.values(indicators).reduce((sum, i) => sum + i.score, 0) * 100) / 100;
    } catch {
      score = null;
    }
  }

  let bracketLine = 'bracket unavailable (no transcript reading)';
  // Only this session's own transcript counts. At a fresh SessionStart it does
  // not exist yet, and measureDepletion's fallback — the newest transcript in
  // the project — is some OTHER session, reported as this one's context.
  const ownTranscript = payload.transcript_path && fs.existsSync(payload.transcript_path);
  if (!ownTranscript) bracketLine = 'bracket unavailable (new session — no usage recorded yet)';
  if (depletion && ownTranscript) {
    try {
      const reading = depletion.measureDepletion({
        transcriptPath: payload.transcript_path,
        cwd: root,
      });
      if (reading) {
        let thresholds = null;
        const configRaw = readFileSafe(path.join(root, '.nomark', 'config', 'context-brackets.json'));
        if (configRaw !== null) {
          try {
            thresholds = depletion.percentThresholdsFrom(JSON.parse(configRaw));
          } catch {
            thresholds = null;
          }
        }
        const bracket = depletion.bracketFromPercent(reading.percent, thresholds || undefined);
        bracketLine = `bracket ${bracket} (${reading.percent}% of ${reading.window} tokens resident)`;
      }
    } catch {
      /* keep the unavailable line */
    }
  }

  if (score === null && !depletion) return null;
  let out = '## Drift & bracket\n';
  out += score === null ? `Drift score unavailable — ${bracketLine}.` : `Drift score ${score} — ${bracketLine}.`;
  if (score !== null && score >= 4 && indicators) {
    const suggestions = driftSuggestions(indicators);
    if (suggestions.length > 0) out += `\nSuggestions: ${suggestions.join(', ')}.`;
  }
  return out;
}

// ---------- 5. Open work (never suppressed) ----------

function briefsDirs(root) {
  return [root, path.join(root, 'packages', 'method'), path.join(root, 'packages', 'cloud')].map(
    (base) => path.join(base, '.nomark', 'briefs'),
  );
}

function collectOpenWork(root, nowMs) {
  const lines = [];
  for (const dir of briefsDirs(root)) {
    let files;
    try {
      files = fs.readdirSync(dir).sort();
    } catch {
      continue;
    }
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      let record;
      try {
        record = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      } catch {
        continue;
      }
      if (!record || typeof record !== 'object') continue;
      if (record.resurface_at) {
        const at = Date.parse(record.resurface_at);
        if (Number.isFinite(at) && at > nowMs) continue;
      }
      if (record.kind === 'fork' || file.startsWith('fork-')) {
        if (record.status !== 'open') continue;
        const slug = record.slug || file.replace(/\.json$/, '');
        lines.push(
          `- [fork] ${slug}: ${record.title || '(untitled)'}${record.spec_path ? ` — spec ${record.spec_path}` : ''}` +
            ` · \`node scripts/fork.cjs archive ${slug}\` / \`node scripts/fork.cjs snooze ${slug} <days>\``,
        );
      } else if (record.status === 'pending' || record.status === 'claimed') {
        const slug = record.id || record.brief_id || file.replace(/\.json$/, '');
        const what = record.intent || record.title || '';
        lines.push(
          `- [brief ${record.status}] ${slug}${what ? ': ' + capText(String(what), 100) : ''} — act via /intake`,
        );
      }
    }
  }
  return lines;
}

function renderOpenWork(root, nowMs) {
  const open = collectOpenWork(root, nowMs);
  if (open.length === 0) return null;
  const shown = open.slice(0, OPEN_WORK_MAX);
  let out =
    "## Open work (re-surfaces every session until each record's own status changes)\n" +
    shown.join('\n');
  if (open.length > shown.length) out += `\n- (+${open.length - shown.length} more)`;
  return out;
}

function renderRetire(root, nowMs) {
  const file = path.join(root, RETIRE_FILE);
  try {
    const mtime = fs.statSync(file).mtimeMs;
    if (nowMs - mtime > RETIRE_MAX_AGE_MS) return null;
    const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(rows)) return null;
    const named = rows.filter((r) => r && typeof r.skill === 'string' && r.skill);
    if (named.length < RETIRE_MIN) return null;
    const lines = named.slice(0, RETIRE_SHOWN).map((r) => {
      const age = Number.isFinite(r.age_days) ? `, ${r.age_days}d old` : '';
      const why = typeof r.reason === 'string' ? r.reason.slice(0, 40) : 'unused';
      return `- ${r.skill.slice(0, 60)} (${why}${age})`;
    });
    if (named.length > lines.length) lines.push(`- (+${named.length - lines.length} more)`);
    return (
      `## Skills with no recorded use (${named.length}; report of ${new Date(mtime).toISOString().slice(0, 10)})\n` +
      'Investigate, do not delete: slash-command use is not logged.\n' +
      lines.join('\n') +
      `\nFull list: ${RETIRE_FILE.split(path.sep).join('/')}`
    );
  } catch {
    return null;
  }
}

// ---------- assembly ----------

function run(input, env = process.env, deps = {}) {
  const silent = { exitCode: 0, stdout: JSON.stringify({ continue: true }) + '\n' };
  if ((env.NOMARK_DISABLED_HOOKS || '').includes(HOOK_ID)) return silent;
  try {
    const payload = parsePayload(input);
    const root = resolveRoot(env);
    const sessionId = payload.session_id || env.CLAUDE_SESSION_ID || 'unknown';
    const injectionState = tryRequire('../../scripts/injection-state.cjs');

    // The lag annotates the story block, so it is measured only when there is
    // a block to annotate — with no IN PROGRESS story there is nothing the
    // number qualifies, and tagging it would report a broken reader instead.
    const story = renderStory(root);
    let storySection = story;
    let lagUnavailable = false;
    if (story !== null) {
      const calibration = loadLagConfig();
      const minutes = calibration === null
        ? null
        : measureProgressLagMinutes(root, deps.exec || execFileSync);
      if (minutes === null) lagUnavailable = true;
      else {
        const line = progressLagLine(minutes, {
          bands: calibration.PROGRESS_LAG_THRESHOLDS_MINUTES,
          nudge: calibration.PROGRESS_LAG_NUDGE_MINUTES,
        });
        if (line !== null) storySection = story + '\n' + line;
      }
    }

    const sections = [
      ['trust', renderTrust(root)],
      ['active-feature', renderActiveFeature(root)],
      ['current-story', storySection],
      ['drift', renderDrift(root, payload)],
    ];

    const parts = [];
    const noMatch = [];
    for (const [key, rendered] of sections) {
      if (rendered === null) {
        noMatch.push(key);
        continue;
      }
      const changed = injectionState
        ? injectionState.shouldInject(root, sessionId, `slice:${key}`, rendered)
        : true;
      // Compaction drops the slices from context; unchanged is not delivered.
      if (changed || payload.source === 'compact') parts.push(rendered);
    }

    if (lagUnavailable) noMatch.push('progress-lag');

    const openWork = renderOpenWork(root, Date.now());
    if (openWork === null) noMatch.push('open-work');
    else parts.push(openWork);

    const retire = renderRetire(root, Date.now());
    if (retire !== null) {
      const changed = injectionState
        ? injectionState.shouldInject(root, sessionId, 'slice:retire', retire)
        : true;
      if (changed || payload.source === 'compact') parts.push(retire);
    }

    if (noMatch.length > 0) parts.push(`[no-match: ${noMatch.join(', ')}]`);
    if (parts.length === 0) return silent;

    const msg = '# Session slices\n\n' + parts.join('\n\n');
    return { exitCode: 0, stdout: JSON.stringify({ continue: true, systemMessage: msg }) + '\n' };
  } catch {
    return silent;
  }
}

if (require.main === module) {
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    raw = '';
  }
  const verdict = run(raw);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
} else {
  module.exports = { HOOK_ID, HOOK_EVENTS, run, progressLagLine };
}
