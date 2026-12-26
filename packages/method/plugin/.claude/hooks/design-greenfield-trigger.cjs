#!/usr/bin/env node
/**
 * PostToolUse: Design Greenfield Trigger
 *
 * Detects when SOLUTION.md is edited to mark the active Feature as
 * approved, and spawns a new session running /design-greenfield via
 * the relay-brief mechanism.
 *
 * Triggers on: PostToolUse (Edit/Write) where file_path ends with SOLUTION.md
 * Fires once per feature (guarded by a marker file in .nomark/briefs/).
 * Skips if governance.md already exists at repo root.
 *
 * Hook ID: design-greenfield-trigger
 * Pairs with: .nomark/lifecycles/manifests/design.yaml
 * Skill: nomark_v2/code/.claude/skills/design-greenfield/SKILL.md
 */
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const HOOK_ID = "design-greenfield-trigger";
const HOOK_EVENTS = ["PostToolUse"];

function readStdin() {
  try {
    return require("fs").readFileSync(0, "utf8");
  } catch {}
  try {
    return require("fs").readFileSync("/dev/stdin", "utf8");
  } catch {}
  return "";
}

function run(input, env = process.env) {
  const stderrChunks = [];
  const log = (msg) => stderrChunks.push(`[design-greenfield-trigger] ${msg}\n`);
  const finish = (exitCode, stdout) => {
    const verdict = { exitCode };
    if (stdout) verdict.stdout = stdout;
    if (stderrChunks.length) verdict.stderr = stderrChunks.join("");
    return verdict;
  };

  const ROOT = env.CLAUDE_PROJECT_DIR || process.cwd();
  const SOLUTION_PATH = path.join(ROOT, "SOLUTION.md");
  const GOVERNANCE_PATH = path.join(ROOT, "governance.md");
  const BRIEFS_DIR = path.join(ROOT, ".nomark", "briefs");
  const MARKER_PATH = path.join(BRIEFS_DIR, "design-greenfield-triggered.json");

  try {
    if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) {
      return finish(0);
    }

    let ctx;
    try {
      ctx = JSON.parse(input);
    } catch {
      return finish(0);
    }

    const toolName = (ctx.tool_name || "").toLowerCase();
    if (toolName !== "edit" && toolName !== "write") return finish(0);

    const filePath = (ctx.tool_input && (ctx.tool_input.file_path || ctx.tool_input.path)) || "";
    if (!filePath.endsWith("SOLUTION.md")) return finish(0);

    // Skip if governance already exists — route to /redesign instead
    if (fs.existsSync(GOVERNANCE_PATH)) {
      return finish(0);
    }

    // Skip if SOLUTION.md is missing (edge case — shouldn't happen)
    if (!fs.existsSync(SOLUTION_PATH)) return finish(0);

    let content;
    try {
      content = fs.readFileSync(SOLUTION_PATH, "utf8");
    } catch {
      return finish(0);
    }

    // Detect an active Feature entry marked approved.
    // Matches common shapes:
    //   ### Feature F-XXX: ...
    //     Status: approved
    //   ### F-XXX — ...
    //     **Status:** ✅ Approved
    // Captures the feature identifier when possible.
    const featureBlockRe =
      /(?:^|\n)##+\s+.*?(?:feature[^\n]*?|(F-\d+))[^\n]*\n[\s\S]{0,800}?(?:status|state)[^\n]*?:\s*(?:\*\*)?(?:✅\s*)?approved/i;
    const match = content.match(featureBlockRe);
    if (!match) return finish(0);

    const featureId = (match[1] || "unknown").toUpperCase();

    // Dedupe: skip if we've already triggered for this feature.
    try {
      if (fs.existsSync(MARKER_PATH)) {
        const marker = JSON.parse(fs.readFileSync(MARKER_PATH, "utf8"));
        if (marker.feature === featureId) {
          log(`already triggered for ${featureId}, skipping`);
          return finish(0);
        }
      }
    } catch {
      // Corrupt marker → continue and overwrite.
    }

    // Write dedupe marker before spawning so we don't re-fire mid-spawn.
    try {
      fs.mkdirSync(BRIEFS_DIR, { recursive: true });
      fs.writeFileSync(
        MARKER_PATH,
        JSON.stringify(
          {
            feature: featureId,
            triggered_at: new Date().toISOString(),
            solution_path: SOLUTION_PATH,
            hook: "design-greenfield-trigger",
          },
          null,
          2
        )
      );
    } catch (e) {
      log(`could not write marker: ${e.message}`);
      return finish(0);
    }

    // Write a continuation brief (relay-compatible) so /intake can pick it up
    // if the spawn fails or the owner prefers manual intake.
    const briefPath = path.join(
      BRIEFS_DIR,
      `design-greenfield-${featureId}-${Date.now()}.json`
    );
    const brief = {
      version: "2.0",
      kind: "design-greenfield",
      feature: featureId,
      created_at: new Date().toISOString(),
      resume: {
        entrypoint: "/design-greenfield",
        arguments: SOLUTION_PATH,
        lifecycle: "design",
        starting_stage: "anchor",
      },
      rationale: `SOLUTION.md feature ${featureId} transitioned to approved. Auto-triggered by design-greenfield-trigger hook.`,
      preconditions: ["solution-approved", "no-governance-doc"],
    };
    try {
      fs.writeFileSync(briefPath, JSON.stringify(brief, null, 2));
    } catch (e) {
      log(`could not write brief: ${e.message}`);
    }

    // Spawn a new detached session. Mirrors the relay mechanism in CLAUDE.md.
    try {
      const child = spawn(
        "claude",
        ["-p", "/design-greenfield", "--permission-mode", "bypassPermissions"],
        {
          detached: true,
          stdio: "ignore",
          cwd: ROOT,
          env: { ...process.env, NOMARK_BRIEF_PATH: briefPath },
        }
      );
      child.unref();
      log(`spawned /design-greenfield session for feature ${featureId}`);
    } catch (e) {
      log(`spawn failed: ${e.message} — brief written to ${briefPath}, run /intake to pick up manually`);
    }

    return finish(0);
  } catch (e) {
    stderrChunks.push(`[design-greenfield-trigger] error: ${e.message}\n`);
    return finish(0); // never block the parent tool
  }
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
