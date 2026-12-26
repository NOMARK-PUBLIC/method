'use strict';
/**
 * skill-listing.cjs — one reading of what the Skill tool lists, and what it costs.
 *
 * Intent: every consumer that reasons about the model-visible skill listing —
 *   the listing-budget gate, the prompt-time router, the exposure report — reads
 *   the same set of skills, the same visibility rule and the same size estimate,
 *   so a "listing fits" verdict in one place cannot disagree with another.
 *
 * Failure Mode: fails closed on malformed input. A SKILL.md whose frontmatter
 *   cannot be delimited within the first READ_CAP bytes is returned with
 *   `error` set and counted as VISIBLE under its directory name with an empty
 *   description — the runtime still lists a skill whose frontmatter fails to
 *   parse, so a broken skill never reads as free. A budget value that is
 *   present but not a positive integer (a decimal-digit string or a safe
 *   integer number; "1e5", "0x2710", true and [50000] are refused) throws: a
 *   gate must not guess a ceiling. No skills directory at all is an empty
 *   listing, not an error; what that means is each consumer's call (the
 *   budget gate refuses it, the router stays silent).
 *
 * Trust Boundary: reads SKILL.md frontmatter and settings.json from the
 *   repository; both are authored text. Each SKILL.md is read to at most
 *   READ_CAP bytes, its frontmatter block is bounded at FRONTMATTER_CAP code
 *   units before parsing, and both are only measured and matched, never
 *   evaluated.
 *
 * Invariants:
 *   - visibility is exactly `disable-model-invocation !== true`
 *   - listingChars() is monotone in name + description length
 *   - nothing here writes to the filesystem
 *
 * Performance Shape: one readdir plus one bounded read (READ_CAP bytes) per
 *   skill directory (~350 in this repository).
 *
 * Validation: node --test scripts/__tests__/skill-listing.test.cjs
 */

const fs = require('node:fs');
const path = require('node:path');

/** Assumed runtime default when the project sets no SLASH_COMMAND_TOOL_CHAR_BUDGET. */
const DEFAULT_BUDGET_CHARS = 15000;
/** claude.ai synced skills share the same window: 14,786 chars measured 2026-09-29. */
const DEFAULT_RESERVE_CHARS = 15000;
/** Rendered-line overhead per entry around `name` and `description`. */
const ENTRY_OVERHEAD = 4;
/** Frontmatter larger than this is not parsed — measured as broken instead. */
const FRONTMATTER_CAP = 16 * 1024;
/** Bytes read from a SKILL.md: room for FRONTMATTER_CAP plus both delimiters. */
const READ_CAP = FRONTMATTER_CAP + 1024;
const BUDGET_ENV = 'SLASH_COMMAND_TOOL_CHAR_BUDGET';

const SKILLS_DIR_CANDIDATES = [
  ['.claude', 'skills'],
  ['claude-harness', 'skills'],
  ['nomark_v2', 'code', 'claude-harness', 'skills'],
];
const SETTINGS_CANDIDATES = [
  ['.claude', 'settings.json'],
  ['claude-harness', 'settings.json'],
  ['nomark_v2', 'code', 'claude-harness', 'settings.json'],
];

function unquote(value) {
  const v = value.trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try {
      return JSON.parse(v);
    } catch {
      return v.slice(1, -1);
    }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'");
  }
  return v;
}

function scalar(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return unquote(value);
}

/**
 * Minimal YAML subset: top-level `key: value`, quoted scalars, block scalars
 * (`>`, `>-`, `|`, `|-`) and `- item` lists. Anything nested deeper is kept
 * as its raw indented text. Returns { ok, fields }; ok is false when the
 * leading `---` block is missing or unterminated.
 */
