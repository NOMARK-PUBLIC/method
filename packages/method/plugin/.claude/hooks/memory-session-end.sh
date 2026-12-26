#!/usr/bin/env bash
# NOMARK Memory — Session End Hook
# 1. Commits any memory files written during the session
# 2. Rebuilds .nomark/index.json from memory file YAML frontmatter
# Fires on: SessionEnd

set -euo pipefail

MEMORY_DIR=".nomark/memory"
NOMARK_DIR=".nomark"

# Not a git repo — nothing to do
if ! git rev-parse --git-dir &>/dev/null; then
  printf '{"continue": true}\n'
  exit 0
fi

# Rebuild index from memory file frontmatter AND rebuild graph.json
python3 - "$MEMORY_DIR" "$NOMARK_DIR" <<'PYEOF'
import json, os, sys, re
from datetime import datetime

memory_dir = sys.argv[1]
nomark_dir = sys.argv[2]
index_path = os.path.join(nomark_dir, "index.json")
graph_path = os.path.join(nomark_dir, "graph.json")
solution_path = "SOLUTION.md"
progress_path = "progress.md"

sessions = []
decisions = []
tags = {}

# --- Shared YAML frontmatter parser ---
def parse_frontmatter(content):
    """Parse YAML frontmatter from markdown content. Returns (meta_dict, body) or (None, content)."""
    fm_match = re.match(r'^---\n(.*?)\n---\n(.*)', content, re.DOTALL)
    if not fm_match:
        return None, content
    fm_text = fm_match.group(1)
    body = fm_match.group(2)
    meta = {}
    for line in fm_text.split("\n"):
        if ":" in line:
            key, _, val = line.partition(":")
            key = key.strip()
            val = val.strip()
            if val.startswith("[") and val.endswith("]"):
                val = [v.strip().strip("'\"") for v in val[1:-1].split(",") if v.strip()]
            meta[key] = val
    return meta, body

# ============================================================
# PHASE 1: Rebuild index.json (existing logic)
# ============================================================
if os.path.isdir(memory_dir):
    for fname in sorted(os.listdir(memory_dir)):
        if not fname.endswith(".md"):
            continue

        fpath = os.path.join(memory_dir, fname)
        content = open(fpath).read()
        meta, body = parse_frontmatter(content)

        if meta is None:
            sessions.append({
                "file": fname,
                "date": fname.replace(".md", ""),
                "structured": False
            })
            continue

        session_entry = {
            "file": fname,
            "date": meta.get("date", fname.replace(".md", "")),
            "feature": meta.get("feature", None),
            "stories": meta.get("stories", []),
            "structured": True
        }

        if "decisions" in meta:
            if isinstance(meta["decisions"], list):
                for d in meta["decisions"]:
                    decisions.append({"session": fname, "ref": d})

        file_tags = meta.get("tags", [])
        if isinstance(file_tags, list):
            for tag in file_tags:
                tags.setdefault(tag, []).append(fname)

        sessions.append(session_entry)

index = {
    "$schema": "nomark-index-v1",
    "last_rebuilt": datetime.now().isoformat(),
    "sessions": sessions,
    "decisions": decisions,
    "tags": tags,
    "features_active": [],
    "stories_by_status": {"TODO": [], "IN_PROGRESS": [], "DONE": [], "BLOCKED": []},
    "session_count": len(sessions),
    "structured_count": sum(1 for s in sessions if s.get("structured"))
}

os.makedirs(nomark_dir, exist_ok=True)
with open(index_path, "w") as f:
    json.dump(index, f, indent=2)

# ============================================================
# PHASE 2: Rebuild graph.json from SOLUTION.md + memory + progress.md
# ============================================================
nodes = {}
edges = []
edge_set = set()  # dedup by (from, to, rel)

def add_node(nid, ntype, **kwargs):
    if nid in nodes:
        nodes[nid].update(kwargs)
    else:
        nodes[nid] = {"type": ntype, **kwargs}

def add_edge(frm, to, rel):
    key = (frm, to, rel)
    if key not in edge_set:
        edge_set.add(key)
        edges.append({"from": frm, "to": to, "rel": rel})

