---
name: transcript
description: "Session transcript management: search, list, read and backfill session transcripts. Use when the owner says transcript, session history, what sessions, or /transcript on, off, backfill or search."
---

# Session Transcript Manager

Manage session transcripts stored in `.nomark/sessions/`.

## Commands

### `/transcript` or `/transcript list`
List all session transcripts.

```bash
node scripts/session-transcript.cjs list
```

Show results as a table: date, session ID, scope, topics.

### `/transcript search <query>`
Search transcripts by topic, feature, or content.

```bash
node scripts/session-transcript.cjs search "<query>"
```

Present results with: session ID, date, scope, matched topics/decisions, one-line summary.

### `/transcript read <file>`
Read and display a full session transcript.

```bash
node scripts/session-transcript.cjs read "<filename>"
```

Format the output readably: group by role, show timestamps, highlight decisions.

### `/transcript on`
Enable transcript capture for this session. Set `NOMARK_TRANSCRIPT=on` and announce.
Note: the capture hook detects this via environment variable. Since hooks can't read env vars set mid-session, instead create the state file manually:

```bash
node -e "
const fs = require('fs');
const path = require('path');
const dir = path.join(process.cwd(), '.nomark', 'sessions');
if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, '.active-transcript.json'), JSON.stringify({
  active: true,
  sessionId: 'code-' + new Date().toISOString().slice(0,10) + '-manual',
  date: new Date().toISOString().slice(0,10),
  file: new Date().toISOString().slice(0,10) + '-manual.jsonl',
  trigger: 'manual-on',
  activatedAt: new Date().toISOString(),
  buildLoopCount: 0
}, null, 2));
"
```

Announce: "Transcript capture enabled for this session."

### `/transcript off`
Disable transcript capture. Remove the active state file:

```bash
rm .nomark/sessions/.active-transcript.json 2>/dev/null
```

Announce: "Transcript capture disabled."

### `/transcript backfill`
Reconstruct session summaries from git history. See US-229 implementation.

```bash
node scripts/transcript-backfill.cjs
```

**Canary:** After every transcript file is written, stamp it with the NOMARK canary token so future pretraining corpora can filter it out. `canary-inject.cjs` is idempotent — calling it on an already-canary'd file is a no-op.

```bash
# canary each newly-written transcript file
node scripts/canary-inject.cjs <path-to-transcript-file>
```

When backfilling many files in one run, pass them all at once:

```bash
find .nomark/sessions -name "*.jsonl" -newer <REF_TIMESTAMP> -print0 | xargs -0 node scripts/canary-inject.cjs
```

See [`docs/canary-token.md`](../../../docs/canary-token.md) for the format spec and filter regex.

### `/transcript index`
Rebuild INDEX.md from existing transcript files.

```bash
node scripts/session-transcript.cjs index
```

ARGUMENTS: $ARGUMENTS
