#!/usr/bin/env node
"use strict";

/**
 * typed-link-extractor.cjs — F-057. Deterministic typed-edge extraction from
 * .nomark/memory/*.md into the `typed_links` array of .nomark/graph.json.
 *
 * Intent: make the typed relationships implicit in memory entries visible to the
 *   traceability graph. No LLM, no embeddings, no vector DB (CHARTER II.3).
 * Failure Mode: unknown edge types, unknown identifiers and malformed frontmatter
 *   are dropped and logged to .nomark/metrics/typed-link-conflicts.jsonl; the run
 *   still exits 0. Only a filesystem error (missing/unwritable graph) exits 1.
 * Validation: scripts/__tests__/typed-link-extractor.test.cjs.
 * Invariants: edge taxonomy is closed (CHARTER Article X); output is sorted by
 *   (subject, predicate, object) and written only when content differs;
 *   frontmatter `relations:` is canonical, body patterns never override it.
 * Extension Point: none for the taxonomy. Adding an edge type needs an Article X
 *   amendment, not a code change here alone.
 *
 * `typed_links` is a derived projection of the memory files. The memory files are
 * the append-only timeline (CHARTER IV.1); `reverted_by` and `supersedes` express
 * change without deleting prior entries. A separate key keeps solution-graph.cjs
 * reconciliation (which owns `edges`) from touching these.
 *
 * Usage: node scripts/typed-link-extractor.cjs [--root <dir>]
 */

const fs = require("fs");
const path = require("path");

const EDGE_TYPES = Object.freeze([
  "decided_to_use",
  "depends_on",
  "reverted_by",
  "supersedes",
  "blocks",
  "follows",
  "refines",
]);

const BODY_PATTERNS = Object.freeze([
  { re: /^> reverted: (\S+)\s*$/, predicate: "reverted_by" },
  { re: /^> supersedes: (\S+)\s*$/, predicate: "supersedes" },
  { re: /^> blocks: (\S+)\s*$/, predicate: "blocks" },
]);

const ID_RES = [
  /^F-\d{1,4}$/,
  /^US-\d{1,4}$/,
  /^EP-\d{1,4}$/,
  /^INS-\d{1,4}(-v\d+)?$/,
  /^inst-\d{8}-\d{1,4}$/,
  /^NOM-\d{1,5}$/,
  /^(\/|\.\/)\S+$/,
  /^[\w./-]+\.(md|cjs|mjs|js|ts|tsx|json|yaml|yml|py|sh)$/,
];

function isValidId(id) {
  return typeof id === "string" && ID_RES.some((re) => re.test(id));
}

function splitFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  return m ? { front: m[1], body: m[2] } : null;
}

function unquote(v) {
  const t = v.trim();
  return /^(".*"|'.*')$/.test(t) ? t.slice(1, -1) : t;
}

