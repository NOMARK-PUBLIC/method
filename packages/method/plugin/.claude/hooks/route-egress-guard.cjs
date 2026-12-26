#!/usr/bin/env node
/**
 * PreToolUse: Route Egress Guard (Hook ID: route-egress-guard)
 *
 * Intent: a vendor model CLI started from the Bash tool sends task data to that vendor, so it
 *   runs only under the routing Decision that chose that vendor (STORY-R11, router design §7
 *   "Enforcement hooks"). The hook finds vendor CLIs in command position and checks each one
 *   against the Decision NOMARK_ROUTE_DECISION_ID names. Matching is by executable, never by
 *   host: `curl` to any host is out of scope. The executables, one constant (EXECUTABLES; the
 *   catalog has no executable column), all on a seat surface:
 *     claude with -p/--print (or a short-flag cluster holding p) -> anthropic/seat
 *     codex with an `exec` or `e` argument                       -> openai/seat
 *     gemini                                                     -> google/seat
 *     copilot, and `gh copilot`                                  -> github/seat
 *   and their npm packages run through npx, pnpx, bunx, bun x, npm exec/x, pnpm dlx/exec and
 *   yarn dlx/exec (options before the subcommand allowed), or as `node <path>/<package>/...`
 *   (PACKAGES). A call whose only arguments are --version/--help/-v/-h makes no model call and
 *   is not matched; nor is claude without -p, a claude subcommand (mcp, config, doctor, update,
 *   install, plugin, setup-token, migrate-installer), codex without exec/e, gemini mcp or
 *   extensions, `command -v`, or a name inside a quoted string, an echo argument, a comment or a
 *   quoted heredoc body. Command position is the start of each simple command: the command
 *   start and after ; & && || | |& ( ) newline, inside $( ) and backticks (also within double
 *   quotes and unquoted heredoc bodies, where they still run; a backtick body is re-read with
 *   its \` \$ \\ escapes removed, as bash does), after leading VAR=value assignments,
 *   redirections and the reserved words ! { if then else elif do while until time, after
 *   `coproc [NAME]` and `function NAME`, and through the wrappers env (-S, --split-string),
 *   sudo, nohup, nice, timeout, exec, command, the package runners above, and the command
 *   string of sh/bash/zsh/dash/ksh -c, eval and npx/npm -c. ANSI-C $'...' quoting is decoded and
 *   $"..." read as "...". A path is matched by its basename.
 *   Whole-command fallback: where the guard cannot see the command that will run, every vendor
 *   name in the whole command as a word is treated as an invocation and checked (mentioned()),
 *   so the fallback narrows, never widens: a command name computed at run time ($VAR, ${...},
 *   $(...), backticks); a shell with no -c that reads its commands from stdin (no script
 *   operand, -s, -, /dev/stdin, /dev/fd/N, so a heredoc, herestring or pipe into it);
 *   `source`/`.` of a process substitution or stdin; at/batch; the exec wrappers stdbuf setsid
 *   ionice taskset chronic doas su script watch parallel ssh docker tmux screen; python, node
 *   and perl with a code-string flag (-c, -e/-p/--eval/--print, -e/-E).
 *   Five classes, per invocation:
 *   - missing: NOMARK_ROUTE_DECISION_ID unset or empty, not 64 hex (not echoed), or a 64-hex
 *     id with no line in <root>/.nomark/metrics/routing/decisions.jsonl.
 *   - mismatch: the route of the Decision's current attempt (attempt 1 is decision.route_id,
 *     attempt k is escalation[k-2], the attempt read from outcomes.jsonl exactly as
 *     allocation-guard reads it) is not a catalog row (.nomark/config/provider-catalog.json)
 *     whose provider and surface are the executable's and whose account.org is the task's
 *     spec.org (the router's org filter). A Decision that is parked, closed (verified), recorded
 *     twice, malformed, off its ladder, or that cannot be read, and a catalog that cannot be
 *     read, fail closed into this class.
 *   - stale grant (reported in the mismatch class): the Decision's spec names
 *     authority.high_agency_grant_id (stored as "sha256:<hex>" of the grant id), and the grant
 *     whose id hashes to it in .nomark/audit/high-agency-grants.jsonl does not revalidate now
 *     for scope route:<provider> through route-grants.cjs grantVerdicts() (revalidate() with
 *     requirePinnedKey and that grantId, plus the routing-only scope rule). A reference that is
 *     not sha256, a grant not in the ledger, a ledger line that is not JSON, a ledger over
 *     MAX_GRANT_LEDGER_BYTES, an unreadable ledger, or route-grants.cjs not installed beside the
 *     hook all fail closed. A Decision that names no grant gets no check.
 *   - data class: a seat surface takes only the classes in SEAT_PERMITTED (public, internal,
 *     org-confidential; an allowlist, so client-confidential, sovereign-au and any unknown,
 *     miscased or missing data_class are refused). For a usable or closed Decision the class is
 *     its record's spec.data_class. When the Decision cannot be used, the class is read from
 *     every decisions.jsonl line that contains the id and parses with decision_id equal to it
 *     (allocation-guard rawLinesNaming()): any class not permitted, or no such line at all (the
 *     class is unknown), is a data-class violation, so a duplicate, junk, decision_id-less or
 *     wrong-shape line cannot lower the block.
 *   - ineligible (STORY-R23, reported in the mismatch class): once every check above passes,
 *     route-eligibility.cjs ineligibility() re-runs the router's own eligible() (filters 1-7,
 *     loaded from its built dist through route.cjs, never ported) on the route row and §7
 *     matrix of the one catalog read the checks above used, with today's wall-clock date and
 *     the current resource graph, trust score and revalidated grant; a drop, or a check that
 *     cannot run (no router beside the hook, as in every generated harness), fails closed
 *     into this class. Its contract header has the inputs, echo rule, limits and cost.
 *   "Still eligible" at use time means exactly: the current route is a catalog row, its
 *   provider and surface are the executable's, its account.org is the task org, a named grant
 *   revalidates now, the data class is seat-permitted, and the router's eligible() keeps the
 *   row now. Funding, budget, seat quota and the rest of route() are not re-run.
 *   Credential custody (STORY-R24): restricted work belongs under an OS account that holds no
 *   seat credential, so no shell form the lexer misses can reach a seat. When the named
 *   Decision is restricted (its class, read as for the data-class rule above including the
 *   raw-line fallback for an unusable Decision, is outside SEAT_PERMITTED or unknown), EVERY
 *   tool call (Bash, Monitor, Read, MCP process tools and every other tool), not only a vendor
 *   CLI, is checked for a seat credential reachable from this session (SEAT_CREDENTIALS):
 *   CLAUDE_CODE_OAUTH_TOKEN or COPILOT_GITHUB_TOKEN set and non-empty; Claude's
 *   .credentials.json in CLAUDE_CONFIG_DIR; Codex's auth.json in CODEX_HOME; Gemini's
 *   oauth_creds.json in GEMINI_CLI_HOME/.gemini; and each of those under HOME and under the
 *   account's passwd home (os.userInfo().homedir), deduplicated (.claude, .codex, .gemini),
 *   whether or not the variable is set, because a command can unset it. A relative
 *   CLAUDE_CONFIG_DIR, CODEX_HOME or GEMINI_CLI_HOME resolves against the hook input's cwd
 *   (the shell's), else the hook's own cwd. A file is reachable when this process can open it
 *   for reading and it is a regular file (opened non-blocking, never read; a symlink is
 *   followed), or when the open is denied (EACCES, EPERM) and the file or any existing
 *   ancestor up to and including its base (the variable's directory, or the home) is owned by
 *   this process's uid, because the owner can chmod it back. GitHub credentials other than
 *   Copilot's own COPILOT_GITHUB_TOKEN are not seat credentials: restricted work still needs
 *   git. A 64-hex id with no ledger line (a deleted ledger included) has an unknown class, so
 *   the check runs (owner decision (b), 2026-12-14). With no Decision named, an id that is not
 *   64 hex, or a seat-permitted Decision, this check does not run.
 *
 * Failure Mode: inert (exit 0, silent) for input that is not JSON. The vendor-CLI checks are
 *   inert for every tool but Bash and for a command that is not a string; the credential
 *   custody check runs for every tool. NOMARK_DISABLED_HOOKS containing "route-egress-guard"
 *   skips every check; it is the single override, and the dispatcher seals it (this hook is in
 *   dispatch-registry.json `protected`, so a disable needs an owner-signed hook-disable grant).
 *   - data class blocks (exit 2) in EVERY profile, minimal included. The hook does not read
 *     the profile before this check and does not self-silence under minimal, so it is not in
 *     the registry's profile_minimal list.
 *   - a reachable seat credential under a restricted Decision blocks (exit 2) in EVERY profile,
 *     for every tool, and so does an internal error in that check once a 64-hex id is named. A
 *     Decision that throws while being read counts as class unknown, so the check runs.
 *   - a decisions.jsonl the guard cannot read (not a regular file, unreadable, over
 *     MAX_LEDGER_BYTES, a line over MAX_LINE_CHARS) leaves even a seat-permitted Decision's
 *     class unknown, so under any named 64-hex id every tool call blocks while a seat
 *     credential is reachable, which in a seat session it always is. Kept fail-closed (unknown
 *     is restricted, STORY-R24); recovery is outside the session: router.md "Credential
 *     custody".
 *   - missing and mismatch warn (stderr, exit 0) under minimal, standard and the default, and
 *     block (exit 2) under NOMARK_HOOK_PROFILE=strict. An eligibility drop at use time (STORY-R23:
 *     trust fell, terms or freshness lapsed, a matrix cell was withdrawn, ...) and an
 *     eligibility check that cannot run (no router beside the hook, unreadable config or
 *     trust score) are the mismatch class, like a stale grant: the data class is already
 *     decided by the every-profile rule above before eligibility is re-run.
 *   - A command over MAX_COMMAND_BYTES, one the lexer cannot read (unterminated quote, ANSI-C
 *     quote, substitution or heredoc, nesting past MAX_DEPTH, a `case` inside $( )), and every
 *     whole-command fallback case above, is checked by mentioned() (note "command not parsed").
 *   - An unexpected internal error is reported in the mismatch class for a command naming a
 *     vendor CLI; run() never throws.
 *   Known limits (owner decisions): the surface is always seat, even when
 *   CLAUDE_CODE_USE_BEDROCK=1 or ANTHROPIC_API_KEY makes `claude -p` run on managed-cloud or
 *   api, so a client-confidential Decision legitimately routed to managed-cloud is blocked
 *   through the CLI (fails closed); the spec's adapter entry points are not matched, because
 *   no adapter exists before STORY-R13; with no id named, or no ledger line for it (a deleted
 *   ledger included), the hook never learns the data class, so a confidential task's vendor
 *   CLI only warns under minimal and standard (the spec's missing class), though the
 *   credential check still blocks every tool call while a seat credential is reachable; the hook is not in hook-dispatch's
 *   REQUIRED_PRE floor (the plugin registry does not ship it), so removing it from
 *   dispatch-registry.json stops it. Not followed: aliases and functions defined in an earlier
 *   call, xargs, find -exec, kubectl exec, make, git aliases, a script file run by a shell, and
 *   codex without exec/e. Also not seen (second review, escalated to the owner 2026-12-14; a
 *   text lexer cannot be complete): an escaped separator before `#`; `<<` inside (( ));
 *   stdin paths spelled //dev/stdin, /dev/./stdin or /proc/thread-self/fd/0; BASH_ENV/ENV;
 *   rbash; trap, `eval --`, builtin eval/exec/command, `env -vS`, `timeout -vk`; brace
 *   expansion, globs and {fd}> or >| redirects in command position; -p or exec supplied by a
 *   computed argument or an alias defined in the same command; interpreters reading code from
 *   stdin or an attached flag (python3 -c'..', node -pe, ruby, awk, bun, deno); chrt, flock,
 *   busybox, corepack; obfuscated computed names. Tools other than Bash (Monitor, PowerShell,
 *   MCP process tools) get the credential custody check but their commands are not lexed.
 *   Eligibility known limits (STORY-R23): see route-eligibility.cjs.
 *   Credential custody known limits (STORY-R24): the check catches a misplaced credential; it
 *   does not replace the OS-account split (an owner action on the KITT VM). The data class
 *   comes from decisions.jsonl, which any agent with Bash can append to, so a forged ledger
 *   entry disables the check. Only the files and variables in SEAT_CREDENTIALS are looked
 *   for: not apiKeyHelper, Anthropic profiles (~/.config/anthropic), cloud-provider
 *   credentials, nor (owner decisions (c), 2026-12-14) the API-surface keys ANTHROPIC_API_KEY,
 *   ANTHROPIC_AUTH_TOKEN, OPENAI_API_KEY, CODEX_API_KEY, GEMINI_API_KEY and GOOGLE_API_KEY, which
 *   the §7 matrix lets some restricted work use, the macOS Keychain, or a credential copied anywhere else. HOME (os.homedir()
 *   when unset) and the passwd home are checked; another account's home is not, and when
 *   os.userInfo() throws (no passwd entry) only HOME is. A denied open counts as reachable
 *   whenever any component up to the base (or, when the base cannot be stat'd, up to the first
 *   ancestor above it that can) is this uid's, HOME included, so a root-owned unreadable file
 *   inside any directory this user owns, in its home or not, also blocks (fails closed); with no
 *   process.getuid() (Windows) every denied open counts as reachable. An unexpected open error
 *   other than ENOENT, ENOTDIR, EACCES, EPERM, ELOOP or ENAMETOOLONG counts as reachable
 *   (fails closed) and has no case. The unprivileged-user cases need root and runuser and
 *   skip with the reason otherwise; the unit cases inject the uid and stat results. An
 *   unreadable or oversize routing ledger blocks every tool call of a seat session under any
 *   named id (Failure Mode).
 *   The fallback has false positives by design (python3 -c naming claude,
 *   docker naming gemini, `curl ... claude ... | bash`). mentioned() counts a vendor name only
 *   as a bare word or the last path component: not after `.` or `word-`, not before `-`, `/`
 *   or a word character, so .claude/ and claude-harness/ paths do not match.
 *
 * Trust Boundary: the command is agent-supplied and is never echoed (a fallback reason names
 *   only a wrapper or interpreter from this file's constant sets). The env, the routing
 *   ledger, the catalog, the grant ledger and the trust score are project state, but any agent
 *   with Bash can append to them, so every ledger- or catalog-derived value reaches stderr only
 *   through show() (short tokens; anything else is "(not echoed)"), including the messages
 *   allocation-guard's openDecision() and expectedAlias() build. A seat credential is named
 *   by its variable name or its path, never by value; a path (built from HOME, the passwd
 *   home, CLAUDE_CONFIG_DIR, CODEX_HOME, GEMINI_CLI_HOME and the input cwd) is named only when
 *   every component passes show(), else by its kind and the variable it came from with "(path not echoed)"; credential
 *   files are opened, never read. stderr names the
 *   provider/surface and executable from EXECUTABLES; the decision id only when it is 64 hex; a
 *   grant failure only as its leading reason code; an eligibility drop only as
 *   route-eligibility.cjs prints it (filter number, fixed label, first word through show()).
 *
 * Invariants: an invocation passes only with a readable, open Decision whose current route is
 *   a catalog row with the executable's provider and surface and the task's org, whose data
 *   class is seat-permitted, and, when the Decision names a grant, a grant that revalidates
 *   now, and only when the router's eligible(), loaded from its dist and run with today's
 *   wall-clock date and the current trust score, catalog, matrix and resource graph, keeps
 *   that row (no router, no pass). A seat CLI under a Decision with any recorded class outside SEAT_PERMITTED, or whose
 *   class cannot be read, never passes in any profile, for every invocation the guard can see
 *   (see Known limits for the forms it cannot). Under such a Decision no tool call passes
 *   while a credential in SEAT_CREDENTIALS is reachable. Ledger reads reuse allocation-guard's
 *   openDecision() and rawLinesNaming(): only lines containing the id are parsed.
 *
 * Performance Shape: the lexer is linear in the command (at most MAX_COMMAND_BYTES = 64 KiB,
 *   nesting at most MAX_DEPTH = 8). The routing ledgers are streamed in 64 KiB chunks
 *   (allocation-guard) from a regular file only (opened non-blocking; a FIFO, device or
 *   directory fails closed), at most MAX_LEDGER_BYTES (64 MiB) per file and MAX_LINE_CHARS
 *   (1 Mi) per line, past which the Decision cannot be used (fails closed), and read when a
 *   vendor CLI is found or, for the credential check, on every tool call that names a 64-hex
 *   id (read once per call); decisions.jsonl is streamed a
 *   second time only when the Decision cannot be used. The grant ledger is read whole from a
 *   regular file only, refused over MAX_GRANT_LEDGER_BYTES (8 MiB), and only when the Decision names a grant. The
 *   eligibility re-run (route-eligibility.cjs) runs only for an invocation that passed every
 *   other check, on bounded regular-file reads. The catalog is read once per call
 *   (allocation-guard readCatalog(): a regular file of at most 8 MiB opened non-blocking,
 *   else unreadable). The
 *   credential check opens at most nine files and reads none; a denied open lstats the file
 *   and its ancestors up to its base (past it, to the first ancestor that can be stat'd, when
 *   the base cannot be). Synchronous and no network of its own, but the passwd-home lookup
 *   (os.userInfo()) goes through NSS, which can be LDAP or sssd on a managed host.
 *
 * Extension Point: EXECUTABLES and PACKAGES are the one place a vendor CLI is added; RUNNERS,
 *   FALLBACK_WRAPPERS and INTERPRETER_CODE list the launchers; wrapper handling lives in
 *   invocationOf(); SEAT_PERMITTED is the seat column of the §7 matrix (mirrored by the
 *   router's workerAccountFor(), whose test fails if they differ); SEAT_CREDENTIALS (seat-custody.cjs, with the file lookup) is the one
 *   list of seat credentials.
 *
 * Validation: node --test packages/method/nomark_v2/code/claude-harness/hooks/__tests__/route-egress-guard.test.cjs \
 *   packages/method/nomark_v2/code/claude-harness/hooks/__tests__/route-egress-guard.custody.test.cjs \
 *   packages/method/nomark_v2/code/claude-harness/hooks/__tests__/route-egress-guard.eligibility.test.cjs
 *   (custody cases tagged R24; eligibility cases tagged R23, which build the router dist first
 *   when it is missing or stale); pnpm --filter @nomark-ai/router exec vitest run tests/custody.test.ts
 */
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { openDecision, expectedAlias, readCatalog, rawLinesNaming, show, HEX64, LEDGER_DIR } = require("./allocation-guard.cjs");
const { seatCredentials, SYSTEM } = require("./seat-custody.cjs");
const { ineligibility } = require("./route-eligibility.cjs");

