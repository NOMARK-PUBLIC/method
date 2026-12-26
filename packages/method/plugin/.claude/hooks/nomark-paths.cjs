// nomark-paths.cjs — the single seam between harness telemetry and the disk it
// lands on.
//
// Every hook and script today builds its own `path.join(projectDir, ".nomark",
// ...)`, which hard-codes two decisions at ~150 call sites: that state lives
// under the project directory, and that it is named `.nomark`. That is why
// telemetry cannot be relocated out of the working tree without touching every
// writer.
//
// This module makes both decisions once. NOMARK_STATE_DIR relocates the whole
// tree (an absolute path outside the repo, a per-machine cache dir, a tmpfs in
// CI); unset, behaviour is byte-for-byte what the call sites do today, so
// adoption is a pure refactor with no behaviour change until the env var is
// deliberately set.
//
// Adoption is incremental and deliberately so: a wrong path here fails
// silently (the writer still exits 0, the old file just stops growing), so
// migrate a few writers at a time and diff their output. Require defensively
// from hooks — the distributed harness copy may resolve this path differently:
//
//   let paths; try { paths = require("./nomark-paths.cjs"); } catch { /* inline fallback */ }

const path = require("node:path");

// CLAUDE_PROJECT_DIR is what the harness sets; cwd is the historical fallback
// every existing call site already uses.
function projectDir() {
  return process.env.CLAUDE_PROJECT_DIR || process.cwd();
}

// Absolute path to the state tree. An absolute NOMARK_STATE_DIR wins outright;
// a relative one resolves against the project so a caller cannot accidentally
// scatter state relative to whatever cwd a hook happened to inherit.
function nomarkDir(project) {
  const root = project || projectDir();
  const override = process.env.NOMARK_STATE_DIR;
  if (override) {
    return path.isAbsolute(override) ? override : path.resolve(root, override);
  }
  return path.join(root, ".nomark");
}

// Join segments under the state tree. Refuses to escape it: a segment that
// climbs out (".." , or an absolute path that path.join would not contain)
// means a caller built a path from untrusted input, and silently writing
// outside the state tree is the failure this seam exists to prevent.
function nomarkPath(...segments) {
  const base = nomarkDir();
  const resolved = path.resolve(base, ...segments);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error(`nomarkPath escapes the state tree: ${segments.join("/")}`);
  }
  return resolved;
}

module.exports = { projectDir, nomarkDir, nomarkPath };
