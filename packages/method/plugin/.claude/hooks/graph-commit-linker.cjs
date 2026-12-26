#!/usr/bin/env node
/**
 * PostToolUse: Graph Commit Linker
 * After a git commit, extracts the commit SHA and message,
 * parses story/feature references, and links them into .nomark/graph.json.
 * Also updates graph.json from SOLUTION.md and progress.md on every commit
 * so the graph stays current mid-session, not just at session end.
 * Hook ID: graph-commit-linker
 */
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const HOOK_ID = "graph-commit-linker";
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
  let stderrOut = "";
  const writeErr = (s) => {
    stderrOut += s;
  };

  if ((env.NOMARK_DISABLED_HOOKS || "").includes("graph-commit-linker")) {
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const toolName = ctx.tool_name || "";

  // Only fire after Bash commands that contain "git commit"
  if (toolName !== "Bash") {
    return { exitCode: 0 };
  }

  const command = ctx.tool_input?.command || "";
  if (!command.includes("git commit")) {
    return { exitCode: 0 };
  }

  // Check the tool actually succeeded (exit 0)
  const toolOutput = ctx.tool_output?.stdout || ctx.tool_output || "";
  // If the commit was aborted or failed, skip
  if (typeof toolOutput === "string" && (
    toolOutput.includes("nothing to commit") ||
    toolOutput.includes("Aborting commit") ||
    toolOutput.includes("no changes added")
  )) {
    return { exitCode: 0 };
  }

  // Get the latest commit info
  let commitHash, commitMessage, commitDate, commitFiles;
  try {
    commitHash = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
    commitMessage = execSync("git log -1 --format=%s", { encoding: "utf8" }).trim();
    commitDate = execSync("git log -1 --format=%aI", { encoding: "utf8" }).trim();
    commitFiles = execSync("git diff-tree --no-commit-id --name-only -r HEAD", { encoding: "utf8" }).trim().split("\n").filter(Boolean);
  } catch {
    // Not in a git repo or git failed
    return { exitCode: 0 };
  }

  const projectDir = env.CLAUDE_PROJECT_DIR || process.cwd();
  const graphPath = path.resolve(projectDir, ".nomark/graph.json");

  // Load or create graph
  let graph;
  try {
    graph = JSON.parse(fs.readFileSync(graphPath, "utf8"));
  } catch {
    // No graph yet — create minimal structure
    graph = {
      version: 1,
      "$schema": "nomark-graph-v1",
      description: "Traceability graph",
      last_rebuilt: new Date().toISOString(),
      nodes: {},
      edges: [],
    };
  }

  const nodes = graph.nodes || {};
  const edges = graph.edges || [];
  const edgeSet = new Set(edges.map(e => `${e.from}|${e.to}|${e.rel}`));

  function addEdge(from, to, rel) {
    const key = `${from}|${to}|${rel}`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      edges.push({ from, to, rel });
    }
  }

  // Create commit node
  const commitId = `commit:${commitHash}`;
  nodes[commitId] = {
    type: "commit",
    hash: commitHash,
    message: commitMessage,
    date: commitDate,
    files_changed: commitFiles.length,
  };

  // Parse story references from commit message
  // Patterns: US-001, STORY-001, ADV-001, SEP-001, AUDIT-001, NOM-123
  const storyRefs = commitMessage.match(/(?:US|STORY|ADV|SEP|AUDIT)-\d+/g) || [];
  const linearRefs = commitMessage.match(/NOM-\d+/g) || [];

  // Parse feature references
  const featureRefs = commitMessage.match(/F-\d+/g) || [];

  // Parse epic references
  const epicRefs = commitMessage.match(/EP-\d+/g) || [];

  // Link commit to stories
  for (const ref of storyRefs) {
    // Find the scoped story ID in the graph (could be F-XXX/US-001)
    const scopedIds = Object.keys(nodes).filter(
      k => nodes[k].type === "story" && (k === ref || k.endsWith(`/${ref}`) || nodes[k].raw_id === ref)
    );

    if (scopedIds.length > 0) {
      for (const sid of scopedIds) {
        addEdge(sid, commitId, "shipped_by");
      }
    } else {
      // Story not in graph yet — link with raw ID, session-end rebuild will resolve
      addEdge(ref, commitId, "shipped_by");
    }
  }

  // Link commit to features
  for (const ref of featureRefs) {
    addEdge(commitId, ref, "contributes_to");
  }

  // Link commit to Linear issues
  for (const ref of linearRefs) {
    addEdge(commitId, ref, "resolves");
  }

  // If no explicit references found, try to infer from progress.md
  if (storyRefs.length === 0 && featureRefs.length === 0) {
    try {
      const progress = fs.readFileSync(path.resolve(projectDir, "progress.md"), "utf8");

      // Find IN PROGRESS story
      const inProgress = progress.match(/###\s+((?:US|STORY|ADV|SEP|AUDIT)-\d+)[:\s]+.+?\n[\s\S]*?\*\*Status:\*\*\s*IN PROGRESS/g);
      if (inProgress) {
        for (const block of inProgress) {
          const storyMatch = block.match(/((?:US|STORY|ADV|SEP|AUDIT)-\d+)/);
          if (storyMatch) {
            addEdge(storyMatch[1], commitId, "shipped_by");
          }
        }
      }

      // Find active feature
      const activeFeature = progress.match(/\*\*Feature:\*\*\s*(F-\d+)/);
      if (activeFeature) {
        addEdge(commitId, activeFeature[1], "contributes_to");
      }
    } catch {
      // No progress.md — that's fine
    }
  }

  // If still no links, check which files changed against known features/stories
  if (storyRefs.length === 0 && featureRefs.length === 0) {
    // At minimum, the commit is recorded as an orphan node — still useful for audit
    writeErr(
      `[GRAPH] Commit ${commitHash} has no story/feature reference in message.\n` +
      `  Tip: Use 'feat: [US-XXX] description' or mention F-XXX in commit messages.\n`
    );
  }

  // Self-healing graph (durable cross-layer traceability): rather than this hook's
  // incremental, divergence-prone write (a second parser that drifts from
  // solution-graph.cjs and accretes dangling edges), rebuild the WHOLE graph
  // deterministically from canonical sources — SOLUTION.md + progress(+archive) +
  // git log (~200ms, idempotent, 0 dangling). The just-made commit is already in
  // `git log`, so it is captured. Defensive: never block the commit; fall back to
  // the incremental write only if rebuild genuinely fails.
  let rebuilt = false;
  try {
    execSync(`node "${path.resolve(projectDir, "scripts/solution-graph.cjs")}" rebuild`, {
      encoding: "utf8",
      stdio: "pipe",
      cwd: projectDir,
    });
    rebuilt = true;
  } catch (err) {
    writeErr(`[GRAPH] rebuild failed, falling back to incremental write: ${err.message}\n`);
  }
  if (!rebuilt) {
    graph.nodes = nodes;
    graph.edges = edges;
    graph.last_rebuilt = new Date().toISOString();
    try {
      fs.mkdirSync(path.dirname(graphPath), { recursive: true });
      fs.writeFileSync(graphPath, JSON.stringify(graph, null, 2));
    } catch (err) {
      writeErr(`[GRAPH] Failed to write graph.json: ${err.message}\n`);
    }
  }

  // Report what was linked
  const links = [];
  if (storyRefs.length) links.push(`stories: ${storyRefs.join(", ")}`);
  if (featureRefs.length) links.push(`features: ${featureRefs.join(", ")}`);
  if (linearRefs.length) links.push(`linear: ${linearRefs.join(", ")}`);

  if (links.length > 0) {
    writeErr(`[GRAPH] Linked commit ${commitHash} → ${links.join("; ")}\n`);
  } else {
    writeErr(`[GRAPH] Recorded commit ${commitHash} (unlinked — add story/feature refs to commit messages)\n`);
  }

  // Peer graph outcome backfill
  // When a commit references a story, check if that story is now DONE in progress.md
  // and backfill outcome on peer graph messages tagged to that story
  backfillPeerOutcomes(projectDir, commitHash, storyRefs, writeErr);

  return stderrOut ? { exitCode: 0, stderr: stderrOut } : { exitCode: 0 };
}