function parseFrontmatter(text) {
  const src = String(text == null ? '' : text);
  if (!src.startsWith('---')) return { ok: false, fields: {} };
  const end = src.indexOf('\n---', 3);
  if (end === -1) return { ok: false, fields: {} };
  const block = src.slice(src.indexOf('\n') + 1, end);
  if (block.length > FRONTMATTER_CAP) return { ok: false, fields: {} };

  const lines = block.split('\n');
  const fields = {};
  let i = 0;
  while (i < lines.length) {
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[i]);
    if (!m) {
      i += 1;
      continue;
    }
    const key = m[1];
    const rest = m[2].trim();
    const continuation = [];
    let j = i + 1;
    while (j < lines.length && (lines[j].trim() === '' || /^\s/.test(lines[j]))) {
      continuation.push(lines[j]);
      j += 1;
    }
    if (rest === '>' || rest === '>-' || rest === '|' || rest === '|-') {
      const body = continuation.map((l) => l.trim()).filter(Boolean);
      fields[key] = rest.startsWith('>') ? body.join(' ') : body.join('\n');
    } else if (rest === '' && continuation.some((l) => /^\s*-\s+/.test(l))) {
      fields[key] = continuation
        .filter((l) => /^\s*-\s+/.test(l))
        .map((l) => unquote(l.replace(/^\s*-\s+/, '')));
    } else if (rest === '' && continuation.some((l) => l.trim() !== '')) {
      fields[key] = continuation.join('\n');
    } else if (rest.startsWith('[') && rest.endsWith(']')) {
      fields[key] = rest
        .slice(1, -1)
        .split(',')
        .map((s) => unquote(s))
        .filter(Boolean);
    } else {
      fields[key] = scalar(rest);
    }
    i = j;
  }
  return { ok: true, fields };
}

function resolveSkillsDir(root) {
  for (const parts of SKILLS_DIR_CANDIDATES) {
    const dir = path.join(root, ...parts);
    try {
      if (fs.statSync(dir).isDirectory()) return dir;
    } catch {
      // try the next layout
    }
  }
  return null;
}

function resolveSettingsPath(root) {
  for (const parts of SETTINGS_CANDIDATES) {
    const file = path.join(root, ...parts);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

function readHead(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(READ_CAP);
    const bytes = fs.readSync(fd, buf, 0, READ_CAP, 0);
    return buf.toString('utf8', 0, bytes);
  } finally {
    fs.closeSync(fd);
  }
}

function entryFrom(dir, slug) {
  const file = path.join(dir, slug, 'SKILL.md');
  let text;
  try {
    text = readHead(file);
  } catch {
    return null;
  }
  const { ok, fields } = parseFrontmatter(text);
  const name = typeof fields.name === 'string' && fields.name.trim() ? fields.name.trim() : slug;
  const description =
    typeof fields.description === 'string' ? fields.description.replace(/\s+/g, ' ').trim() : '';
  return {
    slug,
    name: ok ? name : slug,
    description: ok ? description : '',
    userInvocable: fields['user-invocable'] !== false,
    modelInvocable: fields['disable-model-invocation'] !== true,
    file,
    error: ok ? null : 'frontmatter unparseable',
  };
}

/**
 * Every skill the runtime would consider under the resolved skills directory.
 * A directory without SKILL.md is not a skill and is skipped.
 */
function loadSkills(root, opts = {}) {
  const dir = opts.skillsDir || resolveSkillsDir(root);
  if (!dir) return [];
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const entries = [];
  for (const slug of names.sort()) {
    const entry = entryFrom(dir, slug);
    if (entry) entries.push(entry);
  }
  return entries;
}

function visibleSkills(entries) {
  return entries.filter((e) => e.modelInvocable);
}

/** A skill neither the model nor the user can invoke — dead weight on disk. */
function deadSkills(entries) {
  return entries.filter((e) => !e.modelInvocable && !e.userInvocable);
}

function entryChars(entry) {
  return entry.name.length + entry.description.length + ENTRY_OVERHEAD;
}

function listingChars(entries) {
  return entries.reduce((sum, e) => sum + entryChars(e), 0);
}

function positiveInteger(raw) {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * The listing budget the project declares, or the documented default.
 * Throws on a value that is present but not a positive integer.
 */
function readBudget(root, opts = {}) {
  const file = opts.settingsPath || resolveSettingsPath(root);
  if (!file) return { budget: DEFAULT_BUDGET_CHARS, source: 'default', file: null };
  let settings;
  try {
    settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`settings unreadable at ${file}: ${err.message}`);
  }
  const raw = settings && settings.env ? settings.env[BUDGET_ENV] : undefined;
  if (raw === undefined || raw === null) {
    return { budget: DEFAULT_BUDGET_CHARS, source: 'default', file };
  }
  const budget = positiveInteger(raw);
  if (budget === null) {
    throw new Error(`${BUDGET_ENV} in ${file} is not a positive integer: ${JSON.stringify(raw)}`);
  }
  return { budget, source: 'settings', file };
}

module.exports = {
  DEFAULT_BUDGET_CHARS,
  DEFAULT_RESERVE_CHARS,
  ENTRY_OVERHEAD,
  FRONTMATTER_CAP,
  READ_CAP,
  BUDGET_ENV,
  parseFrontmatter,
  resolveSkillsDir,
  resolveSettingsPath,
  loadSkills,
  visibleSkills,
  deadSkills,
  entryChars,
  listingChars,
  readBudget,
};