// Parses only what F-057 needs: a top-level `id:` and the `relations:` list of
// single-key maps. Returns { id, relations } or { error }.
function parseFrontmatter(front) {
  const lines = front.split(/\r?\n/);
  let id = null;
  const relations = [];
  let inRel = false;
  for (const raw of lines) {
    if (/^relations:\s*$/.test(raw)) {
      inRel = true;
      continue;
    }
    if (inRel) {
      if (/^\s*$/.test(raw) || /^\s*#/.test(raw)) continue;
      const item = /^\s+-\s+([A-Za-z_][\w-]*)\s*:\s*(.*?)\s*(?:#.*)?$/.exec(raw);
      if (item) {
        const v = unquote(item[2]);
        relations.push({ key: item[1], value: v === "" || v === "null" || v === "~" ? null : v });
        continue;
      }
      if (/^\S/.test(raw)) {
        inRel = false;
      } else {
        return { error: `unparseable relations line: ${raw.trim()}` };
      }
    }
    const idm = /^id:\s*(.+?)\s*$/.exec(raw);
    if (idm) id = unquote(idm[1]);
  }
  return { id, relations };
}

function compareEdges(a, b) {
  return (
    a.subject.localeCompare(b.subject, "en") ||
    a.predicate.localeCompare(b.predicate, "en") ||
    a.object.localeCompare(b.object, "en")
  );
}

function extractFile(file, text, relFile, conflicts) {
  const stem = path.basename(file, ".md");
  const parts = splitFrontmatter(text);
  const edges = [];
  if (!parts) return { edges };
  const fm = parseFrontmatter(parts.front);
  if (fm.error) {
    conflicts.push({ memory_file: relFile, conflict: "malformed_frontmatter", raw: fm.error, resolution: "dropped" });
    return { edges };
  }
  const subject = fm.id || stem;
  const fmByPredicate = new Map();
  for (const { key, value } of fm.relations) {
    if (!EDGE_TYPES.includes(key)) {
      conflicts.push({ memory_file: relFile, conflict: "unknown_edge_type", raw: key, resolution: "dropped" });
      continue;
    }
    if (!fmByPredicate.has(key)) fmByPredicate.set(key, new Set());
    if (value === null) continue;
    if (!isValidId(value)) {
      conflicts.push({ memory_file: relFile, conflict: "unknown_identifier", raw: value, resolution: "dropped" });
      continue;
    }
    fmByPredicate.get(key).add(value);
    edges.push({ subject, predicate: key, object: value });
  }
  for (const line of parts.body.split(/\r?\n/)) {
    for (const { re, predicate } of BODY_PATTERNS) {
      const m = re.exec(line);
      if (!m) continue;
      const value = m[1];
      if (!isValidId(value)) {
        conflicts.push({ memory_file: relFile, conflict: "unknown_identifier", raw: value, resolution: "dropped" });
        break;
      }
      const fmSet = fmByPredicate.get(predicate);
      if (fmSet && fmSet.has(value)) break;
      if (fmSet) {
        const fmValue = fmSet.size ? [...fmSet].sort()[0] : null;
        conflicts.push({
          memory_file: relFile,
          conflict: "body",
          subject,
          predicate,
          object: value,
          frontmatter_value: fmValue,
          body_value: value,
          resolution: "frontmatter-wins",
        });
        break;
      }
      edges.push({ subject, predicate, object: value });
      break;
    }
  }
  return { edges };
}

function dedupeSorted(edges) {
  const seen = new Set();
  const out = [];
  for (const e of [...edges].sort(compareEdges)) {
    const k = `${e.subject}\u0000${e.predicate}\u0000${e.object}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ subject: e.subject, predicate: e.predicate, object: e.object });
  }
  return out;
}

function appendConflicts(logPath, conflicts, ts) {
  if (!conflicts.length) return 0;
  const strip = (o) => {
    const { ts: _ts, ...rest } = o;
    return JSON.stringify(rest);
  };
  const existing = fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "";
  const known = new Set(
    existing
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        try {
          return strip(JSON.parse(l));
        } catch {
          return l;
        }
      }),
  );
  const fresh = [];
  for (const c of conflicts) {
    const k = strip(c);
    if (known.has(k)) continue;
    known.add(k);
    fresh.push(JSON.stringify({ ts, ...c }));
  }
  if (!fresh.length) return 0;
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.appendFileSync(logPath, fresh.join("\n") + "\n");
  return fresh.length;
}

function extract(root, opts = {}) {
  const memDir = path.join(root, ".nomark", "memory");
  const graphPath = path.join(root, ".nomark", "graph.json");
  const logPath = path.join(root, ".nomark", "metrics", "typed-link-conflicts.jsonl");
  const ts = opts.ts || new Date().toISOString();

  const graph = JSON.parse(fs.readFileSync(graphPath, "utf8"));
  const files = fs.existsSync(memDir)
    ? fs.readdirSync(memDir).filter((f) => f.endsWith(".md")).sort()
    : [];
  const conflicts = [];
  const all = [];
  for (const f of files) {
    const rel = path.posix.join(".nomark", "memory", f);
    all.push(...extractFile(f, fs.readFileSync(path.join(memDir, f), "utf8"), rel, conflicts).edges);
  }
  const edges = dedupeSorted(all);
  const logged = appendConflicts(logPath, conflicts, ts);

  const before = JSON.stringify(graph.typed_links || []);
  let wrote = false;
  if (before !== JSON.stringify(edges) && !(edges.length === 0 && graph.typed_links === undefined)) {
    graph.typed_links = edges;
    fs.writeFileSync(graphPath, JSON.stringify(graph, null, 2) + "\n");
    wrote = true;
  }
  return { edges: edges.length, conflictsLogged: logged, wrote };
}

function main(argv) {
  const i = argv.indexOf("--root");
  const root = i >= 0 ? path.resolve(argv[i + 1]) : process.env.CLAUDE_PROJECT_DIR || process.cwd();
  try {
    const r = extract(root);
    process.stdout.write(
      `typed-link-extractor: ${r.edges} edges, ${r.conflictsLogged} conflicts logged, graph ${r.wrote ? "updated" : "unchanged"}\n`,
    );
    return 0;
  } catch (err) {
    process.stderr.write(`typed-link-extractor: ${err.message}\n`);
    return 1;
  }
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { EDGE_TYPES, isValidId, extract, extractFile, parseFrontmatter, dedupeSorted };
