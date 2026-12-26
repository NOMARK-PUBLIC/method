#!/usr/bin/env bash
# cloud-bootstrap.sh — make workspace dependencies present in a cloud session.
#
# Cloud sessions start from a fresh clone with no node_modules. This repo's is
# ~1.7GB across 13 workspace projects, so a cold install takes minutes — far
# too slow to sit in front of every session start.
#
# So the work is split:
#
#   Setup script (claude.ai environment dialog, owner-configured)
#       bash scripts/cloud-bootstrap.sh --wait
#     Runs BEFORE Claude Code launches, and its result is snapshotted into the
#     environment cache. The expensive install happens roughly once a week
#     rather than once a session, and no session ever races it.
#
#   SessionStart hook (this repo's .claude/settings.json)
#       bash scripts/cloud-bootstrap.sh
#     The safety net for when no snapshot exists — a new environment, an
#     expired cache, or no setup script configured at all. Returns in
#     milliseconds when deps are already current, and otherwise starts the
#     install in the BACKGROUND and tells the session it is running. A
#     SessionStart hook that blocked for minutes would just move the outage.
#
# Deps are "current" when node_modules carries a stamp matching the sha256 of
# the lockfile. The authoring workspace also checks the secure adapter build inputs and output.
#
# Local sessions are untouched: hook mode is gated on CLAUDE_CODE_REMOTE, which
# the session VM sets to "true" and which is never "true" on a laptop. Pass
# --force to override that for testing.
#
# Usage:
#   cloud-bootstrap.sh            # hook mode: fast check, background install
#   cloud-bootstrap.sh --wait     # block until deps are current (setup script)
#   cloud-bootstrap.sh --check    # exit 0 if current, 1 if not
#
# The authoring checkout also builds the mandatory security adapter. Its
# operator setup (--wait) fails if the adapter cannot be prepared.

set -uo pipefail

# CLAUDE_PROJECT_DIR, falling back to cwd — never a path derived from
# BASH_SOURCE. `scripts/` is a symlink into packages/method/nomark_v2/code, and
# in the plugin this file lives under the plugin root, so resolving relative to
# the script would look for the lockfile in the harness rather than the repo.
ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
cd "$ROOT" || exit 0

# Package manager by lockfile. This script ships in the method plugin, so it
# runs in repos that are not this one — hardcoding pnpm would install nothing
# (or the wrong thing) downstream. No lockfile means there is nothing to do.
LOCKFILE=""
INSTALL_CMD=""
for candidate in \
  "pnpm-lock.yaml:pnpm install --frozen-lockfile" \
  "package-lock.json:npm ci" \
  "yarn.lock:yarn install --immutable"
do
  name="${candidate%%:*}"
  if [ -f "$ROOT/$name" ]; then
    LOCKFILE="$ROOT/$name"
    INSTALL_CMD="${candidate#*:}"
    break
  fi
done

STAMP="$ROOT/node_modules/.nomark-deps-stamp"
LOG="${TMPDIR:-/tmp}/nomark-cloud-bootstrap.log"
LOCKLINK="${TMPDIR:-/tmp}/nomark-cloud-bootstrap.lock"

if [ -z "$LOCKFILE" ]; then
  exit 0   # no recognised lockfile — no dependencies for this script to manage
fi

MODE="hook"
FORCE=0
for arg in "$@"; do
  case "$arg" in
    --wait) MODE="wait" ;;
    --dependencies-only) MODE="dependencies-only" ;;
    --check) MODE="check" ;;
    --force) FORCE=1 ;;
    *) printf 'cloud-bootstrap: unknown argument %s\n' "$arg" >&2; exit 2 ;;
  esac
done

# sha256 of the lockfile. node is guaranteed here (it runs the other hooks);
# shasum/sha256sum vary across macOS and Ubuntu.
lock_hash() {
  [ -n "$LOCKFILE" ] && [ -f "$LOCKFILE" ] || { printf 'no-lockfile'; return; }
  node -e 'process.stdout.write(require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex"))' "$LOCKFILE"
}

# Only the NOMARK authoring workspace builds a security adapter from source.
# Consumers keep the ordinary install and their independently provisioned package.
SECURE_WORKSPACE=0
if [ -f "$ROOT/package.json" ] && node -e '
  const p = require("./package.json");
  process.exit(p.name === "nomark-mono" && Array.isArray(p.workspaces) &&
    p.workspaces.includes("packages/secure") ? 0 : 1);
' 2>/dev/null; then SECURE_WORKSPACE=1; fi

