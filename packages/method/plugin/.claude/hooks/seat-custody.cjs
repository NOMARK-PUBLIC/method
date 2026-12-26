"use strict";
// Seat-credential reachability for route-egress-guard's custody check (STORY-R24). The
// contract (Intent, Failure Mode, Trust Boundary, Known limits) is route-egress-guard.cjs's
// header; this file holds only the file and variable lookup it describes.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { show } = require("./allocation-guard.cjs");

// Seat credentials a restricted session must not reach (STORY-R24). A file is looked for in
// the directory its dirVar names (or <homeVar>/<homeDir>), and always in <HOME>/<homeDir>,
// because a command can run the CLI with that variable unset.
const SEAT_CREDENTIALS = Object.freeze({
  // lazy: COPILOT_GITHUB_TOKEN taken from the router design §6 (Copilot CLI headless auth, from search snippets; docs.github.com unreachable from this session) on 2026-12-14, ceiling: one variable, upgrade trigger: GitHub documents another Copilot-only credential or file
  env: ["CLAUDE_CODE_OAUTH_TOKEN", "COPILOT_GITHUB_TOKEN"],
  files: [
    { dirVar: "CLAUDE_CONFIG_DIR", homeDir: ".claude", file: ".credentials.json" },
    // lazy: Codex path read from openai/codex source (login auth storage: $CODEX_HOME/auth.json, CODEX_HOME defaults to ~/.codex) on 2026-12-14, docs host unreachable from this session, ceiling: one file name per CLI, upgrade trigger: Codex docs or source move the login file
    { dirVar: "CODEX_HOME", homeDir: ".codex", file: "auth.json" },
    // lazy: Gemini path read from google-gemini/gemini-cli source (Storage.getOAuthCredsPath, GEMINI_CLI_HOME overrides the home) on 2026-12-14, not from published docs, ceiling: one file name per CLI, upgrade trigger: Gemini CLI docs or source move the OAuth cache
    { homeVar: "GEMINI_CLI_HOME", homeDir: ".gemini", file: "oauth_creds.json" },
  ],
});
const NOT_REACHABLE = new Set(["ENOENT", "ENOTDIR", "ELOOP", "ENAMETOOLONG"]);
const DENIED = new Set(["EACCES", "EPERM"]);
const CREDENTIAL_LABEL = { ".credentials.json": "Claude .credentials.json", "auth.json": "Codex auth.json", "oauth_creds.json": "Gemini oauth_creds.json" };
// The system calls the credential check makes. run() takes another only in tests.
const SYSTEM = Object.freeze({
  fs,
  uid: () => (typeof process.getuid === "function" ? process.getuid() : null),
  passwdHome: () => os.userInfo().homedir,
});

// A file this user owns, or one under a directory it owns, is reachable even when the open is
// denied: the owner can chmod it back. The walk stops at the credential's base, unless the base
// itself cannot be stat'd: then a 000 directory above it is what hides it, so keep climbing to
// the first ancestor that can be.
function ownedUpTo(file, base, sys) {
  const uid = sys.uid();
  if (uid === null) return true;
  let pastBase = false;
  for (let p = file; ; p = path.dirname(p)) {
    let st = null;
    try {
      st = sys.fs.lstatSync(p);
    } catch {
      // not evidence either way
    }
    if (st && st.uid === uid) return true;
    if (p === base) pastBase = true;
    if ((pastBase && st) || path.dirname(p) === p) return false;
  }
}

// Opened, never read: a regular file this process can open for reading is reachable.
function reachable(file, base, sys) {
  let fd;
  try {
    fd = sys.fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  } catch (e) {
    if (DENIED.has(e.code)) return ownedUpTo(file, base, sys);
    return !NOT_REACHABLE.has(e.code);
  }
  try {
    return sys.fs.fstatSync(fd).isFile();
  } finally {
    sys.fs.closeSync(fd);
  }
}

const NOT_ECHOED = show(undefined);
const showPath = (file) => (file.split(path.sep).every((c) => c === "" || show(c) !== NOT_ECHOED) ? file : null);

function passwdHome(sys) {
  try {
    return sys.passwdHome();
  } catch {
    return "";
  }
}

function seatCredentials(env, cwd, sys) {
  const homes = [
    { h: env.HOME || os.homedir(), src: env.HOME ? "HOME" : "home directory" },
    { h: passwdHome(sys), src: "passwd home" },
  ].filter(({ h }) => typeof h === "string" && h !== "");
  const found = SEAT_CREDENTIALS.env.filter((name) => typeof env[name] === "string" && env[name] !== "");
  for (const c of SEAT_CREDENTIALS.files) {
    const bases = homes.map(({ h, src }) => ({ base: h, dir: path.join(h, c.homeDir), src }));
    if (c.dirVar && env[c.dirVar]) bases.unshift({ base: env[c.dirVar], dir: env[c.dirVar], src: c.dirVar });
    if (c.homeVar && env[c.homeVar]) bases.unshift({ base: env[c.homeVar], dir: path.join(env[c.homeVar], c.homeDir), src: c.homeVar });
    const seen = new Set();
    for (const b of bases) {
      const file = path.resolve(cwd, b.dir, c.file);
      if (seen.has(file)) continue;
      seen.add(file);
      if (reachable(file, path.resolve(cwd, b.base), sys)) found.push(showPath(file) || `${CREDENTIAL_LABEL[c.file]} under ${b.src} (path not echoed)`);
    }
  }
  return found;
}

module.exports = { seatCredentials, SEAT_CREDENTIALS, SYSTEM };
