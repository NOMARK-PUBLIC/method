#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 NOMARK
// SPDX-License-Identifier: Apache-2.0
/**
 * @nomark-ai/method — init script.
 *
 * Drops the standalone Nomark harness into the target project.
 * Zero runtime dependencies. Pure Node built-ins.
 *
 * Intent: install the harness into a project without losing project state that
 *   is already there (resource graph, config, CLAUDE.md, an edited charter).
 * Failure Mode: fails closed. Without --force it exits 1 when the target already
 *   has .claude/ or .nomark/ and writes nothing. With --force each existing file
 *   that differs is copied to .nomark/init-backup/<UTC timestamp>/<same path>
 *   before it is replaced; if that copy throws, the run stops before that file is
 *   overwritten (files already replaced have their originals in the backup).
 * Trust Boundary: writes into the caller's project (CHARTER.md, CLAUDE.md,
 *   AGENTS.md, GEMINI.md, .claude/CLAUDE.md, .nomark/, scripts/, docs/).
 *   Existing AGENTS.md and GEMINI.md belong to the project, even with --force.
 *   It reads the project only to
 *   detect existing files, compare a file it is about to replace, and append its
 *   block to .gitignore; an existing SOLUTION.md / progress.md is never replaced.
 * Validation: node scripts/test-init.cjs (from this package) prints PASS; its
 *   --force case asserts the originals are recoverable from the backup.
 *
 * Usage:
 *   npx @nomark-ai/method init [target]
 *   npx @nomark-ai/method init --force
 *   npx @nomark-ai/method upgrade [target] [--json]
 *   npx @nomark-ai/method doctor [target] [--project] [--json]
 *   npx @nomark-ai/method handoff STORY-ID [target] [--json]
 *   npx @nomark-ai/method --help
 */
const fs = require("fs");
const path = require("path");
const crypto = require("node:crypto");
const { execFileSync } = require("child_process");

const VERSION = require("../package.json").version;
const security = require("./secure-onboarding.cjs");
const state = require("./project-state.cjs");
const HARNESS_DIR = path.resolve(__dirname, "..", "harness");
// Package root: ships .claude-plugin/marketplace.json + plugin/ (the built payload).
const PLUGIN_DIST_DIR = path.resolve(__dirname, "..");
const MARKETPLACE_NAME = "nomark-method-marketplace";
const PLUGIN_NAME = "nomark-method";
const PLUGIN_ID = `${PLUGIN_NAME}@${MARKETPLACE_NAME}`;
// The plugin OWNS the .claude execution surface (skills/agents/hooks/commands +
// their scripts). The bootstrapper scaffolds project-local state and installs
// the plugin — it never hand-copies that surface (that was the forgotten-copy
// failure class dec-005 killed). CLAUDE.md is project memory, not a plugin
// component, so it is scaffolded from harness/.claude/CLAUDE.md separately.
const HARNESS_SKIP_TOP = new Set([".claude"]);

function parseArgs(argv) {
  const args = { command: null, target: null, force: false, help: false, json: false, projectOnly: false, policy: null };
  const rest = [];
  const unknownOptions = [];
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") args.help = true;
    else if (arg === "--force" || arg === "-f") args.force = true;
    else if (arg === "--json") args.json = true;
    else if (arg === "--project") {
      if (args.projectOnly) throw new Error("doctor accepts --project once");
      args.projectOnly = true;
    }
    else if (arg === "--policy") {
      if (args.policy || !argv[index + 1] || argv[index + 1].startsWith("-")) throw new Error("--policy requires one operator policy file");
      args.policy = argv[++index];
    }
    else if (arg === "--version" || arg === "-v") {
      console.log(VERSION);
      process.exit(0);
    } else if (!arg.startsWith("-")) rest.push(arg);
    else unknownOptions.push(arg);
  }
  if (args.projectOnly && rest[0] !== "doctor") throw new Error("--project is only valid with doctor");
  if (rest[0] === "handoff") {
    if ((!rest[1] && !args.help) || rest.length > 3 || args.force || args.policy || unknownOptions.length) {
      throw new Error("Usage: nomark handoff STORY-ID [target] [--json]");
    }
    args.command = "handoff";
    args.storyId = rest[1];
    args.target = rest[2] || ".";
  } else if (rest[0] === "upgrade") {
    args.command = "upgrade";
    args.target = rest[1] || ".";
    if (rest.length > 2 || args.force || args.policy || unknownOptions.length) throw new Error("upgrade accepts one target and --json");
  } else if (rest[0] === "doctor") {
    args.command = "doctor";
    args.target = rest[1] || ".";
    if (rest.length > 2 || args.force || args.policy || unknownOptions.length) throw new Error("doctor accepts one target, --project and --json; it never installs or overwrites files");
  } else if (rest.length > 0 && (rest[0] === "init" || rest[0] === "install")) {
    args.command = "init";
    args.target = rest[1] || ".";
  } else if (rest.length > 0) {
    args.target = rest[0];
    args.command = "init";
  } else {
    args.command = "init";
    args.target = ".";
  }
  if (args.command === "init" && (unknownOptions.length || args.json || rest.length > (["install", "init"].includes(rest[0]) ? 2 : 1))) throw new Error("init accepts one target, --policy <file> and --force");
  return args;
}