function backfillPeerOutcomes(projectDir, commitHash, storyRefs, writeErr) {
  if (storyRefs.length === 0) return;

  const peerGraphPath = path.resolve(projectDir, ".nomark/peers/graph.json");
  let peerGraph;
  try {
    peerGraph = JSON.parse(fs.readFileSync(peerGraphPath, "utf8"));
  } catch {
    return; // No peer graph yet
  }

  if (!peerGraph.messages || peerGraph.messages.length === 0) return;

  // Check progress.md for DONE stories
  let progress = "";
  try {
    progress = fs.readFileSync(path.resolve(projectDir, "progress.md"), "utf8");
  } catch {
    return;
  }

  let changed = false;
  for (const storyId of storyRefs) {
    // Check if this story is marked DONE in progress.md
    const donePattern = new RegExp(
      `###\\s+${storyId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[:\\s]+.+?\\n[\\s\\S]*?\\*\\*Status:\\*\\*\\s*DONE`,
    );
    const isDone = donePattern.test(progress);

    if (!isDone) continue;

    // Backfill outcome on peer messages tagged to this story
    for (const msg of peerGraph.messages) {
      if (msg.outcome !== null) continue;
      if (msg.context && msg.context.story === storyId) {
        msg.outcome = "success";
        msg.outcome_evidence = `commit:${commitHash}`;
        changed = true;
      }
    }
  }

  if (changed) {
    peerGraph.last_updated = new Date().toISOString();
    try {
      fs.writeFileSync(peerGraphPath, JSON.stringify(peerGraph, null, 2));
      writeErr(`[PEERS] Backfilled outcomes for stories: ${storyRefs.join(", ")}\n`);
    } catch (err) {
      writeErr(`[PEERS] Failed to backfill outcomes: ${err.message}\n`);
    }

    // Archive the backfill events
    const archiveDir = path.resolve(projectDir, ".nomark/peers/archive");
    const date = new Date().toISOString().split("T")[0];
    const archivePath = path.resolve(archiveDir, `${date}.jsonl`);
    try {
      fs.mkdirSync(archiveDir, { recursive: true });
      for (const storyId of storyRefs) {
        fs.appendFileSync(archivePath, JSON.stringify({
          type: "outcome_backfill",
          story: storyId,
          outcome: "success",
          evidence: `commit:${commitHash}`,
          ts: new Date().toISOString(),
        }) + "\n");
      }
    } catch {
      // Non-blocking
    }
  }
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
