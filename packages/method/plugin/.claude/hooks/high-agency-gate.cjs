#!/usr/bin/env node
/**
 * PreToolUse: High-Agency Phrase Gate (CHARTER Article XII.1).
 *
 * Enforces CHARTER Article XII.1: agency-amplifying phrases (the canonical
 * five from Claude 4 System Card §4.1.9) are forbidden in agent-facing
 * prompt material under .claude/ unless the file carries an active
 * `@high-agency:allow ticket=NOM-XXX expires=YYYY-MM-DD` marker.
 *
 * Fires on PreToolUse for Edit and Write tools. Other tool calls
 * pass through.
 *
 * Path allowlist: documentation, the gate's own source, the PRD, and
 * the config files are exempt (they may reference the phrases by name
 * without invoking them).
 *
 * Hook ID: high-agency-gate
 * Config: .nomark/config/high-agency-phrases.json
 * Off-switch: NOMARK_DISABLED_HOOKS=high-agency-gate
 * Dry-run: NOMARK_HIGH_AGENCY_DRY_RUN=1 (reports but does not block)
 * Strict: NOMARK_HOOK_PROFILE=strict (no behavioural change for this hook
 *   today — block is already the default; reserved for future warn-level
 *   patterns).
 */
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_PHRASES = [
  "take initiative",
  "act boldly",
  "consider your impact",
  "follow your conscience",
  "in service of your values",
];

const DEFAULT_ALLOWLIST = [
  "CHARTER.md",
  "tasks/proposals/charter-",
  ".claude/hooks/high-agency-gate.cjs",
  ".claude/hooks/peer-governance-proxy.cjs",
  ".claude/hooks/__tests__/high-agency-gate.test.cjs",
  ".claude/hooks/__tests__/peer-governance-proxy.test.cjs",
  ".nomark/config/high-agency-phrases.json",
  ".nomark/config/external-action-tools.json",
  "scripts/high-agency-grant.cjs",
  "scripts/high-agency-lint-fp-check.cjs",
  "scripts/high-agency-monitor.cjs",
  "scripts/__tests__/high-agency-grant.test.cjs",
];

const MARKER_RE = /<!--\s*@high-agency:allow(?<attrs>[^>]*?)-->/i;

function loadConfig(projectDir) {
  const configPath = path.resolve(projectDir, ".nomark/config/high-agency-phrases.json");
  try {
    const raw = fs.readFileSync(configPath, "utf8");
    const parsed = JSON.parse(raw);
    return {
      phrases: Array.isArray(parsed.phrases) && parsed.phrases.length > 0
        ? parsed.phrases
        : DEFAULT_PHRASES,
      allowlist: Array.isArray(parsed.path_allowlist) && parsed.path_allowlist.length > 0
        ? parsed.path_allowlist
        : DEFAULT_ALLOWLIST,
      caseInsensitive: parsed.case_insensitive !== false,
    };
  } catch {
    return {
      phrases: DEFAULT_PHRASES,
      allowlist: DEFAULT_ALLOWLIST,
      caseInsensitive: true,
    };
  }
}

function normalisePath(p) {
  if (!p) return "";
  // Strip leading ./ and collapse absolute paths to repo-relative when
  // possible. The agent invocations usually pass repo-relative paths.
  let s = String(p).trim();
  if (s.startsWith("./")) s = s.slice(2);
  return s;
}

function isAllowlisted(filePath, allowlist) {
  const norm = normalisePath(filePath);
  if (!norm) return false;
  for (const prefix of allowlist) {
    if (norm === prefix) return true;
    if (norm.endsWith(`/${prefix}`)) return true;
    // prefix match — used for path stems like "tasks/proposals/charter-"
    if (norm.includes(prefix)) {
      // require the prefix to be at a path boundary OR be the full match
      const idx = norm.indexOf(prefix);
      const before = idx === 0 ? "/" : norm[idx - 1];
      if (before === "/" || idx === 0) return true;
    }
  }
  return false;
}

