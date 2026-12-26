#!/usr/bin/env node
/**
 * check-pr-attribution.cjs — AI-attribution gate for the PUBLISHED pull-request
 * body and title.
 *
 * Intent
 *   CLAUDE.md's "DO NOT" forbids attributing AI tooling anywhere, by any
 *   method, including on pull requests. `commit-attribution-guard` enforces
 *   that at PreToolUse, on the text a tool call carries. A PR body is a second
 *   surface: the platform can append a "Generated with Claude Code" footer or a
 *   bare `claude.ai/code/session_…` link AFTER the tool call returns, and a
 *   human can paste one into the body later. That text exists only on GitHub,
 *   so GitHub's event payload is the only place it can be read. This gate reads
 *   it there.
 *
 *   It DETECTS; it cannot PREVENT. The footer still lands on the PR. What this
 *   gate buys is that the PR reports red and — while the workflow's job name,
 *   "no AI attribution on the PR body or title", is a required status check on
 *   `main` — cannot merge until a human edits the body. The version-controlled
 *   ruleset (.github/rulesets/main-required-checks.json) carries that context;
 *   applying it to the repository is a repository-admin action, and until it is
 *   applied the gate is advisory. It does not remove the footer, and no
 *   repo-side control can: the body is not in git, so a new commit does not
 *   clear it.
 *
 * Failure Mode
 *   exit 0  no attribution found (including a PR with a genuinely empty body)
 *   exit 1  attribution found — every offending line is printed to stderr,
 *           named by the pattern that matched, with the remedy
 *   exit 2  gate misconfigured — PR_TITLE or PR_BODY absent from the
 *           environment. Fails CLOSED. A workflow `env:` block always SETS
 *           both vars (an empty string when the payload field is null), so
 *           "absent" and "empty" are distinguishable and mean different
 *           things: absent is a broken gate, empty is a clean PR.
 *
 * Validation
 *   node scripts/check-pr-attribution.cjs --selftest
 *     asserts the gate goes red on a real observed footer and green on a clean
 *     body, so a run that passes has been shown capable of failing.
 *   node --test scripts/__tests__/check-pr-attribution.test.cjs
 *
 * Trust Boundary
 *   PR_TITLE and PR_BODY are ATTACKER-CONTROLLED: anyone who can open a pull
 *   request writes them. They MUST reach this process through `env:`, never
 *   through `${{ }}` interpolation inside a workflow `run:` line — inline
 *   interpolation there is remote code execution on the runner. This matters
 *   doubly here, because the body of a PR *about* attribution contains the very
 *   strings being matched. The values are only ever read from process.env and
 *   matched against regexes; nothing is executed, no shell is spawned, no
 *   network call and no token is used.
 *
 * Invariants
 *   The matcher is IMPORTED from commit-attribution-guard.cjs, never
 *   re-declared, so the hook and this gate can never disagree about what counts
 *   as attribution. Requiring that file has no side effects — its CLI is behind
 *   `require.main === module`. The consequence is that loosening the hook's
 *   patterns would silently loosen this gate, which is why the test suite pins
 *   the observed real-world footer strings LITERALLY rather than by reference
 *   to the shared pattern list.
 *
 * Evidence Contract
 *   stderr names each hit as `[<pattern name>] <line>`; the exit code is the
 *   verdict. Nothing is written to disk and no state is carried between runs.
 *
 * Extension Point
 *   Any other GitHub surface whose final text is only observable on the
 *   platform (issue bodies, review comments) can be gated the same way: set the
 *   payload field into an env var and call checkText().
 */
const { resolveHarnessHook, layoutsTried } = require("./lib/harness-hook.cjs");

const guardPath = resolveHarnessHook(__dirname, "commit-attribution-guard.cjs");
if (!guardPath) {
  process.stderr.write(
    `cannot locate commit-attribution-guard.cjs from ${__dirname} — looked under ${layoutsTried()}\n`
  );
  process.exit(2);
}
const { findAttribution } = require(guardPath);

const REQUIRED_ENV = ["PR_TITLE", "PR_BODY"];

const REMEDY = [
  "Remedy: edit the pull request body/title on GitHub to remove the attribution.",
  "The PR body is not stored in git, so pushing a new commit will NOT clear it.",
  "Do not add the offending text back in a later edit — this gate re-runs on `edited`.",
].join("\n");

/** [surface, hits] for each env-supplied field carrying attribution. */
function checkText(fields) {
  const found = [];
  for (const [surface, text] of fields) {
    const hits = findAttribution(text);
    if (hits.length) found.push([surface, hits]);
  }
  return found;
}

function report(found, write) {
  write("AI attribution found on the published pull request.\n");
  write("CLAUDE.md: never attribute AI tooling on any git or GitHub surface.\n\n");
  for (const [surface, hits] of found) {
    write(`  ${surface}:\n`);
    for (const h of hits) write(`    - [${h.name}] ${h.line}\n`);
  }
  write(`\n${REMEDY}\n`);
}

function main(env, write) {
  const missing = REQUIRED_ENV.filter((k) => !(k in env));
  if (missing.length) {
    write(`check-pr-attribution: misconfigured — ${missing.join(", ")} absent from the environment.\n`);
    write("The workflow must pass the payload through `env:` (never `${{ }}` inside `run:`).\n");
    return 2;
  }
  const found = checkText([
    ["PR title", env.PR_TITLE],
    ["PR body", env.PR_BODY],
  ]);
  if (!found.length) return 0;
  report(found, write);
  return 1;
}

/** Real strings observed on published PRs, pinned literally so a pattern regression goes red. */
const SELFTEST_CASES = [
  { name: "platform footer", body: "body\n\n---\n_Generated by [Claude Code](https://claude.ai/code/session_01ABC)_", expect: 1 },
  { name: "bare session link", body: "body\n\nhttps://claude.ai/code/session_01ABC", expect: 1 },
  { name: "clean body", body: "Fixes the parser. Verified with `node --test`.", expect: 0 },
  { name: "empty body", body: "", expect: 0 },
];

function selftest() {
  let failed = 0;
  for (const c of SELFTEST_CASES) {
    const got = main({ PR_TITLE: "chore: x", PR_BODY: c.body }, () => {});
    if (got !== c.expect) {
      console.error(`  FAIL ${c.name}: expected exit ${c.expect}, got ${got}`);
      failed++;
    }
  }
  if (main({ PR_TITLE: "chore: x" }, () => {}) !== 2) {
    console.error("  FAIL missing PR_BODY: expected exit 2 (fail closed)");
    failed++;
  }
  if (failed) {
    console.error(`check-pr-attribution selftest: FAIL — ${failed} case(s); the gate is not trustworthy`);
    return 1;
  }
  console.log("check-pr-attribution selftest: PASS — gate goes red on an observed footer, green on a clean body");
  return 0;
}

if (require.main === module) {
  const code = process.argv.includes("--selftest")
    ? selftest()
    : main(process.env, (s) => process.stderr.write(s));
  process.exit(code);
}

module.exports = { main, checkText, selftest, REQUIRED_ENV };