const HOOK_ID = "route-egress-guard";
const HOOK_EVENTS = ["PreToolUse"];

const EXECUTABLES = {
  claude: { provider: "anthropic", surface: "seat", needs: "print", skip: ["mcp", "config", "doctor", "update", "install", "plugin", "setup-token", "migrate-installer"] },
  codex: { provider: "openai", surface: "seat", needs: "exec" },
  gemini: { provider: "google", surface: "seat", skip: ["mcp", "extensions"] },
  copilot: { provider: "github", surface: "seat" },
};
const PACKAGES = {
  "@anthropic-ai/claude-code": "claude",
  "@openai/codex": "codex",
  "@google/gemini-cli": "gemini",
  "@github/copilot": "copilot",
};
const SEAT_PERMITTED = ["public", "internal", "org-confidential"];
const VERSION_HELP = new Set(["--version", "-v", "-V", "--help", "-h"]);
const VENDOR_WORD = /(?<![\w.])(?<!\w-)(claude|codex|gemini|copilot)(?![\w/-])/g;
const MAX_COMMAND_BYTES = 65536;
const MAX_DEPTH = 8;
const MAX_GRANT_LEDGER_BYTES = 8 * 1024 * 1024;
const HASHED = /^sha256:[0-9a-f]{64}$/;
const REASON_CODE = /^[a-z][a-z0-9-]{0,63}$/;
const SCRIPTS = path.join(__dirname, "..", "..", "scripts");