function printHelp() {
  console.log(`
@nomark-ai/method v${VERSION}

The Nomark Method — shared project guidance, portable story handoffs and a Claude Code plugin.

Usage:
  npx @nomark-ai/method init [target]   Install the harness into target dir (default: current dir)
  npx @nomark-ai/method doctor --project [target]
                                        Check the project and Secure configuration after install
  npx @nomark-ai/method doctor [target] Also check the managed owner public key for protected actions
  npx @nomark-ai/method upgrade [target] [--json]
                                        Replace Method-owned files in an installed project
  npx @nomark-ai/method handoff STORY-ID [target] [--json]
                                        Read the handoff for a story in the target project
  npx @nomark-ai/method --version       Print version
  npx @nomark-ai/method --help          Show this help

Options:
  --force, -f    Overwrite existing .claude/ or .nomark/ in target (originals that
                 differ are saved to .nomark/init-backup/<timestamp>/ first)
  --policy FILE  Reviewed policy for first installation (or set NOMARK_SECURE_POLICY_FILE)
  --json         Print doctor diagnostics, an upgrade report or a story handoff as JSON

What it does (one command):
  1. Secure        Provision the approved runtime and reviewed project policy
  2. Scaffold      Project state, scripts and shared guidance. Create AGENTS.md and
                   GEMINI.md when absent. Existing project instructions in those files are kept.
  3. Register      claude plugin marketplace add  (private, local-path marketplace)
  4. Install       claude plugin install ${PLUGIN_ID} --scope project

The skills/agents/hooks/commands ship AS the ${PLUGIN_NAME} plugin (no hand-copied
harness surface). If the claude CLI is absent, the two commands are printed to run
manually.

Standalone — no telemetry, no portfolio sync, no phone-home.
Learn the loop, then read CHARTER.md.
`);
}

/** Read-only structural diagnostics. Configuration presence is not host custody,
 * policy approval or evidence that installed hooks run in a live session. */
