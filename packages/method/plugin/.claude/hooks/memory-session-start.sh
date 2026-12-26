#!/usr/bin/env bash
# NOMARK Memory — Session Start Hook
# 1. Reads recent memory files and injects context
# 2. Includes index summary for structured queries
# Fires on: SessionStart

set -euo pipefail

MEMORY_DIR="$(pwd)/.nomark/memory"
NOMARK_DIR="$(pwd)/.nomark"
mkdir -p "$MEMORY_DIR"

python3 - "$MEMORY_DIR" "$NOMARK_DIR" <<'PYEOF'
import json, os, sys
from datetime import datetime, timedelta

memory_dir = sys.argv[1]
nomark_dir = sys.argv[2]
index_path = os.path.join(nomark_dir, "index.json")
sections = []

# Look back 3 days for session memory
for i in range(4):
    date = (datetime.now() - timedelta(days=i)).strftime("%Y-%m-%d")
    path = os.path.join(memory_dir, f"{date}.md")
    if os.path.exists(path):
        content = open(path).read().strip()
        if content:
            if len(content) > 2000:
                content = content[:2000] + "\n...[truncated — run /memory <query> for full search]"
            sections.append(f"### {date}\n{content}")

# Read index summary if available
index_summary = ""
if os.path.exists(index_path):
    try:
        index = json.load(open(index_path))
        total = index.get("session_count", 0)
        structured = index.get("structured_count", 0)
        tags = index.get("tags", {})
        top_tags = sorted(tags.keys(), key=lambda t: len(tags[t]), reverse=True)[:10]
        if total > 0:
            index_summary = (
                f"\n### Memory Index\n"
                f"- {total} sessions indexed ({structured} structured)\n"
                f"- Top tags: {', '.join(top_tags)}\n" if top_tags else ""
                f"- Query: `/memory <topic>` for structured search\n"
            )
    except (json.JSONDecodeError, KeyError):
        pass

if not sections and not index_summary:
    print(json.dumps({"continue": True}))
    sys.exit(0)

context = "\n\n".join(sections)
message = (
    "## NOMARK Memory — Recent Sessions\n\n"
    "Context from previous work. Use this before asking the user to re-explain anything.\n\n"
    + context
    + index_summary
    + "\n\n---\n*Full search: /memory <query> · Graph: .nomark/graph.json · Index: .nomark/index.json*"
)

print(json.dumps({"continue": True, "systemMessage": message}))
PYEOF