secure_workspace() {
  [ "$SECURE_WORKSPACE" -eq 1 ] || return 0
  node - "$1" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {spawnSync} = require('node:child_process');
const entry = path.resolve('packages/secure/dist/index.cjs');
const stamp = path.join(path.dirname(entry), '.nomark-dispatch-build');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function fingerprint() {
  const inputs = [];
  function collect(relative) {
    const stat = fs.lstatSync(relative);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(relative).sort()) collect(path.join(relative, name));
    } else if (stat.isFile()) {
      inputs.push([relative, digest(fs.readFileSync(relative))]);
    } else {
      throw Error('Expected a regular workspace build input at ' + relative);
    }
  }
  for (const file of [
    'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'patches',
    'packages/secure/package.json', 'packages/secure/tsconfig.json',
    'packages/secure/tsup.config.ts', 'packages/secure/src', 'packages/secure/patterns',
  ]) collect(file);
  if (fs.existsSync('.npmrc')) collect('.npmrc');
  return digest(JSON.stringify([1, process.versions.node, inputs]));
}

function prepare() {
  const inputs = fingerprint();
  const receipt = () => JSON.stringify([inputs, digest(fs.readFileSync(entry))]);
  if (fs.existsSync(entry) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === receipt()) return;
  if (process.argv[2] === 'check') throw Error('workspace security adapter requires an operator build');
  // The automatic session hook checks bytes only. The trusted operator's
  // --wait path is the sole caller allowed to build and load the workspace code.
  const pkg = path.resolve('packages/secure');
  if (JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'))).name !== '@nomark-ai/secure') {
    throw Error('unexpected workspace security package');
  }
  // Keep an incomplete compiler output out of the hook lookup path, including
  // when TypeScript declaration generation fails after writing index.cjs.
  const stagingRoot = path.join(pkg, '.nomark');
  fs.mkdirSync(stagingRoot, {recursive: true});
  const stage = fs.mkdtempSync(path.join(stagingRoot, 'dispatch-build-'));
  try {
    for (const name of ['src', 'patterns', 'package.json', 'tsconfig.json', 'tsup.config.ts']) {
      fs.cpSync(path.join(pkg, name), path.join(stage, name), {recursive: true});
    }
    fs.symlinkSync(path.join(pkg, 'node_modules'), path.join(stage, 'node_modules'), 'junction');
    const build = spawnSync('pnpm', ['--dir', stage, 'run', 'build'], {stdio: 'inherit'});
    if (build.error) throw build.error;
    if (build.status !== 0) throw Error('workspace security adapter build failed');
    const dist = path.join(stage, 'dist');
    const builtEntry = path.join(dist, 'index.cjs');
    const adapter = require(builtEntry);
    for (const key of ['runPreToolUse', 'evaluatePostToolUse', 'parseSecurePolicy']) {
      if (typeof adapter[key] !== 'function') throw Error('workspace security adapter lacks ' + key);
    }
    if (inputs !== fingerprint()) throw Error('workspace security inputs changed during build');
    fs.writeFileSync(path.join(dist, path.basename(stamp)), JSON.stringify([inputs, digest(fs.readFileSync(builtEntry))]));
    const live = path.dirname(entry);
    const old = path.join(stage, 'previous');
    if (fs.existsSync(live)) fs.renameSync(live, old);
    try { fs.renameSync(dist, live); } catch (err) {
      if (fs.existsSync(old)) fs.renameSync(old, live);
      throw err;
    }
  } finally { fs.rmSync(stage, {recursive: true, force: true}); }
}

try { prepare(); } catch (err) {
  console.error('cloud-bootstrap: ' + err.message);
  process.exitCode = 1;
}
NODE
}

deps_installed() {
  [ -d "$ROOT/node_modules" ] && [ -s "$STAMP" ] &&
    [ "$(cat "$STAMP" 2>/dev/null)" = "$(lock_hash)" ]
}

deps_current() {
  deps_installed && secure_workspace check >/dev/null 2>&1
}

# A symlink whose TARGET is the holder's pid. `ln -s` is atomic and fails if
# the name exists, so the lock and its owner are published in one step — with
# mkdir plus a separate pid file there is a window where a rival reads an empty
# pid, concludes the lock is stale, and reclaims a live one (observed: two
# concurrent installs). The pid is what makes reclaiming safe: a lock that
# outlived its owner would disable installs permanently, a worse failure than
# the duplicate work it prevents.
acquire_lock() {
  if ln -s "$$" "$LOCKLINK" 2>/dev/null; then return 0; fi
  local holder
  holder="$(readlink "$LOCKLINK" 2>/dev/null || true)"
  if [ -n "$holder" ] && kill -0 "$holder" 2>/dev/null; then
    return 1   # genuinely held by a live install
  fi
  rm -f "$LOCKLINK" 2>/dev/null || true   # stale — the holder died
  ln -s "$$" "$LOCKLINK" 2>/dev/null && return 0
  return 1
}

