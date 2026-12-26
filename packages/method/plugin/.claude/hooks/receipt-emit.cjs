#!/usr/bin/env node
/**
 * SessionStart/Stop hook: Receipt Emit — nep/2.0-draft.1 session receipts.
 *
 * Captures non-consequential historical session evidence in a receipt on
 * the NEW receipt stream (.nomark/receipts/<receipt_id>.jsonl), inventoried
 * by the nep/1.1 anchor stream. The live evidence chain under
 * .nomark/evidence/ is never read or written by this hook and its lock is
 * never taken — all locking is per-receipt-file inside the SDK store (O12).
 *
 * Hard gates:
 *   - The entire hook is a no-op unless NOMARK_RECEIPTS=1 (opt-in until UAT).
 *   - The built SDK is required lazily from
 *     <CLAUDE_PROJECT_DIR>/packages/sdk/packages/sdk/dist/index.cjs and its
 *     absence appends a diagnostic (single crypto path — the hook never signs).
 *   - Top-level try/catch exiting 0: a throwing SDK, a stale .open-* state
 *     file, or a lock timeout never blocks a live session; failures append a
 *     diagnostic line to .nomark/receipts/hook-errors.log and stand down.
 *
 * Authority capture: a blanket grant remains historical evidence only. It
 * never supplies an independently signed exact-action authority proof, so
 * these after-the-fact session receipts verify INCOMPLETE. Freeform grants
 * here are scoped to non-consequential session evidence, never a runtime gate.
 *
 * Cross-process note: the SDK envelope emitter cannot resume a stream in a
 * second process, so SessionStart captures authority + session bounds in
 * .nomark/receipts/.open-<session_id> and the full envelope (proposal →
 * receipt closure + anchor append) is emitted at Stop from that captured
 * state. State older than 24h or referencing an existing receipt is
 * discarded, never resumed.
 *
 * Hook ID: receipt-emit
 * Off-switch: unset NOMARK_RECEIPTS (primary); NOMARK_DISABLED_HOOKS=receipt-emit
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const HOOK_ID = "receipt-emit";
const STATE_VERSION = "receipt-emit/1";
const STATE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_COMMITS = 200;
const SPAWN_TIMEOUT_MS = 8000;

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {}
  try {
    return fs.readFileSync("/dev/stdin", "utf8");
  } catch {}
  return "";
}

function logError(root, message) {
  try {
    const dir = path.join(root, ".nomark", "receipts");
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(
      path.join(dir, "hook-errors.log"),
      `${new Date().toISOString()} ${HOOK_ID} ${message}\n`
    );
  } catch {
    // stand down — diagnostics must never block a live session either
  }
}

function sanitizeSessionId(raw) {
  const cleaned = String(raw || "")
    .replace(/[^A-Za-z0-9._-]/g, "-")
    .replace(/^\.+/, "")
    .slice(0, 80);
  return cleaned.length > 0 ? cleaned : "unknown";
}

function statePath(root, sessionId) {
  return path.join(root, ".nomark", "receipts", `.open-${sessionId}`);
}

function loadSdk(root) {
  const entry = path.join(root, "packages/sdk/packages/sdk/dist/index.cjs");
  if (!fs.existsSync(entry)) {
    logError(root, "sdk unavailable: receipt capture skipped (build @nomark-ai/protocol and @nomark-ai/sdk)");
    return null;
  }
  try {
    return require(entry);
  } catch (err) {
    logError(root, `sdk require failed: ${err && err.message ? err.message : String(err)}`);
    return null;
  }
}

function git(root, args) {
  try {
    const res = spawnSync("git", args, {
      cwd: root,
      encoding: "utf8",
      timeout: SPAWN_TIMEOUT_MS,
    });
    if (res.status !== 0 || typeof res.stdout !== "string") return null;
    return res.stdout.trim();
  } catch {
    return null;
  }
}

function gitHead(root) {
  return git(root, ["rev-parse", "HEAD"]);
}

function commitsSince(root, startCommit, endCommit) {
  if (!startCommit || !endCommit || startCommit === endCommit) return [];
  const out = git(root, ["rev-list", `--max-count=${MAX_COMMITS}`, `${startCommit}..${endCommit}`]);
  if (!out) return [];
  return out.split("\n").map((line) => line.trim()).filter(Boolean);
}

/** Verify authority for this session-evidence receipt through the installed
 * manager. The scope is unrelated to permissions for downstream effects. */