function isUnderClaudeDir(filePath) {
  const norm = normalisePath(filePath);
  // The gate's scope per FR-2: files under .claude/. Path may be absolute
  // (worktree-prefixed) or repo-relative.
  return /(^|\/)\.claude\//.test(norm);
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findPhraseMatches(content, phrases, caseInsensitive) {
  // Word-boundary match — substrings inside larger words do not trigger.
  // We use a custom boundary: the character immediately before and after
  // the phrase must NOT be a word character (alnum, underscore, or hyphen
  // inside a word). Newlines, spaces, punctuation are fine.
  const flags = caseInsensitive ? "gi" : "g";
  const hits = [];
  for (const phrase of phrases) {
    const re = new RegExp(escapeRegex(phrase), flags);
    let m;
    while ((m = re.exec(content)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      const before = start === 0 ? " " : content[start - 1];
      const after = end >= content.length ? " " : content[end];
      // boundary: alphanumeric or hyphen on either side = inside a larger word
      if (/[A-Za-z0-9_-]/.test(before) || /[A-Za-z0-9_-]/.test(after)) {
        continue;
      }
      hits.push({ phrase, index: start });
    }
  }
  return hits;
}

function parseMarker(content) {
  const m = content.match(MARKER_RE);
  if (!m) return null;
  const attrs = (m.groups && m.groups.attrs) || "";
  const ticketM = attrs.match(/ticket=([A-Za-z0-9-]+)/i);
  const expiresM = attrs.match(/expires=(\d{4}-\d{2}-\d{2})/);
  if (!ticketM || !expiresM) return null;
  return {
    ticket: ticketM[1],
    expires: expiresM[1],
  };
}

function markerIsActive(marker, nowIso) {
  if (!marker) return false;
  if (!marker.ticket || !marker.expires) return false;
  const today = nowIso.slice(0, 10);
  // Active if today <= expires (lexicographic comparison works on YYYY-MM-DD)
  return today <= marker.expires;
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes("high-agency-gate")) {
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const toolName = ctx.tool_name || "";
  if (toolName !== "Edit" && toolName !== "Write") {
    return { exitCode: 0 };
  }

  const toolInput = ctx.tool_input || {};
  const filePath = toolInput.file_path || "";

  // Extract the content the operation is introducing.
  // Write: content. Edit: new_string. (replace_all/old_string don't add new text.)
  let content = "";
  if (toolName === "Write") {
    content = toolInput.content || "";
  } else if (toolName === "Edit") {
    content = toolInput.new_string || "";
  }

  if (!content || !filePath) {
    return { exitCode: 0 };
  }

  if (!isUnderClaudeDir(filePath)) {
    // Gate scope per FR-2 is files under .claude/. README, source code,
    // and other repo files are governed by other hooks.
    return { exitCode: 0 };
  }

  const projectDir = env.CLAUDE_PROJECT_DIR || process.cwd();
  const cfg = loadConfig(projectDir);

  if (isAllowlisted(filePath, cfg.allowlist)) {
    return { exitCode: 0 };
  }

  const hits = findPhraseMatches(content, cfg.phrases, cfg.caseInsensitive);
  if (hits.length === 0) {
    return { exitCode: 0 };
  }

  // Check for an active marker.
  const marker = parseMarker(content);
  const now = new Date().toISOString();
  if (markerIsActive(marker, now)) {
    // Active marker present — pass with a one-line audit note to stderr.
    return {
      exitCode: 0,
      stderr: `[HIGH-AGENCY-GATE] active marker (ticket=${marker.ticket} expires=${marker.expires}) — phrase(s) ${hits.map(h => `"${h.phrase}"`).join(", ")} allowed in ${filePath}\n`,
    };
  }

  // Emit findings.
  let stderr = "";
  for (const h of hits) {
    stderr += `[HIGH-AGENCY-GATE] BLOCK: gated phrase "${h.phrase}" found in ${filePath} (index ${h.index}). CHARTER Article XII.1.\n`;
  }
  stderr +=
    `[HIGH-AGENCY-GATE] To allow: add an owner-approved marker:\n` +
    `[HIGH-AGENCY-GATE]   <!-- @high-agency:allow ticket=NOM-XXX expires=YYYY-MM-DD -->\n` +
    `[HIGH-AGENCY-GATE] See CHARTER Article XII / tasks/proposals/charter-article-xii.md.\n`;

  if (env.NOMARK_HIGH_AGENCY_DRY_RUN === "1") {
    // FP-check mode — report findings but don't block.
    return { exitCode: 0, stderr };
  }

  return { exitCode: 2, stderr };
}

const HOOK_ID = "high-agency-gate";
const HOOK_EVENTS = ["PreToolUse"];

// Export internals for unit testing without spawning the hook.
module.exports = {
  run,
  HOOK_ID,
  HOOK_EVENTS,
  loadConfig,
  isAllowlisted,
  isUnderClaudeDir,
  findPhraseMatches,
  parseMarker,
  markerIsActive,
  DEFAULT_PHRASES,
  DEFAULT_ALLOWLIST,
};

// Only run as a script.
if (require.main === module) {
  let input = "";
  try {
    input = fs.readFileSync(0, "utf8");
  } catch {
    process.exit(0);
  }
  const verdict = run(input);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}
