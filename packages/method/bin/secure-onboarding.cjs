// SPDX-FileCopyrightText: 2026 NOMARK
// SPDX-License-Identifier: Apache-2.0
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const { isDeepStrictEqual } = require("node:util");
const { execFileSync } = require("node:child_process");
const bridge = require("../plugin/.claude/hooks/secure-dispatch.cjs");

const policyPath = ".nomark/policy/secure-policy.json";
const legacyPath = ".nomark/config/secure-policy.json";
const packageEntry = "node_modules/@nomark-ai/secure/dist/index.cjs";
const policyHint = "Supply a reviewed version-1 policy with --policy <file> or NOMARK_SECURE_POLICY_FILE.";

function inspect(root, relative, expectDirectory = false) {
  const pieces = relative.split("/");
  let location = root;
  for (const [i, piece] of pieces.entries()) {
    location = path.join(location, piece);
    const stat = fs.lstatSync(location, { throwIfNoEntry: false });
    if (!stat) return false;
    const directory = i < pieces.length - 1 || expectDirectory;
    if (!(directory ? stat.isDirectory() : stat.isFile())) {
      throw new Error(`Expected a physical ${directory ? "directory" : "file"} at ${location}. Inspect it before continuing.`);
    }
  }
  return true;
}

function hasOnlyPolicyScaffold(root) {
  const allowed = new Set([".nomark/policy", ".nomark/config", policyPath, legacyPath, ".nomark/policy/hooks.json"]);
  function scan(relative) {
    return fs.readdirSync(path.join(root, relative), { withFileTypes: true }).every(entry => {
      const child = relative + "/" + entry.name;
      return allowed.has(child) && (entry.isDirectory() ? scan(child) : entry.isFile());
    });
  }
  return !fs.existsSync(path.join(root, ".claude")) && inspect(root, ".nomark", true) &&
    (inspect(root, policyPath) || inspect(root, legacyPath)) && scan(".nomark");
}

function approvedSource(root, source, secure) {
  const current = bridge.loadProjectPolicy(root, secure);
  if (current.err && !current.missing) throw new Error(current.err);
  let requested;
  let bytes;
  if (source) {
    bytes = fs.readFileSync(path.resolve(source));
    requested = secure.parseSecurePolicy(JSON.parse(bytes));
    if (requested.version !== 1) throw new Error(policyHint);
    if (current.policy && !isDeepStrictEqual(requested, current.policy)) {
      throw new Error("The supplied policy conflicts with the existing project policy. An operator must reconcile these files.");
    }
  }
  if (!current.policy && !requested) throw new Error(policyHint);
  return current.policy ? { path: current.path } : { path: policyPath, bytes };
}

function durableProjectPackage(root) {
  let entry;
  try { entry = createRequire(path.join(root, "package.json")).resolve("@nomark-ai/secure"); }
  catch (err) { if (err.code === "MODULE_NOT_FOUND") return null; throw err; }
  const real = fs.realpathSync(entry);
  const relative = path.relative(root, real);
  if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) return null;
  try { bridge.loadApprovedPackage(real); } catch { return null; }
  return relative.split(path.sep).join("/");
}

function installLockedPackage(temp) {
  for (const name of ["package", "package-lock"]) {
    fs.copyFileSync(path.join(__dirname, "secure-runtime", name + ".template.json"), path.join(temp, name + ".json"));
  }
  // The lock supplies registry URL and SHA-512. Hooks never run npm.
  const args = ["ci", "--ignore-scripts", "--prefer-offline", "--no-audit", "--no-fund", "--workspaces=false"];
  const options = { cwd: temp, stdio: ["ignore", "pipe", "pipe"] };
  if (process.platform === "win32") {
    // The Node.js Windows installer places the JavaScript CLI beside node.exe.
    const cli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
    execFileSync(process.execPath, [cli, ...args], options);
  } else {
    execFileSync("npm", args, options);
  }
  return bridge.loadApprovedPackage(path.join(temp, packageEntry));
}

function persistPolicy(root, policy) {
  if (!policy.bytes) return;
  inspect(root, policy.path);
  fs.mkdirSync(path.dirname(path.join(root, policy.path)), { recursive: true });
  fs.writeFileSync(path.join(root, policy.path), policy.bytes, { flag: "wx", mode: 0o600 });
}

function writeReceipt(root, relative, entry) {
  inspect(root, relative);
  const file = path.join(root, relative);
  const bytes = JSON.stringify({ entry }) + "\n";
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === bytes) return;
  const privateDir = fs.mkdtempSync(path.join(path.dirname(file), ".receipt-"));
  try {
    const staged = path.join(privateDir, "receipt.json");
    fs.writeFileSync(staged, bytes, { mode: 0o600 });
    fs.renameSync(staged, file);
  } finally { fs.rmSync(privateDir, { recursive: true, force: true }); }
}

function provisionSecurity(root, policySource) {
  root = fs.realpathSync(root);
  const hasPolicy = inspect(root, policyPath) || inspect(root, legacyPath);
  if (!hasPolicy && !policySource) throw new Error(policyHint);
  const pin = process.env.NOMARK_SECURE_ENTRY;
  if (pin) {
    const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
    const pre = bridge.loadSecureRuntime(env, "PreToolUse");
    bridge.loadSecureRuntime(env, "PostToolUse");
    const policy = approvedSource(root, policySource, pre.secure);
    persistPolicy(root, policy);
    return { path: policy.path, via: "operator environment (NOMARK_SECURE_ENTRY is required on every launch)" };
  }
  const { relativePath, version } = bridge.approvedSecureRuntime;
  const runtimeDir = path.dirname(relativePath).split(path.sep).join("/");
  const prefix = runtimeDir + "/secure-" + version;
  inspect(root, relativePath);
  const installedPrefix = inspect(root, prefix, true);
  let entry = durableProjectPackage(root);
  if (!entry && installedPrefix) entry = prefix + "/" + packageEntry;
  let pending;
  try {
    let secure;
    if (entry) {
      secure = bridge.loadApprovedPackage(path.join(root, entry));
    } else {
      // Staging here keeps the final rename on the same filesystem. A failed
      // install or policy validation leaves the previous project untouched.
      pending = fs.mkdtempSync(path.join(root, ".nomark-install-"));
      secure = installLockedPackage(pending);
      entry = prefix + "/" + packageEntry;
    }
    const policy = approvedSource(root, policySource, secure);
    inspect(root, runtimeDir, true);
    fs.mkdirSync(path.join(root, runtimeDir), { recursive: true, mode: 0o700 });
    if (pending) {
      try { fs.renameSync(pending, path.join(root, prefix)); pending = null; }
      catch (err) {
        if (!["ENOTEMPTY", "EEXIST"].includes(err.code)) throw err;
        bridge.loadApprovedPackage(path.join(root, entry));
      }
    }
    persistPolicy(root, policy);
    writeReceipt(root, relativePath, entry);
    const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
    for (const event of ["PreToolUse", "PostToolUse"]) bridge.loadSecureRuntime(env, event);
    const final = bridge.loadProjectPolicy(root, secure);
    if (!final.policy) throw new Error(final.err);
    return { path: final.path, via: "approved npm package " + version };
  } finally { if (pending) fs.rmSync(pending, { recursive: true, force: true }); }
}

module.exports = { hasOnlyPolicyScaffold, provisionSecurity };