function sessionEvidenceGrant(root, rawSessionId, env) {
  if (typeof rawSessionId !== "string" || !rawSessionId.trim()) return null;
  try {
    const manager = require("../../scripts/high-agency-grant.cjs");
    const request = { session_id: rawSessionId, tool_name: "SessionStart", tool_input: {} };
    const scope = manager.actionScope(request, root, "session-evidence");
    if (!scope) return null;
    return manager.active(scope, new Date(), { projectDir: root, env, exactScope: true, requirePinnedKey: true });
  } catch {
    return null;
  }
}

function discardState(root, file, reason) {
  try {
    fs.unlinkSync(file);
  } catch {}
  logError(root, `state discarded (${reason}): ${path.basename(file)}`);
}

function receiptIsClosed(root, receiptId) {
  try {
    const file = path.join(root, ".nomark", "receipts", `${receiptId}.jsonl`);
    const lines = fs.readFileSync(file, "utf8").split("\n").filter((line) => line.trim().length > 0);
    if (lines.length === 0) return false;
    const last = JSON.parse(lines[lines.length - 1]);
    return last && last.type === "receipt";
  } catch {
    return false;
  }
}

/** Staleness rule: >24h old or referencing a receipt already on disk → discard, never resume. */
function readState(root, sessionId) {
  const file = statePath(root, sessionId);
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return null;
  }
  if (Date.now() - stat.mtimeMs > STATE_MAX_AGE_MS) {
    discardState(root, file, "older than 24h");
    return null;
  }
  let state;
  try {
    state = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    discardState(root, file, "unparseable");
    return null;
  }
  if (!state || typeof state !== "object" || state.version !== STATE_VERSION) {
    discardState(root, file, "unknown state version");
    return null;
  }
  if (typeof state.receipt_id === "string" && state.receipt_id.length > 0) {
    // A one-shot emitter cannot resume a stream another process opened; a
    // closed receipt must never be reopened. Both cases: discard.
    const reason = receiptIsClosed(root, state.receipt_id)
      ? `references closed receipt ${state.receipt_id}`
      : `references receipt ${state.receipt_id} this process cannot resume`;
    discardState(root, file, reason);
    return null;
  }
  return state;
}

