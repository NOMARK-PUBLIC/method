#!/usr/bin/env node
/**
 * PreToolUse (Edit/Write): Test-integrity guard.
 *
 * Enforces CHARTER Article II ("no false completion") mechanically: catches the
 * classic way an agent fakes a green suite — disabling tests (.skip/.only/xit)
 * or removing/weakening assertions to make them pass.
 *
 * Compares the pre-edit text against the post-edit text and flags only what the
 * edit *introduces* (new skip markers) or *removes* (assertions). Pre-existing
 * skips are not flagged.
 *
 * WARN by default. Blocks (exit 2) only under NOMARK_HOOK_PROFILE=strict, matching
 * governance-capture's enforcement model. Inert outside test files.
 *
 * Hook ID: test-integrity
 */
const fs = require("fs");
const path = require("path");

const TEST_FILE_PATTERNS = [
  /\.(test|spec)\.[cm]?[jt]sx?$/, // foo.test.ts, foo.spec.jsx, foo.test.mjs
  /\/__tests__\//, // any file under __tests__/
  /(^|\/)test_[^/]+\.py$/, // test_foo.py
  /_test\.py$/, // foo_test.py
  /_test\.go$/, // foo_test.go
  /(_spec|_test)\.rb$/, // foo_spec.rb, foo_test.rb
];

// Markers that disable or focus tests (a focused suite silently skips the rest).
const SKIP_MARKERS = [
  { name: ".skip / .only", re: /\b(?:describe|it|test|context|suite)\.(?:skip|only)\b/g },
  { name: "xit / xdescribe", re: /\bx(?:it|describe|test|context)\s*\(/g },
  { name: "fit / fdescribe (focus)", re: /\bf(?:it|describe)\s*\(/g },
  { name: "pytest skip/xfail", re: /@(?:pytest\.mark\.(?:skip|skipif|xfail)|unittest\.skip)/g },
  { name: "pytest.skip()", re: /\bpytest\.skip\s*\(/g },
  { name: "t.Skip() (Go)", re: /\bt\.Skip\s*\(/g },
];

// Active-assertion fingerprints across common test stacks.
const ASSERT_RE =
  /\b(?:expect\s*\(|assert\b|assertEqual|assertEquals|assertTrue|assertFalse|assertNotNull|assertRaises|t\.Error|t\.Fatal|assert_eq!|assert!|require\.(?:Equal|NoError|True|False|Nil|NotNil)|EXPECT_[A-Z]|ASSERT_[A-Z])/g;

// Assertions hidden behind a comment line (commented-out, not deleted).
const COMMENTED_ASSERT_RE =
  /^\s*(?:\/\/|#|\/\*|\*)\s*(?:expect\s*\(|assert\b|assertEqual|assertTrue|EXPECT_[A-Z]|ASSERT_[A-Z])/gm;

function count(text, re) {
  if (!text) return 0;
  const m = text.match(re);
  return m ? m.length : 0;
}

function readStdin() {
  // fd 0 is portable across shell pipes and spawned pipes; /dev/stdin can throw
  // ENXIO under some spawn configurations, so fall back to it only second.
  try {
    return fs.readFileSync(0, "utf8");
  } catch {}
  try {
    return fs.readFileSync("/dev/stdin", "utf8");
  } catch {}
  return "";
}

function isTestFile(filePath) {
  return TEST_FILE_PATTERNS.some((p) => p.test(filePath));
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || "").includes("test-integrity")) {
    return { exitCode: 0 };
  }
  if (env.NOMARK_HOOK_PROFILE === "minimal") {
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const toolName = ctx.tool_name || "";
  if (toolName !== "Edit" && toolName !== "Write") {
    return { exitCode: 0 };
  }

  const filePath = ctx.tool_input?.file_path || "";
  if (!filePath || !isTestFile(filePath)) {
    return { exitCode: 0 };
  }

  // Resolve before/after text for the edit.
  let before = "";
  let after = "";
  if (toolName === "Edit") {
    before = ctx.tool_input?.old_string || "";
    after = ctx.tool_input?.new_string || "";
  } else {
    after = ctx.tool_input?.content || "";
    try {
      before = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
    } catch {
      before = "";
    }
  }

  const violations = [];

  // Newly introduced skip/only/focus markers.
  for (const { name, re } of SKIP_MARKERS) {
    const delta = count(after, re) - count(before, re);
    if (delta > 0) {
      violations.push(`introduces ${delta} disabled/focused test marker (${name})`);
    }
  }

  // Net assertion removal.
  const assertDelta = count(before, ASSERT_RE) - count(after, ASSERT_RE);
  if (assertDelta > 0) {
    violations.push(`removes ${assertDelta} assertion(s) from a test file`);
  }

  // Assertions commented out rather than deleted.
  const commentDelta = count(after, COMMENTED_ASSERT_RE) - count(before, COMMENTED_ASSERT_RE);
  if (commentDelta > 0) {
    violations.push(`comments out ${commentDelta} assertion(s)`);
  }

  if (violations.length === 0) {
    return { exitCode: 0 };
  }

  const base = path.basename(filePath);
  let stderr = `[TEST-INTEGRITY] ${base}: this edit ${violations.join("; ")}.\n`;
  stderr +=
    "[TEST-INTEGRITY] CHARTER Article II: a suite passes only when tests actually run and assert. " +
    "Fix the code under test, not the test. If the skip is genuinely warranted, say so explicitly.\n";

  if (env.NOMARK_HOOK_PROFILE === "strict") {
    stderr += "[TEST-INTEGRITY] Blocked (strict profile).\n";
    return { exitCode: 2, stderr };
  }
  return { exitCode: 0, stderr };
}

const HOOK_ID = "test-integrity";
const HOOK_EVENTS = ["PreToolUse"];

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