const SUBST = "\u0001";
const RESERVED = new Set(["!", "{", "if", "then", "else", "elif", "do", "while", "until", "time"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*\+?=/;
const REDIRECT_ONLY = /^\d*(?:<<<|<<-?|>>|<>|>&|<&|&>>|&>|>\||<|>)$/;
const REDIRECT_ATTACHED = /^\d*(?:>>|>&|<&|&>>|&>|>|<)\S/;
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);
const SHELL_LONG_ARG = new Set(["--rcfile", "--init-file"]);
const STDIN_PATH = /^(?:\/dev\/stdin|\/dev\/fd\/\d+|\/proc\/self\/fd\/\d+|-)$/;
const COMPUTED = /[$\u0001]/;
const CASE_WORD = /(?:^|[\s;&|(])case\s/;
const RUNNERS = new Map([["npx", null], ["pnpx", null], ["bunx", null], ["npm", ["exec", "x"]], ["pnpm", ["dlx", "exec"]], ["yarn", ["dlx", "exec"]], ["bun", ["x"]]]);
const FALLBACK_WRAPPERS = new Set(["stdbuf", "setsid", "ionice", "taskset", "chronic", "doas", "su", "script", "watch", "parallel", "ssh", "docker", "tmux", "screen", "at", "batch"]);
const PYTHON_CODE = /^-[A-Za-z]*c$/;
const NODE_CODE = /^(?:-e|-p|--eval|--print)(?:=|$)/;
const INTERPRETER_CODE = new Map([["python", PYTHON_CODE], ["python2", PYTHON_CODE], ["python3", PYTHON_CODE], ["node", NODE_CODE], ["nodejs", NODE_CODE], ["perl", /^-[A-Za-z]*[eE]$/]]);
const ANSI_ESCAPES = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v", e: "\x1b", E: "\x1b", "\\": "\\", "'": "'", '"': '"', "?": "?" };
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function unparsed(reason) {
  const e = new Error(reason);
  e.unparsed = true;
  return e;
}

// Phase 1: split a command into command contexts. Each $( ), backtick and unquoted heredoc
// body's substitutions becomes its own context; quoted heredoc bodies and comments are dropped.
function contexts(cmd, depth, out) {
  if (depth > MAX_DEPTH) throw unparsed("nesting is deeper than the guard reads");
  out.push(scanContext(cmd, 0, null, depth, out).text);
  return out;
}

function readHeredocDelimiter(s, i) {
  let j = i;
  while (s[j] === " " || s[j] === "\t") j++;
  let word = "";
  let quoted = false;
  while (j < s.length && !/[\s;&|()<>]/.test(s[j])) {
    const ch = s[j];
    if (ch === "'" || ch === '"') {
      quoted = true;
      const end = s.indexOf(ch, j + 1);
      if (end === -1) throw unparsed("a heredoc delimiter quote is not closed");
      word += s.slice(j + 1, end);
      j = end + 1;
    } else if (ch === "\\") {
      quoted = true;
      word += s[j + 1] || "";
      j += 2;
    } else {
      word += ch;
      j++;
    }
  }
  if (word === "") throw unparsed("a heredoc has no delimiter");
  return { word, quoted, end: j };
}

function skipHeredocBodies(s, i, pending, depth, out) {
  let pos = i;
  for (const h of pending) {
    for (;;) {
      if (pos >= s.length) throw unparsed("a heredoc body is not terminated");
      const nl = s.indexOf("\n", pos);
      const lineEnd = nl === -1 ? s.length : nl;
      const line = s.slice(pos, lineEnd);
      const next = nl === -1 ? s.length : nl + 1;
      if ((h.strip ? line.replace(/^\t+/, "") : line) === h.word) {
        pos = next;
        break;
      }
      if (!h.quoted) scanContext(line, 0, null, depth, out, true);
      pos = next;
    }
  }
  return pos;
}

function scanContext(s, start, terminator, depth, out, bodyOnly = false) {
  let text = "";
  let quote = bodyOnly ? '"' : null;
  let parens = 0;
  let pending = [];
  let i = start;
  while (i < s.length) {
    const ch = s[i];
    if (quote === "'") {
      text += ch;
      if (ch === "'") quote = null;
      i++;
      continue;
    }
    if (ch === "\\") {
      text += s.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === "`") {
      if (depth + 1 > MAX_DEPTH) throw unparsed("nesting is deeper than the guard reads");
      const end = backtickEnd(s, i + 1);
      out.push(scanContext(s.slice(i + 1, end).replace(/\\([`$\\])/g, "$1"), 0, null, depth + 1, out).text);
      text += SUBST;
      i = end + 1;
      continue;
    }
    if (ch === "$" && s[i + 1] === "(") {
      if (depth + 1 > MAX_DEPTH) throw unparsed("nesting is deeper than the guard reads");
      const inner = scanContext(s, i + 2, ")", depth + 1, out);
      out.push(inner.text);
      text += SUBST;
      i = inner.end + 1;
      continue;
    }
    if (quote === '"') {
      text += ch;
      if (ch === '"' && !bodyOnly) quote = null;
      i++;
      continue;
    }
    if (ch === "$" && s[i + 1] === "'") {
      let k = i + 2;
      while (k < s.length && s[k] !== "'") k += s[k] === "\\" ? 2 : 1;
      text += s.slice(i, k + 1);
      i = k + 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      text += ch;
      i++;
      continue;
    }
    if (ch === "#" && (i === start || /[\s;&|()]/.test(s[i - 1]))) {
      while (i < s.length && s[i] !== "\n") i++;
      continue;
    }
    if (ch === "<" && s[i + 1] === "<" && s[i + 2] === "<") {
      text += "<<<";
      i += 3;
      continue;
    }
    if (ch === "<" && s[i + 1] === "<") {
      const strip = s[i + 2] === "-";
      const d = readHeredocDelimiter(s, i + (strip ? 3 : 2));
      pending.push({ word: d.word, quoted: d.quoted, strip });
      text += " ";
      i = d.end;
      continue;
    }
    if (ch === "\n" && pending.length > 0) {
      text += "\n";
      i = skipHeredocBodies(s, i + 1, pending, depth, out);
      pending = [];
      continue;
    }
    if (terminator === ")") {
      if (ch === "(") parens++;
      else if (ch === ")") {
        if (parens === 0) {
          if (CASE_WORD.test(text)) throw unparsed("a case statement inside $( ) is not read");
          return { text, end: i };
        }
        parens--;
      }
    }
    text += ch;
    i++;
  }
  if (bodyOnly) return { text, end: i };
  if (quote || terminator || pending.length > 0) throw unparsed("a quote, substitution or heredoc is not closed");
  return { text, end: i };
}

// Bash re-parses a backtick body after removing the backslash before ` $ and \, so a nested
// escaped backtick is a real substitution.
function backtickEnd(s, from) {
  let k = from;
  while (k < s.length) {
    if (s[k] === "\\") k += 2;
    else if (s[k] === "`") return k;
    else k++;
  }
  throw unparsed("a backtick substitution is not closed");
}

function ansiC(text, from) {
  let v = "";
  let k = from;
  while (k < text.length && text[k] !== "'") {
    if (text[k] !== "\\") {
      v += text[k++];
      continue;
    }
    const c = text[k + 1] || "";
    const rest = text.slice(k + 1, k + 10);
    let m;
    if (own(ANSI_ESCAPES, c)) {
      v += ANSI_ESCAPES[c];
      k += 2;
    } else if ((m = /^x([0-9A-Fa-f]{1,2})/.exec(rest)) || (m = /^u([0-9A-Fa-f]{1,4})/.exec(rest)) || (m = /^U([0-9A-Fa-f]{1,8})/.exec(rest))) {
      const cp = parseInt(m[1], 16);
      v += cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
      k += 1 + m[0].length;
    } else if ((m = /^[0-7]{1,3}/.exec(rest))) {
      v += String.fromCharCode(parseInt(m[0], 8) & 255);
      k += 1 + m[0].length;
    } else if (c === "c" && k + 2 < text.length) {
      v += String.fromCharCode(text.charCodeAt(k + 2) & 31);
      k += 3;
    } else {
      v += "\\" + c;
      k += 2;
    }
  }
  if (k >= text.length) throw unparsed("an ANSI-C quote is not closed");
  return { value: v, end: k };
}

// Phase 2: split one context into simple commands of unquoted words.
function simpleCommands(text) {
  const commands = [];
  let words = [];
  let word = null;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\") {
      if (text[i + 1] === "\n") {
        i++;
        continue;
      }
      word = (word || "") + (text[i + 1] || "");
      i++;
      continue;
    }
    if (ch === "$" && text[i + 1] === "'") {
      const d = ansiC(text, i + 2);
      word = (word || "") + d.value;
      i = d.end;
      continue;
    }
    if (ch === "$" && text[i + 1] === '"') continue;
    if (ch === "'") {
      const end = text.indexOf("'", i + 1);
      if (end === -1) throw unparsed("a quote is not closed");
      word = (word || "") + text.slice(i + 1, end);
      i = end;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let v = "";
      while (j < text.length && text[j] !== '"') {
        if (text[j] === "\\" && /["\\$`\n]/.test(text[j + 1] || "")) {
          if (text[j + 1] !== "\n") v += text[j + 1];
          j += 2;
          continue;
        }
        v += text[j];
        j++;
      }
      word = (word || "") + v;
      i = j;
      continue;
    }
    if (ch === " " || ch === "\t") {
      endWord();
      continue;
    }
    if (ch === "&" && ((word && /[<>]$/.test(word)) || text[i + 1] === ">")) {
      word = (word || "") + ch;
      continue;
    }
    if (ch === "\n" || ch === ";" || ch === "&" || ch === "|" || ch === "(" || ch === ")") {
      endCommand();
      continue;
    }
    word = (word || "") + ch;
  }
  endCommand();
  return commands;
}

function packageExecutable(word) {
  const at = word.startsWith("@") ? word.indexOf("@", 1) : word.indexOf("@");
  const name = at > 0 ? word.slice(0, at) : word;
  return own(PACKAGES, name) ? PACKAGES[name] : null;
}

const basename = (w) => w.slice(w.lastIndexOf("/") + 1);

function skipOptions(words, i, withArg) {
  while (i < words.length && words[i].startsWith("-") && words[i] !== "-") {
    if (words[i] === "--") return i + 1;
    i += withArg.has(words[i]) ? 2 : 1;
  }
  return i;
}

// Index of the first word after words[i] that is one of subs, passing options and at most one
// option argument after each option; -1 if a non-option word comes first.
function subcommandAt(words, i, subs) {
  let k = i + 1;
  while (k < words.length) {
    if (subs.includes(words[k])) return k;
    if (!words[k].startsWith("-")) return -1;
    k++;
    if (k < words.length && !words[k].startsWith("-") && !subs.includes(words[k])) k++;
  }
  return -1;
}

function runnerStart(words, i, name) {
  if (!RUNNERS.has(name)) return -1;
  const subs = RUNNERS.get(name);
  if (subs === null) return i + 1;
  const k = subcommandAt(words, i, subs);
  return k === -1 ? -1 : k + 1;
}

const fallback = (reason) => ({ fallback: reason });

// The invocation a simple command runs, nested command strings to parse (sh -c, eval, env -S,
// npx -c), a fallback (the whole command is scanned by mentioned()), or nothing.
function invocationOf(words) {
  let i = 0;
  for (;;) {
    while (i < words.length) {
      const w = words[i];
      if (RESERVED.has(w)) {
        i++;
        if (w === "time") while (i < words.length && words[i].startsWith("-")) i++;
      } else if (ASSIGNMENT.test(w)) i++;
      else if (REDIRECT_ONLY.test(w)) i += 2;
      else if (REDIRECT_ATTACHED.test(w)) i++;
      else break;
    }
    if (i >= words.length) return null;
    if (COMPUTED.test(words[i])) return fallback("the command name is computed at run time");
    const name = basename(words[i]);
    if (name === "env") {
      i++;
      while (i < words.length) {
        const w = words[i];
        if (w === "--") { i++; break; }
        if (w === "-S" || w === "--split-string") return { nested: [words.slice(i + 1).join(" ")] };
        if (w.startsWith("--split-string=")) return { nested: [[w.slice("--split-string=".length), ...words.slice(i + 1)].join(" ")] };
        if (/^-S./.test(w)) return { nested: [[w.slice(2), ...words.slice(i + 1)].join(" ")] };
        if (w === "-u" || w === "-C" || w === "--unset" || w === "--chdir") i += 2;
        else if (w.startsWith("-") || ASSIGNMENT.test(w)) i++;
        else break;
      }
      continue;
    }
    if (name === "sudo") {
      i = skipOptions(words, i + 1, new Set(["-u", "-g", "-h", "-p", "-C", "-D", "-r", "-t", "-U", "-T", "--user", "--group", "--host", "--prompt", "--chdir"]));
      continue;
    }
    if (name === "nohup") { i = skipOptions(words, i + 1, new Set()); continue; }
    if (name === "nice") { i = skipOptions(words, i + 1, new Set(["-n", "--adjustment"])); continue; }
    if (name === "timeout") {
      i = skipOptions(words, i + 1, new Set(["-s", "-k", "--signal", "--kill-after"])) + 1;
      continue;
    }
    if (name === "exec") { i = skipOptions(words, i + 1, new Set(["-a"])); continue; }
    if (name === "command") {
      const j = skipOptions(words, i + 1, new Set());
      if (words.slice(i + 1, j).some((o) => /^-[A-Za-z]*[vV]/.test(o))) return null;
      i = j;
      continue;
    }
    if (name === "coproc") { i += RESERVED.has(words[i + 2]) ? 2 : 1; continue; }
    if (name === "function") { i += 2; continue; }
    const from = runnerStart(words, i, name);
    if (from !== -1) {
      const c = words.findIndex((w, k) => k >= from && (w === "-c" || w === "--call" || w.startsWith("--call=")));
      if (c !== -1) {
        if (words[c].startsWith("--call=")) return { nested: [words[c].slice("--call=".length)] };
        if (c + 1 < words.length) return { nested: [words[c + 1]] };
      }
      i = skipOptions(words, from, new Set(["-p", "--package"]));
      if (i < words.length) {
        const pkg = packageExecutable(words[i]);
        if (pkg) return target(pkg, words.slice(i + 1));
      }
      continue;
    }
    if (name === "gh") {
      const k = subcommandAt(words, i, ["copilot"]);
      return k === -1 ? null : target("copilot", words.slice(k + 1));
    }
    if (SHELLS.has(name)) {
      let j = i + 1;
      let dashC = false;
      let stdin = false;
      while (j < words.length && /^[-+]./.test(words[j]) && words[j] !== "--") {
        const w = words[j++];
        if (w.startsWith("--")) {
          if (SHELL_LONG_ARG.has(w)) j++;
          continue;
        }
        for (const ch of w.slice(1)) {
          if (w[0] === "-" && ch === "c") dashC = true;
          if (w[0] === "-" && ch === "s") stdin = true;
          if (ch === "o" || ch === "O") j++;
        }
      }
      if (words[j] === "--") j++;
      if (dashC) return j < words.length ? { nested: [words[j]] } : null;
      while (j < words.length && (REDIRECT_ONLY.test(words[j]) || REDIRECT_ATTACHED.test(words[j]))) j += REDIRECT_ONLY.test(words[j]) ? 2 : 1;
      if (stdin || j >= words.length || STDIN_PATH.test(words[j])) return fallback("a shell reads its commands from stdin or a process substitution");
      return null;
    }
    if (name === "source" || name === ".") {
      const op = words[i + 1];
      return op === "<" || (op !== undefined && STDIN_PATH.test(op)) ? fallback("source reads a process substitution or stdin") : null;
    }
    if (FALLBACK_WRAPPERS.has(name)) return fallback(`${name} runs a command line the guard does not follow`);
    if (INTERPRETER_CODE.has(name)) {
      const args = words.slice(i + 1);
      const op = args.findIndex((a) => !a.startsWith("-"));
      const opts = op === -1 ? args : args.slice(0, op);
      if (opts.some((a) => INTERPRETER_CODE.get(name).test(a))) return fallback(`${name} runs a code string the guard does not read`);
      const pkg = op === -1 ? undefined : Object.keys(PACKAGES).find((p) => args[op].includes(`${p}/`));
      return pkg ? target(PACKAGES[pkg], args.slice(op + 1)) : null;
    }
    if (name === "eval") return { nested: [words.slice(i + 1).join(" ")] };
    return target(name, words.slice(i + 1));
  }
}

function target(name, args) {
  if (!own(EXECUTABLES, name)) return null;
  const exe = EXECUTABLES[name];
  if (args.length > 0 && args.every((a) => VERSION_HELP.has(a))) return null;
  if (exe.skip && exe.skip.includes(args[0])) return null;
  if (exe.needs === "print" && !args.some((a) => a === "--print" || a.startsWith("--print=") || /^-[A-Za-z]*p[A-Za-z]*$/.test(a))) return null;
  if (exe.needs === "exec" && !args.includes("exec") && !args.includes("e")) return null;
  return { invocation: { exe: name, provider: exe.provider, surface: exe.surface } };
}

function invocations(command, depth = 0) {
  const found = [];
  for (const ctx of contexts(command, depth, [])) {
    for (const words of simpleCommands(ctx)) {
      const r = invocationOf(words);
      if (!r) continue;
      if (r.fallback) throw unparsed(r.fallback);
      if (r.invocation) found.push(r.invocation);
      else for (const n of r.nested) {
        if (depth + 1 > MAX_DEPTH) throw unparsed("nesting is deeper than the guard reads");
        found.push(...invocations(n, depth + 1));
      }
    }
  }
  return found;
}

function mentioned(command) {
  const names = new Set();
  for (const m of command.matchAll(VENDOR_WORD)) names.add(m[1]);
  return [...names].map((exe) => ({ exe, provider: EXECUTABLES[exe].provider, surface: EXECUTABLES[exe].surface, unparsed: true }));
}

const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

function grantCheck(root, env, ref, provider, surface) {
  const stale = (reason) => ({ reason });
  if (typeof ref !== "string" || !HASHED.test(ref)) return stale("the grant reference it names is not a sha256 reference");
  const file = path.join(root, ".nomark", "audit", "high-agency-grants.jsonl");
  let raw;
  try {
    const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile()) return stale("the grant ledger is not a regular file");
      if (st.size > MAX_GRANT_LEDGER_BYTES) return stale("the grant ledger is over the size the guard reads");
      raw = fs.readFileSync(fd, "utf8");
    } finally {
      fs.closeSync(fd);
    }
  } catch (e) {
    return stale(e.code === "ENOENT" ? "the grant it names is not in the grant ledger (no ledger)" : "the grant ledger is not readable");
  }
  let grantId = null;
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      return stale("the grant ledger has a line that is not JSON");
    }
    if (o && typeof o === "object" && !o.type && typeof o.id === "string" && `sha256:${sha256(o.id)}` === ref) grantId = o.id;
  }
  if (grantId === null) return stale("the grant it names is not in the grant ledger");
  let verdict;
  try {
    const { grantVerdicts } = require(path.join(SCRIPTS, "lib", "route-grants.cjs"));
    verdict = grantVerdicts({ rows: [{ provider, surface }] }, new Date(), { projectDir: root, env, grantId })[`route:${provider}`];
  } catch {
    return stale("the grant it names cannot be revalidated here (route-grants.cjs unavailable or failed)");
  }
  if (verdict && verdict.ok === true) return { verdict };
  const code = verdict && typeof verdict.reason === "string" ? verdict.reason.split(":")[0] : "";
  return stale(`the grant it names does not revalidate for route:${provider} now (${REASON_CODE.test(code) ? code : "denied"})`);
}

const classOf = (rec) => (rec && rec.spec !== null && typeof rec.spec === "object" ? rec.spec.data_class : undefined);

// The data class of every decisions.jsonl line that parses and names the id as its
// decision_id, so a duplicate, junk or wrong-shape line cannot hide a recorded class.
function recordedClasses(root, id) {
  let lines;
  try {
    lines = rawLinesNaming(path.join(root, ...LEDGER_DIR, "decisions.jsonl"), id) || [];
  } catch {
    return [];
  }
  const classes = [];
  for (const line of lines) {
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    if (o !== null && typeof o === "object" && o.decision_id === id) classes.push(classOf(o));
  }
  return classes;
}

function readDecision(env) {
  const id = env.NOMARK_ROUTE_DECISION_ID || "";
  if (id === "") return { missing: "no routing Decision is named (NOMARK_ROUTE_DECISION_ID unset)" };
  if (!HEX64.test(id)) return { missing: "routing Decision (not echoed: not a 64-hex id) is not in the routing ledger" };
  const root = env.NOMARK_ROOT || env.CLAUDE_PROJECT_DIR || process.cwd();
  try {
    const open = openDecision(root, id);
    if (open.closed) return { id, root, record: open.record, classes: [classOf(open.record)], failure: "it is closed (a verified outcome is recorded); route a new decision" };
    if (open.advisory) return { missing: open.advisory };
    return { id, root, record: open.record, classes: [classOf(open.record)], attempt: open.attempt };
  } catch (e) {
    if (!e.cannotUse) throw e;
    return { id, root, record: e.record, classes: recordedClasses(root, id), failure: e.message };
  }
}

function restrictedClass(state) {
  if (state.classes.length === 0) return "has no decision line the guard can read, so its data class is unknown (fails closed)";
  const k = state.classes.findIndex((c) => !SEAT_PERMITTED.includes(c));
  return k === -1 ? null : `records data class ${show(state.classes[k])}`;
}

function seatClassViolation(state) {
  const why = restrictedClass(state);
  return why ? `routing Decision ${state.id} ${why}; the §7 matrix permits only ${SEAT_PERMITTED.join(", ")} data on a seat surface. Blocked in every profile.` : null;
}

// STORY-R24: under a Decision whose class a seat does not permit, any tool call is refused
// while a seat credential is reachable, so a vendor call the lexer misses has nothing to use.
function custodyViolation(env, decision, cwd, sys) {
  let state;
  try {
    state = decision();
  } catch {
    state = { id: env.NOMARK_ROUTE_DECISION_ID, classes: [] };
  }
  // Owner decision (b), 2026-12-14: only a 64-hex id reaches here, so a missing one has no
  // ledger line and its data class is unknown.
  if (state.missing) state = { id: env.NOMARK_ROUTE_DECISION_ID, classes: [] };
  const why = restrictedClass(state);
  if (!why) return null;
  const found = seatCredentials(env, cwd, sys);
  if (found.length === 0) return null;
  return `routing Decision ${state.id} ${why}, so this session must hold no seat credential, but a seat credential is reachable: ${found.join(", ")} (values never read or shown). Blocked in every profile, for every tool call. Run restricted work under an account with no seat credential (STORY-R24; docs/reference/router.md "Credential custody").`;
}

function check(inv, state, env, catalog, doc) {
  if (state.missing) return { blocking: true, text: `${state.missing}.` };
  if (inv.surface === "seat") {
    const violation = seatClassViolation(state);
    if (violation) return { dataClass: true, text: violation };
  }
  const rec = state.record;
  const spec = rec && rec.spec !== null && typeof rec.spec === "object" ? rec.spec : {};
  const against = `routing Decision ${state.id}`;
  if (state.failure) return { blocking: true, text: `${against} cannot be used: ${state.failure} (fails closed).` };
  let want;
  try {
    want = expectedAlias(rec, state.attempt, catalog);
  } catch (e) {
    if (!e.cannotUse) throw e;
    return { blocking: true, text: `${against} cannot be used: ${e.message} (fails closed).` };
  }
  const rows = catalog();
  if (!rows) return { blocking: true, text: `${against} cannot be checked: the provider catalog is not readable (fails closed).` };
  const row = rows.find((r) => r.route_id === want.route);
  if (!row) return { blocking: true, text: `${against} attempt ${state.attempt} routes to ${show(want.route)}, which is not in the provider catalog (fails closed).` };
  if (row.provider !== inv.provider || row.surface !== inv.surface) {
    return { blocking: true, text: `route mismatch: ${against} attempt ${state.attempt} expects provider ${show(row.provider)} surface ${show(row.surface)} (route ${show(row.route_id)}), not ${inv.provider}/${inv.surface}.` };
  }
  const org = row.account !== null && typeof row.account === "object" ? row.account.org : undefined;
  if (org !== spec.org) {
    return { blocking: true, text: `${against} route ${show(row.route_id)} is no longer eligible: its account org ${show(org)} is not the task org ${show(spec.org)}.` };
  }
  const authority = spec.authority !== null && typeof spec.authority === "object" ? spec.authority : {};
  let verdict = null;
  if (authority.high_agency_grant_id !== undefined) {
    const grant = grantCheck(state.root, env, authority.high_agency_grant_id, inv.provider, inv.surface);
    if (grant.reason) return { blocking: true, text: `stale grant: ${against} — ${grant.reason} (fails closed).` };
    verdict = grant.verdict;
  }
  const ineligible = ineligibility(state, doc(), row, verdict);
  return ineligible ? { blocking: true, text: ineligible } : null;
}

function evaluate(command, env, decision) {
  let found;
  let note = "";
  try {
    if (Buffer.byteLength(command, "utf8") > MAX_COMMAND_BYTES) throw unparsed(`the command is over ${MAX_COMMAND_BYTES} bytes`);
    found = invocations(command);
  } catch (e) {
    if (!e.unparsed) throw e;
    found = mentioned(command);
    note = ` (command not parsed: ${e.message}; every vendor CLI it names is checked)`;
  }
  if (found.length === 0) return [];
  const state = decision();
  let read;
  const doc = () => (read === undefined ? (read = readCatalog(state.root)) : read);
  const catalog = () => (doc() ? read.rows : null);
  const findings = [];
  const seen = new Set();
  for (const inv of found) {
    const key = `${inv.exe}|${inv.provider}|${inv.surface}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const f = check(inv, state, env, catalog, doc);
    if (f) findings.push({ ...f, text: `${inv.provider}/${inv.surface} CLI (${inv.exe})${note}: ${f.text}` });
  }
  return findings;
}

const REMEDY = "Route the work with route.cjs score --record and start the session with NOMARK_ROUTE_DECISION_ID set to that Decision (a Bash-tool export mid-session does not reach hooks). STORY-R11.";

function run(input, env = process.env, sys = SYSTEM) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes(HOOK_ID)) return { exitCode: 0 };
  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }
  if (ctx === null || typeof ctx !== "object") return { exitCode: 0 };
  const command = ctx.tool_name === "Bash" && ctx.tool_input ? ctx.tool_input.command : undefined;

  let state;
  const decision = () => (state === undefined ? (state = readDecision(env)) : state);
  let findings = [];
  if (typeof command === "string") {
    try {
      findings = evaluate(command, env, decision);
    } catch {
      findings = mentioned(command).length > 0
        ? [{ blocking: true, text: "a vendor CLI is named but the guard hit an internal error evaluating it (fails closed)." }]
        : [];
    }
  }
  const routed = findings.length > 0;
  let named = false;
  try {
    named = HEX64.test(env.NOMARK_ROUTE_DECISION_ID || "");
  } catch {
    named = false;
  }
  if (named) {
    let custody;
    try {
      const cwd = typeof ctx.cwd === "string" && ctx.cwd !== "" ? path.resolve(ctx.cwd) : process.cwd();
      custody = custodyViolation(env, decision, cwd, sys);
    } catch {
      custody = "the seat-credential check hit an internal error under a named routing Decision (fails closed). Blocked in every profile.";
    }
    if (custody) findings.push({ dataClass: true, text: custody });
  }
  if (findings.length === 0) return { exitCode: 0 };

  let stderr = findings.map((f) => `[ROUTE-EGRESS-GUARD] ${f.text}\n`).join("");
  if (routed) stderr += `[ROUTE-EGRESS-GUARD] ${REMEDY}\n`;
  if (findings.some((f) => f.dataClass)) {
    return { exitCode: 2, stderr: stderr + "[ROUTE-EGRESS-GUARD] Blocked (data class, every profile).\n" };
  }
  if (env.NOMARK_HOOK_PROFILE === "strict") {
    return { exitCode: 2, stderr: stderr + "[ROUTE-EGRESS-GUARD] Blocked (strict profile).\n" };
  }
  return { exitCode: 0, stderr };
}

if (require.main === module) {
  let input = "";
  try {
    input = fs.readFileSync(0, "utf8");
  } catch {
    process.exit(0);
  }
  const verdict = run(input);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS, invocations, SYSTEM };