# --- Parse SOLUTION.md for epics and features ---
if os.path.exists(solution_path):
    sol = open(solution_path).read()

    # Extract Epic Registry section only (between "### Epic Registry" and next "---")
    epic_section_m = re.search(r'### Epic Registry\s*\n(.*?)(?:\n---|\Z)', sol, re.DOTALL)
    epic_section = epic_section_m.group(1) if epic_section_m else ""

    # Epic Registry table: | EP-XXX | Title | Status | Target | Features | Evidence |
    for m in re.finditer(
        r'\|\s*(EP-\d+)\s*\|\s*([^|]+?)\s*\|\s*(\w+)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|',
        epic_section
    ):
        eid, title, status, target, features_str = m.group(1), m.group(2).strip(), m.group(3).strip(), m.group(4).strip(), m.group(5).strip()
        add_node(eid, "epic", title=title, status=status, target=target)
        # Link features mentioned in the epic row
        for fid in re.findall(r'F-\d+', features_str):
            add_edge(eid, fid, "contains")

    # Feature Registry: ### F-XXX · Title
    for m in re.finditer(
        r'###\s*(F-\d+)\s*·\s*(.+?)$.*?'
        r'\*\*Epic:\*\*\s*(EP-\d+).*?'
        r'\*\*Status:\*\*\s*(\w[\w\s]*?)$',
        sol, re.MULTILINE | re.DOTALL
    ):
        fid = m.group(1)
        title = m.group(2).strip()
        epic = m.group(3).strip()
        status = m.group(4).strip()
        started = ""
        shipped = ""
        # Try to find Started/Shipped nearby
        block = sol[m.start():m.start()+500]
        sm = re.search(r'\*\*Started:\*\*\s*([\d-]+)', block)
        if sm:
            started = sm.group(1)
        shm = re.search(r'\*\*Shipped:\*\*\s*([\d-]+)', block)
        if shm:
            shipped = shm.group(1)
        prd = ""
        pm = re.search(r'\*\*PRD:\*\*\s*(\S+)', block)
        if pm:
            prd = pm.group(1)
        add_node(fid, "feature", title=title, status=status, started=started, shipped=shipped, prd=prd)
        add_edge(epic, fid, "contains")

# --- Parse progress.md for stories (scoped by feature context) ---
if os.path.exists(progress_path):
    prog = open(progress_path).read()

    # Single-pass: scan line-by-line tracking feature context.
    # Story IDs (US-001) are reused across features, so scope them as {feature}/{story}.
    # Parse story metadata from the block following each heading.

    current_feature = None
    lines = prog.split('\n')
    i = 0
    while i < len(lines):
        line = lines[i]

        # Detect feature context
        fm = re.search(r'\*\*Feature:\*\*\s*(F-\d+)', line)
        if fm:
            current_feature = fm.group(1)
        fm2 = re.match(r'##\s+(?:.*?)(F-\d+)', line)
        if fm2:
            current_feature = fm2.group(1)
        # Reset on sections without feature context
        fm3 = re.match(r'##\s+(Current Task|Linear Subagent|Decisions Log)', line)
        if fm3 and 'F-' not in line:
            current_feature = None

        # Detect story heading
        sm = re.match(r'###\s+((?:US|STORY|ADV|SEP|AUDIT)-\d+)[:\s]+(.+?)$', line)
        if sm:
            raw_id = sm.group(1)
            title = sm.group(2).strip()
            scoped_id = f"{current_feature}/{raw_id}" if current_feature else raw_id

            # Collect the block until next heading
            block_lines = []
            j = i + 1
            while j < len(lines) and not re.match(r'###?\s', lines[j]):
                block_lines.append(lines[j])
                j += 1
            block = '\n'.join(block_lines)

            status = "TODO"
            status_m = re.search(r'\*\*Status:\*\*\s*(\w[\w\s]*?)(?:\s*[✅❌])?$', block, re.MULTILINE)
            if status_m:
                status = status_m.group(1).strip()

            linear_id = ""
            lin_m = re.search(r'\*\*Linear:\*\*\s*(NOM-\d+)', block)
            if lin_m:
                linear_id = lin_m.group(1)

            add_node(scoped_id, "story", title=title, status=status, linear_id=linear_id, raw_id=raw_id)

            if linear_id:
                add_edge(scoped_id, linear_id, "tracked_in")
            if current_feature:
                add_edge(current_feature, scoped_id, "contains")

        i += 1