function onSessionStart(root, sessionId, rawSessionId, env) {
  if (readState(root, sessionId) !== null) return; // fresh open state — idempotent
  const grant = sessionEvidenceGrant(root, rawSessionId, env);
  const state = {
    version: STATE_VERSION,
    session_id: sessionId,
    opened_at: new Date().toISOString(),
    receipt_id: null,
    start_commit: gitHead(root),
    authority: grant
      ? {
          basis: "grant",
          grant: {
            id: grant.id,
            ts: typeof grant.ts === "string" ? grant.ts : null,
            expiry: grant.expiry,
            scope: Array.isArray(grant.scope) ? grant.scope.map(String) : ["*"],
            reason: typeof grant.reason === "string" ? grant.reason : "high-agency grant",
          },
        }
      : { basis: "unattested_session", grant: null },
  };
  const file = statePath(root, sessionId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

async function onStop(root, sessionId, rawSessionId, env, sdk) {
  const state = readState(root, sessionId);
  if (state === null) return; // nothing open for this session
  const file = statePath(root, sessionId);
  try {
    const closedAt = new Date().toISOString();
    const endCommit = gitHead(root);
    const commits = commitsSince(root, state.start_commit, endCommit);
    const principalId = `agent:claude-code:${sessionId}`;

    const capturedId = state.authority?.basis === "grant" ? state.authority.grant?.id : null;
    const liveGrant = capturedId ? sessionEvidenceGrant(root, rawSessionId, env) : null;
    const grantCapture = liveGrant && liveGrant.id === capturedId ? {
      id: liveGrant.id, ts: liveGrant.ts, expiry: liveGrant.expiry, scope: liveGrant.scope, reason: liveGrant.reason,
    } : null;
    let authority = {};
    let grants = [];
    if (grantCapture && typeof grantCapture.id === "string") {
      const decisionId = `decision:hag-${grantCapture.id}`;
      authority = { authorization_ids: [grantCapture.id], decision_id: decisionId };
      grants = [
        {
          authorization_id: grantCapture.id,
          principal_id: principalId,
          decision_id: decisionId,
          tools: ["claude-code"],
          actions: ["session"],
          resources: [`repo:${root}`],
          valid_from: grantCapture.ts || state.opened_at,
          valid_to: grantCapture.expiry,
          revoked_at: null,
          reason: grantCapture.reason || "high-agency grant",
        },
      ];
    }

    const commitRange = `${state.start_commit || "none"}..${endCommit || "none"}`;
    const result = await sdk.authorize(
      {
        principal: { id: principalId, kind: "agent" },
        action: {
          tool: "claude-code",
          action: "session",
          resource: `repo:${root}`,
          intent: `non-consequential session evidence: Claude Code session ${sessionId}`,
          request: {
            capture_scope: "non_consequential_session_evidence",
            session_id: sessionId,
            opened_at: state.opened_at,
            closed_at: closedAt,
            start_commit: state.start_commit,
            end_commit: endCommit,
          },
        },
        authority,
        evidence: [
          { kind: "session_capture_non_consequential", ref: sessionId, content: { captured_grant: grantCapture } },
          {
            kind: "git_commits",
            ref: commitRange,
            content: { commits },
          },
        ],
      },
      { root, grants, session_ref: sessionId }
    );

    const receipt = result.receipt;
    if (result.decision === "ALLOW") {
      receipt.recordExecution({
        status: "succeeded",
        artifacts: commits.map((sha) => ({ kind: "git_commit", ref: sha, sha256: sha256Hex(sha) })),
        summary: { commit_count: commits.length, commit_range: commitRange },
      });
    }
    // Without an ALLOW there is nothing to honestly record as executed under
    // this envelope: close() records the blocked spine and a DENY receipt.
    receipt.close({ verification: null });
  } finally {
    // Never resume: the state is consumed by this attempt, success or not.
    try {
      fs.unlinkSync(file);
    } catch {}
  }
}

const HOOK_EVENTS = ["SessionStart", "Stop"];

async function run(input, env = process.env) {
  const silent = { exitCode: 0 };
  // Kill switch first: with the env unset this hook is a total no-op —
  // nothing read, nothing written, exit 0.
  if (env.NOMARK_RECEIPTS !== "1") return silent;
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) return silent;

  const root = path.resolve(env.CLAUDE_PROJECT_DIR || process.cwd());
  try {
    let ctx;
    try {
      ctx = JSON.parse(input);
    } catch {
      return silent; // empty or malformed hook payload — noise, not an error
    }
    if (!ctx || typeof ctx !== "object") return silent;
    const event = ctx.hook_event_name;
    if (event !== "SessionStart" && event !== "Stop") return silent;

    const sdk = loadSdk(root);
    if (sdk === null) return silent;

    const rawSessionId = ctx.session_id || env.CLAUDE_SESSION_ID;
    const sessionId = sanitizeSessionId(rawSessionId);
    if (event === "SessionStart") {
      onSessionStart(root, sessionId, rawSessionId, env);
    } else {
      await onStop(root, sessionId, rawSessionId, env, sdk);
    }
  } catch (err) {
    logError(root, err && err.message ? err.message : String(err));
  }
  return silent;
}

if (require.main === module) {
  run(readStdin())
    .catch(() => {})
    .then(() => process.exit(0));
} else {
  module.exports = { run, HOOK_ID, HOOK_EVENTS };
}