function doctor(targetArg, jsonOutput, projectOnly) {
  const target = path.resolve(process.cwd(), targetArg);
  const checks = {
    target: { status: "unavailable" },
    secure_module: { status: "unavailable" },
    secure_policy: { status: "unavailable", approval: "unverified" },
    owner_public_key: { status: "unavailable", source: "managed_environment" },
  };
  let targetExists = false;
  try {
    targetExists = fs.statSync(target).isDirectory();
    if (targetExists) checks.target = { status: "ready" };
  } catch { /* unavailable target stays visible */ }

  if (targetExists) {
    try {
      const bridge = require(path.join(PLUGIN_DIST_DIR, "plugin", ".claude", "hooks", "secure-dispatch.cjs"));
      const env = { ...process.env, CLAUDE_PROJECT_DIR: target };
      const pre = bridge.loadSecureRuntime(env, "PreToolUse");
      const post = bridge.loadSecureRuntime(env, "PostToolUse");
      if (typeof pre.secure?.runPreToolUse !== "function" || typeof post.secure?.evaluatePostToolUse !== "function") throw new Error("Mandatory Pre/Post APIs unavailable");
      checks.secure_module = { status: "ready", via: pre.via, post_via: post.via };
      const result = bridge.loadProjectPolicy(target, pre.secure);
      checks.secure_policy = result.policy
        ? { status: "locally_valid", version: result.policy.version, path: result.path, approval: "unverified" }
        : { status: "unavailable", approval: "unverified", reason: result.err || "An explicit version-1 project policy is required." };
    } catch (err) { checks.secure_module = { status: "unavailable", reason: err.message }; }
  }

  const pem = process.env.NOMARK_OWNER_PUBLIC_KEY_PEM;
  if (typeof pem === "string" && pem.trim()) {
    try {
      const text = pem.trim();
      if (!/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----$/.test(text)) throw new Error("expected SPKI public PEM");
      const key = crypto.createPublicKey({ key: text, format: "pem", type: "spki" });
      if (key.asymmetricKeyType !== "ed25519") throw new Error("expected ed25519");
      checks.owner_public_key = { status: "ready", source: "managed_environment", algorithm: "ed25519" };
    } catch { checks.owner_public_key = { status: "invalid", source: "managed_environment", reason: "Managed issuer must be an Ed25519 SPKI PUBLIC KEY PEM." }; }
  }

  if (targetExists) Object.assign(checks, state.runtimeChecks(target));
  const blocked = Object.entries(checks).filter(([name, check]) =>
    !["target", "secure_module", "secure_policy", "owner_public_key"].includes(name) && state.blocksReadiness(name, check));
  const secureReady = checks.target.status === "ready" &&
    checks.secure_module.status === "ready" && checks.secure_policy.status === "locally_valid";
  const projectReady = secureReady && blocked.length === 0;
  const configurationReady = projectReady && checks.owner_public_key.status === "ready";
  const nextSteps = [];
  if (!targetExists) {
    nextSteps.push("Select an existing project directory.");
  } else if (!secureReady) {
    nextSteps.push("Run nomark init with --policy <file> on a clean target, or reconcile and review the existing project policy before running init --force.");
  }
  if (blocked.some(([name]) => name !== "key_material")) {
    nextSteps.push("Run nomark upgrade on the project to restore Method-owned files and ignore rules.");
  }
  if (checks.owner_public_key.status === "invalid" || (!projectOnly && checks.owner_public_key.status === "unavailable")) {
    nextSteps.push("For protected actions, have the managed launcher supply the issuer’s Ed25519 public key through NOMARK_OWNER_PUBLIC_KEY_PEM. See docs/reference/protected-action-approval.md in the installed project.");
  }
  if (!projectOnly) {
    nextSteps.push("Verify policy approval, protected key/policy custody and live hook enforcement separately before consequential work.");
  }
  const result = {
    command: "doctor", version: VERSION, target, read_only: true,
    scope: projectOnly ? "project" : "full", project_configuration_ready: projectReady,
    configuration_ready: configurationReady, checks,
    policy_approval: "unverified", protected_custody: "unverified", live_enforcement: "unverified",
    next_steps: nextSteps,
  };
  if (jsonOutput) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`NOMARK doctor v${VERSION}: ${target}`);
    if (projectOnly) {
      console.log(`Project and Secure configuration ready: ${projectReady ? "yes" : "no"} (structural assets only)`);
      console.log(`Protected-action configuration ready: ${configurationReady ? "yes" : "no"} (includes the managed owner public key)`);
    } else {
      console.log(`Configuration ready: ${configurationReady ? "yes" : "no"} (structural assets only)`);
    }
    for (const [name, check] of Object.entries(checks)) console.log(`  ${name}: ${check.status}${check.reason ? ` — ${check.reason}` : ""}`);
    console.log("Policy approval, protected custody and live enforcement: unverified.");
    for (const step of result.next_steps) console.log(`  ${step}`);
  }
  const ready = projectOnly ? projectReady : configurationReady;
  process.exitCode = ready ? 0 : 1;
}

function pathExists(p) {
  try { fs.accessSync(p); return true; } catch { return false; }
}

// Under --force an existing file is replaced in place; keep a copy of it first
// unless it is already byte-identical to what is about to be written.
function copyFile(src, dst, backup) {
  if (backup && pathExists(dst) && !fs.readFileSync(src).equals(fs.readFileSync(dst))) {
    const rel = path.relative(backup.root, dst);
    const saved = path.join(backup.dir, rel);
    fs.mkdirSync(path.dirname(saved), { recursive: true });
    fs.copyFileSync(dst, saved);
    backup.saved.push(rel);
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function copyRecursive(src, dst, backup) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dst, entry), backup);
    }
  } else if (stat.isFile()) {
    copyFile(src, dst, backup);
    // Preserve executable bit for scripts.
    if (stat.mode & 0o111) fs.chmodSync(dst, stat.mode);
  }
}