# --- Parse memory files for session + decision nodes ---
session_counter = {}
if os.path.isdir(memory_dir):
    for fname in sorted(os.listdir(memory_dir)):
        if not fname.endswith(".md"):
            continue
        fpath = os.path.join(memory_dir, fname)
        content = open(fpath).read()

        # Handle multiple sessions per file (separated by ---)
        sections = re.split(r'\n---\n', content)
        for i, section in enumerate(sections):
            meta, body = parse_frontmatter(section.strip() if i == 0 else "---\n" + section.strip() + "\n---\n")
            if meta is None:
                meta, body = parse_frontmatter(section.strip())
            if meta is None:
                continue

            date = meta.get("date", fname.replace(".md", ""))
            session_counter.setdefault(date, 0)
            session_counter[date] += 1
            session_id = f"session:{date}:{session_counter[date]}"

            summary = ""
            sum_m = re.search(r'##\s*Session Summary\s*\n+(.*?)(?:\n##|\Z)', body, re.DOTALL)
            if sum_m:
                summary = sum_m.group(1).strip()[:200]

            add_node(session_id, "session", date=date, summary=summary, memory_file=fname)

            # Link session to stories
            story_list = meta.get("stories", [])
            if isinstance(story_list, list):
                for s in story_list:
                    s = s.strip()
                    if s:
                        add_edge(session_id, s, "worked_in")

            # Link session to feature
            feature = meta.get("feature", "")
            if isinstance(feature, str) and feature.startswith("F-"):
                add_edge(session_id, feature, "worked_in")

            # Decision nodes
            dec_list = meta.get("decisions", [])
            if isinstance(dec_list, list):
                for j, d in enumerate(dec_list):
                    if isinstance(d, str):
                        dec_id = f"decision:{date}:{j+1}"
                        add_node(dec_id, "decision", topic=d)
                        add_edge(session_id, dec_id, "decided")

# ============================================================
# PHASE 3: Backfill commit nodes from git log
# Captures any commits not already linked by graph-commit-linker hook
# ============================================================
import subprocess

# Determine how far back to scan — use graph's last_rebuilt if available
last_rebuilt_dt = None
if os.path.exists(graph_path):
    try:
        existing_graph = json.load(open(graph_path))
        lr = existing_graph.get("last_rebuilt", "")
        if lr:
            last_rebuilt_dt = lr
        # Preserve existing commit nodes and edges from graph-commit-linker
        for nid, ndata in existing_graph.get("nodes", {}).items():
            if nid.startswith("commit:") and nid not in nodes:
                nodes[nid] = ndata
        for e in existing_graph.get("edges", []):
            key = (e["from"], e["to"], e["rel"])
            if key not in edge_set:
                edge_set.add(key)
                edges.append(e)
    except (json.JSONDecodeError, KeyError):
        pass

# Get commits since last rebuild (or last 7 days as fallback)
git_log_cmd = ["git", "log", "--format=%H|%h|%s|%aI", "--no-merges"]
if last_rebuilt_dt:
    git_log_cmd.extend(["--since", last_rebuilt_dt])
else:
    git_log_cmd.extend(["--since", "7 days ago"])

try:
    result = subprocess.run(git_log_cmd, capture_output=True, text=True, timeout=10)
    if result.returncode == 0:
        for line in result.stdout.strip().split("\n"):
            if not line or "|" not in line:
                continue
            parts = line.split("|", 3)
            if len(parts) < 4:
                continue
            full_hash, short_hash, message, date = parts

            commit_id = f"commit:{short_hash}"
            if commit_id in nodes:
                continue  # Already linked by graph-commit-linker

            nodes[commit_id] = {
                "type": "commit",
                "hash": short_hash,
                "message": message,
                "date": date,
            }

            # Parse references from commit message
            story_refs = re.findall(r'(?:US|STORY|ADV|SEP|AUDIT)-\d+', message)
            feature_refs = re.findall(r'F-\d+', message)
            linear_refs = re.findall(r'NOM-\d+', message)

            for ref in story_refs:
                # Find scoped story
                scoped = [k for k in nodes if nodes[k].get("type") == "story" and (k == ref or k.endswith(f"/{ref}") or nodes[k].get("raw_id") == ref)]
                for sid in (scoped or [ref]):
                    add_edge(sid, commit_id, "shipped_by")

            for ref in feature_refs:
                add_edge(commit_id, ref, "contributes_to")

            for ref in linear_refs:
                add_edge(commit_id, ref, "resolves")