release_lock() {
  rm -f "$LOCKLINK" 2>/dev/null || true
}

install_now() {
  acquire_lock || return 2   # 2 = someone else is installing, not a failure
  # Re-check under the lock. The caller's check raced whoever held it: several
  # sessions can start together, all see no node_modules, and queue behind one
  # install that has already done the work by the time they get the lock.
  if deps_current; then release_lock; return 0; fi
  local want rc
  want="$(lock_hash)"
  : > "$LOG"   # fresh log, so a failure report never tails a previous run
  if deps_installed || $INSTALL_CMD >>"$LOG" 2>&1; then
    mkdir -p "$ROOT/node_modules"
    printf '%s' "$want" > "$STAMP"
    rc=0
    if [ "$MODE" = "wait" ]; then
      secure_workspace build >>"$LOG" 2>&1 || rc=1
    fi
  else
    rc=1
  fi
  release_lock
  return "$rc"
}

# Block until whoever holds the lock finishes, or gives up. Bounded so a wedged
# install cannot hang session startup indefinitely.
wait_for_other_install() {
  local waited=0
  while [ "$waited" -lt 600 ]; do
    deps_current && return 0
    [ -L "$LOCKLINK" ] || return 1   # holder gone and deps still not current
    sleep 2
    waited=$((waited + 2))
  done
  return 1
}

case "$MODE" in
  check)
    deps_current && exit 0 || exit 1
    ;;

  wait|dependencies-only)
    if [ "$MODE" = "dependencies-only" ]; then SECURE_WORKSPACE=0; fi
    if deps_current; then
      printf 'cloud-bootstrap: dependencies already current\n'
      exit 0
    fi
    printf 'cloud-bootstrap: installing workspace dependencies (log: %s)\n' "$LOG"
    install_now
    case "$?" in
      0) printf 'cloud-bootstrap: dependencies installed\n' ;;
      2)
        printf 'cloud-bootstrap: another install is in flight — waiting for it\n'
        if wait_for_other_install || { deps_installed && [ ! -L "$LOCKLINK" ] && install_now; }; then
          printf 'cloud-bootstrap: dependencies installed by the other run\n'
        else
          printf 'cloud-bootstrap: the other install did not finish cleanly — see %s\n' "$LOG" >&2
        fi
        ;;
      *)
        # Consumer dependency setup remains best-effort. The authoring
        # checkout verifies mandatory adapter readiness before returning.
        printf 'cloud-bootstrap: install did not complete — see %s\n' "$LOG" >&2
        tail -n 20 "$LOG" >&2 2>/dev/null
        ;;
    esac
    if [ "$SECURE_WORKSPACE" -eq 1 ]; then deps_current || exit 1; fi
    exit 0
    ;;

  hook)
    case "${NOMARK_DISABLE_BOOTSTRAP:-}" in 1|true) exit 0 ;; esac
    if [ "$FORCE" -ne 1 ] && [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
      exit 0   # local session — the developer owns their own node_modules
    fi
    if [ "$SECURE_WORKSPACE" -eq 1 ]; then
      # Governed tools load the reviewed, self-contained release at first use,
      # including local and remote checkouts with no build or node_modules.
      # Session startup may independently provision development dependencies.
      deps_installed && exit 0
      nohup bash "$0" --dependencies-only >>"$LOG.detached" 2>&1 &
      exit 0
    fi
    deps_current && exit 0

    # Background, detached, so session start is not held hostage to a long
    # install. The session is told it is running and how to wait for it.
    #
    # A detached re-invocation of this script, NOT `( install_now & ) &`: in a
    # backgrounded subshell `$$` still names the parent shell, which exits the
    # moment this hook returns. The lock would then advertise a dead pid, every
    # later run would judge it stale, and concurrent starts would each launch
    # their own install (observed: two). A child process owns its `$$` and
    # stays alive for the whole install, so the liveness check means something.
    nohup bash "$0" --wait >>"$LOG.detached" 2>&1 &
    cat <<JSON
{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"<cloud-bootstrap>\nWorkspace dependencies were missing and \`$INSTALL_CMD\` is now running IN THE BACKGROUND (log: $LOG).\n\nUntil it finishes, anything that needs node_modules — pnpm/turbo scripts, the typecheck and format hooks, package test suites — will fail. Bare-node scripts under scripts/ and the knight gate do not need it and work now.\n\nBefore running dependency-backed work, block on it:\n    bash scripts/cloud-bootstrap.sh --wait\n\nTo avoid this wait entirely, set the environment's Setup script to that same command — its result is cached across sessions.\n</cloud-bootstrap>"}}
JSON
    exit 0
    ;;
esac