function renameTemplate(target, fromName, toName) {
  const from = path.join(target, fromName);
  const to = path.join(target, toName);
  if (pathExists(from) && !pathExists(to)) {
    fs.renameSync(from, to);
    console.log(`  ${fromName} -> ${toName}`);
  } else if (pathExists(to)) {
    // Don't clobber an existing one.
    if (pathExists(from)) fs.unlinkSync(from);
    console.log(`  ${toName} already exists, kept yours`);
  }
}

function ensureDataDirs(target) {
  const dirs = [
    ".nomark/memory",
    ".nomark/metrics/trust/events",
    ".nomark/peers",
    ".nomark/briefs",
    ".nomark/sessions",
    ".nomark/observations",
    "tasks/instincts/pending",
    "tasks/instincts/proven",
    "tasks/instincts/promoted",
    "tasks/instincts/dormant",
    "tasks/lessons",
  ];
  for (const d of dirs) {
    fs.mkdirSync(path.join(target, d), { recursive: true });
  }
  console.log("  data dirs created");
}

function haveClaudeCli() {
  try {
    execFileSync("claude", ["--version"], { stdio: ["ignore", "pipe", "ignore"] });
    return true;
  } catch {
    return false;
  }
}

// The non-interactive command sequence (C1): register the private marketplace,
// then install the plugin at project scope. A directory marketplace is a local
// path — no network registry.
function pluginCommands() {
  return [
    ["claude", ["plugin", "marketplace", "add", PLUGIN_DIST_DIR]],
    ["claude", ["plugin", "install", PLUGIN_ID, "--scope", "project"]],
  ];
}

