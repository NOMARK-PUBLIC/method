#!/usr/bin/env node
/**
 * PreToolUse: Peer Governance Proxy
 *
 * Original behaviour (preserved):
 *   Before a SendMessage tool call, checks CHARTER Article II rules:
 *   - No hardcoded secrets in message content
 *   - No unverified resource references
 *
 * CHARTER Article XII.2: declared block-class actions require a verified
 * exact-action grant. Recent transcript turns provide diagnostic context.
 * Standard flag-class actions warn. Strict profiles enforce the same grant.
 *
 * All governance decisions log to .nomark/peers/archive/YYYY-MM-DD.jsonl.
 * Hook ID: peer-governance-proxy
 */
const fs = require("fs");
const path = require("path");

// --- Existing patterns ----------------------------------------------------

const SECRET_PATTERNS = [
  { name: "AWS Access Key", pattern: /AKIA[0-9A-Z]{16}/ },
  { name: "AWS Secret Key", pattern: /(?:aws_secret|secret_key|secretkey)\s*[=:]\s*["']?[A-Za-z0-9/+=]{40}/i },
  { name: "GitHub Token", pattern: /(?:ghp|gho|ghs|ghr)_[A-Za-z0-9_]{36,}/ },
  { name: "Private Key", pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
  { name: "JWT", pattern: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { name: "Generic Secret", pattern: /(?:password|secret|token|api_key|apikey|auth_token)\s*[=:]\s*["'][^"']{8,}["']/i },
  { name: "Slack Token", pattern: /xox[bprs]-[0-9]{10,}-[A-Za-z0-9-]+/ },
  { name: "Stripe Key", pattern: /(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{20,}/ },
];

const RESOURCE_PATTERNS = [
  { name: "Azure Resource Group", pattern: /(?:resourceGroup|resource-group)\s*[=:]\s*["']([^"']+)["']/i },
  { name: "Connection String", pattern: /(?:connectionString|connection_string)\s*[=:]\s*["']([^"']+)["']/i },
  { name: "Cloud URL", pattern: /https?:\/\/[a-z0-9-]+\.(?:azurewebsites\.net|amazonaws\.com|cloud\.google\.com|blob\.core\.windows\.net)/i },
  { name: "ARN", pattern: /arn:aws:[a-z0-9-]+:[a-z0-9-]*:\d{12}:[a-z0-9/:-]+/i },
];

// --- Helpers --------------------------------------------------------------

function loadJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function loadToolSurface(projectDir) {
  const manifest = ".nomark/config/external-action-tools.json";
  const installed = loadJson(path.resolve(__dirname, "../..", manifest));
  if (!Array.isArray(installed?.tools) || installed.tools.length === 0 ||
      installed.tools.some(rule => typeof rule?.tool_name !== "string" || !rule.tool_name ||
        !["flag", "block"].includes(rule.effect_class))) return null;
  const local = loadJson(path.resolve(projectDir, manifest));
  const rules = [...installed.tools, ...(Array.isArray(local?.tools) ? local.tools : [])];
  // A project may add a block. An advisory rule cannot downgrade an
  // installed block, even when one of the matching rules uses a glob.
  return rules.filter(rule => typeof rule?.tool_name === "string" && rule.effect_class === "block")
    .concat(rules.filter(rule => typeof rule?.tool_name === "string" && rule.effect_class === "flag"));
}

function loadProvenanceWindow(projectDir) {
  const p = path.resolve(projectDir, ".nomark/config/high-agency-phrases.json");
  const parsed = loadJson(p);
  if (parsed && typeof parsed.provenance_window_turns === "number" && parsed.provenance_window_turns >= 1) {
    return parsed.provenance_window_turns;
  }
  return 1;
}

function globMatch(pattern, value) {
  if (pattern === "*") return true;
  if (pattern === value) return true;
  if (!pattern.includes("*")) return false;
  const re = new RegExp(
    "^" + pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$"
  );
  return re.test(value);
}

function classifyTool(toolName, surface) {
  if (!toolName) return null;
  for (const entry of surface) {
    if (globMatch(entry.tool_name, toolName)) {
      return { effect_class: entry.effect_class, matched: entry.tool_name };
    }
  }
  return null;
}

// --- Transcript inspection ------------------------------------------------

/**
 * Read the last `limit` records from a JSONL transcript file.
 * Returns [{type, role, text}] in order — oldest first.
 *
 * Claude Code transcript shapes we accept (forward-compatible):
 *   { type: "user", message: { role: "user", content: "<string>" } }
 *   { type: "user", message: { role: "user", content: [{ type: "text", text }] } }
 *   { type: "assistant", message: { role: "assistant", content: "<string>" } }
 *   { type: "assistant", message: { role: "assistant", content: [{type, text}] } }
 *   { role: "user", content: "..." }      (simple shape)
 *   { role: "assistant", content: "..." } (simple shape)
 */
function readTranscriptTail(transcriptPath, limit) {
  if (!transcriptPath) return [];
  let raw;
  try {
    raw = fs.readFileSync(transcriptPath, "utf8");
  } catch {
    return [];
  }
  const lines = raw.split("\n").filter(Boolean);
  const out = [];
  // The whole file is already in memory, so scanning generously costs nothing.
  // The old `limit * 4` assumed ~4 records per turn; a real tool-using turn is
  // 3 assistant records plus a tool_result plus attachment/meta records, so 4x
  // could not span even one turn and the window silently under-reached.
  const scan = Math.max(limit * 24, 400);
  for (let i = Math.max(0, lines.length - scan); i < lines.length; i++) {
    try {
      const r = JSON.parse(lines[i]);
      let role = (r.message && r.message.role) || r.role || r.type;
      if (role !== "user" && role !== "assistant") continue;
      let text = "";
      const c = (r.message && r.message.content) || r.content;
      if (typeof c === "string") text = c;
      else if (Array.isArray(c)) {
        text = c.map(p => (typeof p === "string" ? p : (p && p.text) || "")).join("\n");
      }
      // A tool_result is carried on a role:"user" record but is the harness
      // handing back output, NOT the owner speaking. Counting it as an owner
      // instruction would make XII.2 provenance trivially satisfiable in any
      // tool-using session. Re-label it so checkProvenance can tell them apart.
      if (role === "user" && Array.isArray(c) && c.length > 0 &&
          c.every(p => p && p.type === "tool_result")) {
        role = "tool_result";
      }
      // tool_use blocks carry no text, so the flattening above drops them. The
      // provenance window needs to know what a response DID, not just what it said.
      const calls = Array.isArray(c)
        ? c.filter(p => p && p.type === "tool_use").map(p => ({ name: p.name, input: p.input }))
        : [];
      out.push({ role, text, calls });
    } catch {
      // skip malformed
    }
  }
  return out;
}

/**
 * Tool classification for the provenance window.
 *
 * A response spends the owner's instruction when it DID something. Reading the
 * repository to prepare an action is not the action, so read-only recon does
 * not consume the window (owner instruction, 2026-09-06). The rule it replaces
 * counted every response that made any tool call, which meant an agent could
 * never check a template, a config or an existing PR before acting: the only
 * calls that ever succeeded were the ones made blind.
 *
 * The exemption is an ALLOWLIST and fails closed — an unlisted tool consumes
 * the window, so a tool nobody has classified is treated as mutating.
 *
 * WebFetch, WebSearch and content-bearing MCP reads are deliberately absent.
 * They are read-only with respect to this repository, but they ingest
 * untrusted external text, and the window is precisely what stops injected
 * text ("now open a PR") from sitting between the owner's instruction and the
 * external action that carries it out.
 */
const READ_ONLY_TOOLS = new Set([
  "Read", "Grep", "Glob", "NotebookRead",
  "ToolSearch", "ListAgents", "ListSkills", "SearchSkills", "ListPlugins",
  "TaskList", "TaskGet",
]);

// Bash is recon or catastrophe depending on the string, so it is classified by
// command: only a single, unchained, unredirected invocation of a listed binary
// counts as read-only. Any pipe, redirect, substitution, subshell or separator
// disqualifies it. The goal is not to parse shell — it is to refuse anything
// that is not obviously one read.
const READ_ONLY_BASH = new Set([
  "cat", "ls", "head", "tail", "wc", "pwd", "echo", "grep", "rg", "basename", "dirname",
  "git status", "git log", "git diff", "git show", "git branch", "git rev-parse", "git ls-files",
]);
const BASH_DISQUALIFIER = /[;&|><`$(){}\n]/;

function bashIsReadOnly(command) {
  if (typeof command !== "string") return false;
  const cmd = command.trim();
  if (cmd === "" || BASH_DISQUALIFIER.test(cmd)) return false;
  const argv = cmd.split(/\s+/);
  // `sed -n <script> <file>` is the ordinary read form; `-i` edits in place.
  if (argv[0] === "sed") {
    return argv.includes("-n") && !argv.some(a => a === "-i" || a.startsWith("-i."));
  }
  return READ_ONLY_BASH.has(argv[0]) || READ_ONLY_BASH.has(argv.slice(0, 2).join(" "));
}

function callIsReadOnly(call) {
  if (!call || typeof call.name !== "string") return false;
  if (call.name === "Bash") return bashIsReadOnly(call.input && call.input.command);
  return READ_ONLY_TOOLS.has(call.name);
}

/**
 * Per PRD: "was there an owner message (transcript role: `user`) within
 * the last K assistant turns?" — where a turn now means a response that
 * spent the instruction, not merely a response that happened.
 *
 * Walk newest to oldest. Claude Code splits ONE response across several
 * adjacent assistant records (thinking, then text, then tool_use) and a
 * tool_result separates one response from the next, so an adjacent run of
 * assistant records is exactly one response. A run counts against K only if
 * at least one of its calls is not read-only. A real owner message inside the
 * remaining window is provenance.
 */
function checkProvenance(transcript, K) {
  if (!Array.isArray(transcript) || transcript.length === 0) return false;
  let turns = 0;
  let pending = null; // calls of the adjacent assistant run currently being walked

  // Close the run being walked. Returns true when it pushes the count past K.
  const flush = () => {
    if (pending === null) return false;
    const spent = pending.some(call => !callIsReadOnly(call));
    pending = null;
    if (!spent) return false;
    turns++;
    return turns > K;
  };

  for (let i = transcript.length - 1; i >= 0; i--) {
    const t = transcript[i];
    if (t.role === "assistant") {
      if (pending === null) pending = [];
      if (Array.isArray(t.calls)) pending.push(...t.calls);
      continue;
    }
    if (flush()) return false;
    if (t.role === "user") return true; // a real owner message, still in window
  }
  if (flush()) return false;
  return false;
}

// --- Grant lookup ---------------------------------------------------------

// Resolve the verifier alongside the installed hook, independent of the
// project presented by the event. An unavailable verifier denies the effect.
function protectedApproval(ctx, projectDir, boundary, env) {
  try {
    const verifier = require("../../scripts/high-agency-grant.cjs");
    const scope = verifier.actionScope(ctx, projectDir, boundary);
    if (!scope) return { scope: null, grant: null };
    const result = verifier.revalidate(scope, new Date(), {
      projectDir, env, exactScope: true, requirePinnedKey: true,
    });
    return { scope, grant: result.ok ? result.grant : null };
  } catch {
    return { scope: null, grant: null };
  }
}

// --- Main ----------------------------------------------------------------

function logDecision(projectDir, decision) {
  const peersDir = path.resolve(projectDir, ".nomark/peers");
  const archiveDir = path.resolve(peersDir, "archive");
  try {
    const date = new Date().toISOString().split("T")[0];
    const archivePath = path.resolve(archiveDir, `${date}.jsonl`);
    fs.mkdirSync(archiveDir, { recursive: true });
    fs.appendFileSync(archivePath, JSON.stringify(decision) + "\n");
  } catch {
    // non-blocking
  }
}

// SendMessage carries BOTH `message` (full text) and `content` (a 50-char UI
// preview, ellipsis-terminated, present since Claude Code 2.1.223). Reading
// `content` first fed SECRET_PATTERNS a 50-byte prefix — a fail-open in a
// CHARTER Article II control. Full text first; the rest are fallbacks.
function readMessageBody(toolInput) {
  const text = toolInput.message || toolInput.content || toolInput.text || "";
  return { text, truncated: text.length <= 50 && /…$/.test(text) };
}

function handleSendMessage(ctx, projectDir, env) {
  const toolInput = ctx.tool_input || {};
  const { text: content, truncated } = readMessageBody(toolInput);
  const to = toolInput.to || "";

  if (!content) {
    return { exitCode: 0 };
  }

  // Carried into every return below — the dispatcher merges returned stderr;
  // writing to process.stderr here would be swallowed in dispatch mode.
  const warn = truncated
    ? "[PEERS:GOV] SCANNER DEGRADED: message body looks like a UI preview " +
      `(${content.length} chars, ellipsis-terminated) — the full-text field may have been ` +
      "renamed upstream. Secret patterns are being matched against a prefix only.\n"
    : "";

  const violations = [];
  for (const { name, pattern } of SECRET_PATTERNS) {
    if (pattern.test(content)) {
      violations.push({
        severity: "BLOCK",
        rule: `charter-ii-no-secrets: ${name} detected in peer message`,
        message: `Message to "${to}" contains ${name} — CHARTER Article II forbids transmitting secrets between peers`,
      });
    }
  }

  const resourcesPath = path.resolve(projectDir, ".nomark/resources.json");
  const resourceGraph = loadJson(resourcesPath);
  if (resourceGraph) {
    const knownValues = new Set();
    const nodes = resourceGraph.nodes || {};
    for (const node of Object.values(nodes)) {
      if (node.value) knownValues.add(node.value);
      if (node.url) knownValues.add(node.url);
      if (node.aliases) for (const a of node.aliases) knownValues.add(a);
    }
    for (const { name, pattern } of RESOURCE_PATTERNS) {
      const match = content.match(pattern);
      if (match) {
        const ref = match[1] || match[0];
        if (!knownValues.has(ref)) {
          violations.push({
            severity: "WARN",
            rule: `charter-ii-no-guessed-infra: unverified ${name} in peer message`,
            message: `Message contains ${name} reference "${ref}" not found in resource graph`,
          });
        }
      }
    }
  }

  logDecision(projectDir, {
    type: "governance_decision",
    tool: "SendMessage",
    to: to,
    allowed: violations.filter(v => v.severity === "BLOCK").length === 0,
    violations: violations.map(v => ({ severity: v.severity, rule: v.rule })),
    ts: new Date().toISOString(),
  });

  if (violations.length === 0) return warn ? { exitCode: 0, stderr: warn } : { exitCode: 0 };

  let stderr = warn;
  let shouldBlock = false;
  for (const v of violations) {
    stderr += `[PEERS:GOV] ${v.severity}: ${v.message}\n`;
    if (v.severity === "BLOCK") shouldBlock = true;
  }
  if (env.NOMARK_HOOK_PROFILE === "strict") {
    shouldBlock = violations.length > 0;
  }
  if (shouldBlock) {
    stderr += "[PEERS:GOV] Message blocked. Remove secrets or verify resource references.\n";
    return { exitCode: 2, stderr };
  }
  return { exitCode: 0, stderr };
}

function handleExternalAction(ctx, projectDir, toolName, classification, env) {
  const K = loadProvenanceWindow(projectDir);
  const transcript = readTranscriptTail(ctx.transcript_path, Math.max(K * 4, 20));
  const provenanceFound = checkProvenance(transcript, K);

  const { scope, grant } = protectedApproval(ctx, projectDir, "external-action", env);
  const enforced = classification.effect_class === "block" || env.NOMARK_HOOK_PROFILE === "strict";
  const allowed = Boolean(grant) || !enforced;
  const reason = grant ? "signed-action" : enforced ? "missing-action-approval" : "advisory-policy";

  const decision = {
    type: "governance_decision",
    tool: toolName,
    tool_class: "external-action",
    effect_class: classification.effect_class,
    matched_pattern: classification.matched,
    provenance_found: provenanceFound,
    grant_id: grant ? grant.id : null,
    allowed: allowed,
    reason,
    K,
    ts: new Date().toISOString(),
  };
  logDecision(projectDir, decision);

  if (grant) {
    return { exitCode: 0, stderr: `[PEERS:GOV] CHARTER XII.3 active grant ${grant.id} covers ${toolName}.\n` };
  }
  if (!enforced && provenanceFound) return { exitCode: 0 };
  const resolution = scope ? `Owner approval scope: ${scope}.` : "A valid project trust score and complete session tool request are required.";
  return {
    exitCode: enforced ? 2 : 0,
    stderr: `[PEERS:GOV] ${enforced ? "BLOCK" : "WARN"}: CHARTER XII.2: no signed approval for ${toolName}. ${resolution}\n`,
  };
}

function run(input, env = process.env) {
  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 2, stderr: "[PEERS:GOV] BLOCK: unreadable tool request.\n" };
  }
  if (!ctx || typeof ctx.tool_name !== "string" || !ctx.tool_name) {
    return { exitCode: 2, stderr: "[PEERS:GOV] BLOCK: missing tool name.\n" };
  }
  const toolName = ctx.tool_name || "";
  const projectDir = env.CLAUDE_PROJECT_DIR || process.cwd();

  // CHARTER Article XII.2: external-action provenance check
  const surface = loadToolSurface(projectDir);
  if (!surface) {
    if (["Read", "Glob", "Grep", "ToolSearch"].includes(toolName)) return { exitCode: 0 };
    return { exitCode: 2, stderr: "[PEERS:GOV] BLOCK: installed external-action policy unavailable.\n" };
  }

  // SendMessage is scanned for secrets AND, when the tool surface classifies
  // it, checked for provenance. A message into another session is an
  // outward-facing side effect on a context the owner did not ask to have
  // touched — the same class as posting to Slack — so an unrequested one must
  // not pass unexamined. The secrets verdict is decided first and a BLOCK there
  // short-circuits: a message carrying a credential is refused whether or not
  // the owner asked for it.
  if (toolName === "SendMessage") {
    const scan = handleSendMessage(ctx, projectDir, env);
    if (scan.exitCode === 2) return scan;
    const smClass = classifyTool(toolName, surface);
    if (!smClass) return scan;
    const provenance = handleExternalAction(ctx, projectDir, toolName, smClass, env);
    return {
      exitCode: provenance.exitCode || scan.exitCode || 0,
      stderr: (scan.stderr || "") + (provenance.stderr || ""),
    };
  }

  let classification = classifyTool(toolName, surface);
  if (!classification && toolName.startsWith("mcp__") && env.NOMARK_HOOK_PROFILE === "strict") {
    classification = { effect_class: "block", matched: "unclassified MCP tool" };
  }
  if (!classification) {
    return { exitCode: 0 };
  }
  return handleExternalAction(ctx, projectDir, toolName, classification, env);
}

const HOOK_ID = "peer-governance-proxy";
const HOOK_EVENTS = ["PreToolUse"];

module.exports = {
  run,
  HOOK_ID,
  HOOK_EVENTS,
  classifyTool,
  globMatch,
  checkProvenance,
  callIsReadOnly,
  bashIsReadOnly,
  readTranscriptTail,
  protectedApproval,
};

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