except (subprocess.TimeoutExpired, FileNotFoundError):
    pass

# --- Write graph.json ---
# Read existing to preserve _node_types and _edge_types
graph_meta = {}
if os.path.exists(graph_path):
    try:
        existing = json.load(open(graph_path))
        graph_meta = {k: v for k, v in existing.items() if k.startswith("_")}
    except (json.JSONDecodeError, KeyError):
        pass

# Add commit to _node_types and contributes_to/resolves to _edge_types
if "_node_types" in graph_meta:
    if "commit" not in graph_meta["_node_types"]:
        graph_meta["_node_types"]["commit"] = ["id", "hash", "message", "date", "files_changed"]
if "_edge_types" in graph_meta:
    if "contributes_to" not in graph_meta["_edge_types"]:
        graph_meta["_edge_types"]["contributes_to"] = "commit → feature"
    if "resolves" not in graph_meta["_edge_types"]:
        graph_meta["_edge_types"]["resolves"] = "commit → linear issue"

graph = {
    "version": 1,
    "$schema": "nomark-graph-v1",
    "description": "Traceability graph: Epic → Feature → Story → Session → Decision → Commit. Auto-maintained by session-end hook and /memory save.",
    "last_rebuilt": datetime.now().isoformat(),
    "nodes": nodes,
    "edges": edges,
    **graph_meta
}

with open(graph_path, "w") as f:
    json.dump(graph, f, indent=2)

PYEOF

# Commit only durable decision history — never telemetry.
# Telemetry paths (.nomark/metrics/, .nomark/observations/, tasks/instincts/pending/,
# tasks/instincts/index.json) are gitignored and flow to the portfolio via
# graph-portfolio-sync. Main stays clean of session-churn.
MEMORY_PATHS="$NOMARK_DIR/memory $NOMARK_DIR/graph.json $NOMARK_DIR/peers/graph.json $NOMARK_DIR/index.json"
STAGED=""
MODIFIED=""
for p in $MEMORY_PATHS; do
  [ -e "$p" ] || continue
  STAGED="$STAGED $(git ls-files --others --exclude-standard "$p" 2>/dev/null)"
  MODIFIED="$MODIFIED $(git diff --name-only "$p" 2>/dev/null)"
done

if [ -n "$(echo "$STAGED$MODIFIED" | tr -d '[:space:]')" ]; then
  # Skip the auto-commit on the default branch (main/master) so local main
  # never drifts from origin — fulfilling the "Main stays clean of
  # session-churn" intent above. On a feature branch the memory commit rides
  # with the branch and gets pushed via its PR. The memory files written above
  # remain on disk either way (durable copy). Shared policy: scripts/hook-git.cjs.
  # Only an explicit "commit" token proceeds; any other result (default branch,
  # detached HEAD, missing/broken helper) skips — the safe, never-drift direction.
  HOOK_GIT="${CLAUDE_PROJECT_DIR:-$(pwd)}/scripts/hook-git.cjs"
  DECISION="$(node "$HOOK_GIT" should-skip 2>/dev/null)" || DECISION="skip"
  if [ "$DECISION" != "commit" ]; then
    printf '{"continue": true}\n'
    exit 0
  fi

  PROJECT=$(basename "$(pwd)")
  TIMESTAMP=$(date '+%Y-%m-%d %H:%M')

  for p in $MEMORY_PATHS; do
    [ -e "$p" ] && git add "$p" 2>/dev/null
  done

  git commit --no-verify -m "memory: $TIMESTAMP — $PROJECT" --quiet 2>/dev/null || true
fi

printf '{"continue": true}\n'