// Automatic installation passes argv directly. Manual recovery must preserve
// the same arguments when the operator pastes them into their shell.
function formatManualCommand(bin, argv, shell) {
  const words = [bin, ...argv].map(word => {
    if (/^[A-Za-z0-9_@./:-]+$/.test(word)) return word;
    const literal = shell === "PowerShell"
      ? word.replace(/['\u2018\u2019\u201a]/g, "$&$&")
      : word.replaceAll("'", "'\\''");
    return "'" + literal + "'";
  });
  return words.join(" ");
}

function printManualPluginSteps() {
  const shell = process.platform === "win32" ? "PowerShell" : "POSIX shell";
  console.log(`  Run these commands in a ${shell} from the project directory:`);
  for (const [bin, argv] of pluginCommands()) {
    console.log("    " + formatManualCommand(bin, argv, shell));
  }
}

function installPlugin(target) {
  if (!pathExists(path.join(PLUGIN_DIST_DIR, ".claude-plugin", "marketplace.json"))) {
    console.log("  Plugin marketplace missing. Restore the complete Method package before registering the plugin.");
    console.log("  From a source checkout, run node scripts/build-plugin.cjs in the method-init package directory.");
    return { installed: false, reason: "payload-missing" };
  }
  if (!haveClaudeCli()) {
    console.log("  claude CLI not found — skipping automatic plugin install.");
    printManualPluginSteps();
    return { installed: false, reason: "cli-absent" };
  }
  try {
    for (const [bin, argv] of pluginCommands()) {
      execFileSync(bin, argv, { cwd: target, stdio: "inherit" });
    }
    console.log(`  plugin installed: ${PLUGIN_ID} (scope: project)`);
    return { installed: true };
  } catch (err) {
    console.log(`  plugin install failed: ${err.message}`);
    printManualPluginSteps();
    return { installed: false, reason: "install-failed" };
  }
}

function init(targetArg, force, policy) {
  const target = path.resolve(process.cwd(), targetArg);

  if (!pathExists(HARNESS_DIR)) {
    console.error(`ERROR: harness directory missing at ${HARNESS_DIR}`);
    console.error("If you cloned this repo, run: npm run build");
    process.exit(1);
  }

  if (!pathExists(target)) {
    console.error(`ERROR: target does not exist: ${target}`);
    process.exit(1);
  }

  const claudeDir = path.join(target, ".claude");
  const nomarkDir = path.join(target, ".nomark");

  if ((pathExists(claudeDir) || pathExists(nomarkDir)) && !force && !security.hasOnlyPolicyScaffold(target)) {
    console.error(`ERROR: ${target} already has .claude/ or .nomark/`);
    console.error("Re-run with --force to overwrite, or pick a fresh directory.");
    process.exit(1);
  }

  console.log(`\nInstalling Nomark Method v${VERSION} into ${target}\n`);

  const installedPolicy = security.provisionSecurity(target, policy || process.env.NOMARK_SECURE_POLICY_FILE);
  console.log(`  security: verified PreToolUse and PostToolUse runtime. Project policy: ${installedPolicy.path}. Runtime: ${installedPolicy.via}`);

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backup = force ? { root: target, dir: path.join(nomarkDir, "init-backup", stamp), saved: [] } : null;

  // Scaffold project-local state + docs + session-start scripts. The .claude
  // execution surface is skipped — it arrives via the plugin install below.
  for (const entry of fs.readdirSync(HARNESS_DIR)) {
    if (HARNESS_SKIP_TOP.has(entry)) continue;
    const src = path.join(HARNESS_DIR, entry);
    const dst = path.join(target, entry);
    copyRecursive(src, dst, backup);
    console.log(`  ${entry}/`);
  }

  // CLAUDE.md is project memory (read at session start), not a plugin component.
  const claudeMdSrc = path.join(HARNESS_DIR, ".claude", "CLAUDE.md");
  if (pathExists(claudeMdSrc)) {
    copyFile(claudeMdSrc, path.join(target, ".claude", "CLAUDE.md"), backup);
    console.log("  .claude/CLAUDE.md");
  }

  if (backup && backup.saved.length) {
    console.log(`\n  --force replaced ${backup.saved.length} file(s) that differed from the shipped copy.`);
    console.log(`  Originals saved to ${path.relative(target, backup.dir)}/ — review, merge what you need, then delete it.`);
  }

  // Templates -> live filenames (don't clobber).
  renameTemplate(target, "SOLUTION.template.md", "SOLUTION.md");
  renameTemplate(target, "progress.template.md", "progress.md");

  // These discovery files belong to the project, including under --force.
  // Exclusive creation also preserves dangling symlinks and concurrent edits.
  const discoveryFiles = {
    "AGENTS.md": `# NOMARK project instructions

Read [CHARTER.md](./CHARTER.md) for the governing rules, [NOMARK.md](./NOMARK.md) for the method and [CLAUDE.md](./CLAUDE.md) for the project's governance kernel.

To resume a story in another model, run \`nomark handoff STORY-ID [target] --json\` with the story ID from [progress.md](./progress.md). Use the same reviewed Method distribution as the installer and omit the target in the project root. Verify the current files and evidence before continuing.

If your client has no session or tool hooks, read the governing files directly. Treat hook execution, trust and action approval as unverified until independently established.
`,
    "GEMINI.md": `@./AGENTS.md
`,
  };
  for (const [filename, instructions] of Object.entries(discoveryFiles)) {
    try {
      fs.writeFileSync(path.join(target, filename), instructions, { flag: "wx" });
      console.log(`  ${filename} created`);
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      console.log(`  ${filename} already exists, kept yours`);
    }
  }

  ensureDataDirs(target);
  state.ownIgnoreRules(target);
  state.writeStamp(target);

  installPlugin(target);

  console.log(`
Scaffold installed. From the project directory, run nomark doctor --project to check the project and Secure configuration.
Configuration readiness does not establish protected custody or live enforcement.

Next steps:
  1. Read the project instructions in AGENTS.md and the governing rules in CHARTER.md.
  2. Edit SOLUTION.md to describe the outcome and acceptance criteria.
  3. To resume a story with another model, run nomark handoff STORY-ID [target] --json.
  4. For Claude Code hooks, open or restart the project in Claude Code after installing the plugin.

Standalone install: no portfolio sync, no telemetry, no phone-home.
The learning loop (instincts, memory, trust) lives entirely in your repo.

Docs:        See the README in this Method distribution.
SDK:         @nomark-ai/engine  (separate package, for embedding)
`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }
  if (args.command === "init") {
    init(args.target, args.force, args.policy);
    return;
  }
  if (args.command === "upgrade") {
    state.upgrade(args.target, args.json);
    return;
  }
  if (args.command === "doctor") {
    doctor(args.target, args.json, args.projectOnly);
    return;
  }
  if (args.command === "handoff") {
    const { readHandoff, renderHandoff } = require("./handoff.cjs");
    const handoff = readHandoff(args.target, args.storyId);
    console.log(args.json ? JSON.stringify(handoff, null, 2) : renderHandoff(handoff));
    return;
  }
  printHelp();
  process.exit(1);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`\nERROR: ${err.message}`);
    if (process.env.DEBUG) console.error(err.stack);
    process.exit(1);
  }
}

module.exports = { formatManualCommand };
