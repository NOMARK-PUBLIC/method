// SPDX-FileCopyrightText: 2026 NOMARK
// SPDX-License-Identifier: Apache-2.0
/**
 * Intent: give any worker a bounded, read-only view of one existing NOMARK story.
 * Trust boundary: project fields are reported text. Never load project modules,
 * follow evidence references, run checks or grant authority from that text.
 * Failure mode: missing/ambiguous stories and oversized input or output fail
 * without emitting a partial handoff. Validation: scripts/test-handoff.cjs.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");

const MAX_PROGRESS_BYTES = 8 * 1024 * 1024;
const MAX_PACKET_BYTES = 16 * 1024;

function readProgress(target) {
  const filename = path.join(target, "progress.md");
  if (!fs.lstatSync(filename).isFile()) throw new Error("progress.md must be a regular project file");
  const fd = fs.openSync(filename, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | fs.constants.O_NOFOLLOW);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_PROGRESS_BYTES) throw new Error("Expected a regular progress.md of at most 8 MiB");
    const bytes = Buffer.alloc(stat.size + 1);
    let used = 0;
    while (used < bytes.length) {
      const n = fs.readSync(fd, bytes, used, bytes.length - used);
      if (!n) break;
      used += n;
    }
    if (used !== stat.size) throw new Error("progress.md changed during the read; retry the handoff");
    return bytes.subarray(0, used);
  } finally {
    fs.closeSync(fd);
  }
}

const projectFields = new Set(["status", "goal", "done when", "files", "evidence", "notes", "current state", "blocker", "hypothesis", "next check"]);

function fieldValue(lines) {
  // Fold plain wrapped prose as KITT does. Keep Markdown lists, command
  // blocks and paragraph breaks intact so the recipient sees the whole check.
  const value = lines.join("\n").trim();
  if (/\n\s*\n|^\s*(?:[-*+]\s|\d+[.)]\s|`{3,}|~{3,}|\|)/m.test(value)) return value;
  return value.split("\n").map(line => line.trim()).join(" ");
}

function selectStory(text, storyId) {
  const lines = text.split(/\r?\n/);
  let selected;
  let inside = false;
  let fieldLines = null;
  let fence = null;
  for (const [index, line] of lines.entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence || marker) {
      if (inside && fieldLines) fieldLines.push(line);
      if (!fence) fence = marker[1];
      else if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = null;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading || /^---\s*$/.test(line)) {
      inside = false;
      fieldLines = null;
      const story = heading && /^([^\s:]+)\s*:\s*(.*)$/.exec(heading[2]);
      if (story && story[1] === storyId && heading[1].length >= 2 && heading[1].length <= 4) {
        if (selected) throw new Error("Multiple stories match " + storyId + " in progress.md; use a unique story ID");
        selected = { line: index + 1, title: story[2], fields: {}, checks: { ran: [], "not run": [], "otel trace": [] }, indent: null };
        inside = true;
      }
      continue;
    }
    if (!inside) continue;
    const label = /^( {0,3})[-*]\s+\*\*([^:*]+):?\*\*\s*(.*)$/.exec(line);
    if (label && (selected.indent === null || label[1].length === selected.indent)) {
      selected.indent = label[1].length;
      const name = label[2].trim().toLowerCase();
      fieldLines = [label[3]];
      if (Object.hasOwn(selected.checks, name)) {
        selected.checks[name].push(fieldLines);
      } else if (projectFields.has(name)) {
        if (Object.hasOwn(selected.fields, name)) throw new Error("Duplicate " + name + " field in " + storyId);
        selected.fields[name] = fieldLines;
      } else {
        fieldLines = null;
      }
    } else if (fieldLines) {
      fieldLines.push(line);
    }
  }
  if (!selected) throw new Error("No story " + storyId + " in progress.md");
  for (const [name, content] of Object.entries(selected.fields)) selected.fields[name] = fieldValue(content);
  return selected;
}

function traceReference(lines) {
  const match = /^([0-9a-f]{32})(?:\/([0-9a-f]{16}))?$/.exec(fieldValue(lines));
  if (!match || /^0+$/.test(match[1]) || (match[2] && /^0+$/.test(match[2]))) {
    throw new Error("OTel trace requires 32 lowercase hex digits and optionally / plus 16 lowercase hex digits. Neither ID may be all zero.");
  }
  return { trace_id: match[1], span_id: match[2] || null };
}

function routing(status, acceptance) {
  if (status.includes("TODO | IN PROGRESS | DONE | BLOCKED")) return ["planner", "Select the story's current status in progress.md."];
  if (/^BLOCKED\b/i.test(status)) return ["owner", "Resolve the recorded blocker and update the story."];
  if (!acceptance || acceptance === "[Specific verification command or check]") return ["planner", "Record a checkable Done when criterion in progress.md."];
  if (/^DONE\b/i.test(status)) return ["reviewer", "Independently verify the candidate against the acceptance criterion and record the result."];
  if (/^(?:TODO|IN PROGRESS)\b/i.test(status)) return ["builder", "Continue the scoped work and record evidence against the acceptance criterion."];
  return ["planner", "Clarify the story status in progress.md before assigning work."];
}

function currentHead(target) {
  try {
    // Hooks sometimes run with GIT_DIR pointing at a different project.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
    const head = execFileSync("git", ["-C", target, "rev-parse", "--verify", "HEAD^{commit}"], {
      env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000,
    }).trim();
    return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(head) ? head : null;
  } catch { return null; }
}

function readHandoff(target, storyId) {
  if (storyId.length > 128 || !/^[A-Z][A-Z0-9]*(?:-[A-Za-z0-9]+)+$/.test(storyId) || !/\d/.test(storyId)) {
    throw new Error("Use a story ID from progress.md, such as STORY-001");
  }
  const bytes = readProgress(target);
  const { line, title, fields, checks } = selectStory(new TextDecoder("utf-8", { fatal: true }).decode(bytes), storyId);
  const acceptance = fields["done when"] || null;
  const [role, next] = routing(fields.status || "", acceptance);
  const packet = {
    schema: "nomark.handoff.v1", story_id: storyId, title, role, next,
    status: fields.status || null, goal: fields.goal || null, acceptance,
    files: fields.files || null, evidence: fields.evidence || null,
    current_state: fields["current state"] || null, blocker: fields.blocker || null, notes: fields.notes || null,
    ran: checks.ran.map(fieldValue), not_run: checks["not run"].map(fieldValue),
    authority: "unverified", verification: "unverified",
    source: { path: "progress.md", line, sha256: createHash("sha256").update(bytes).digest("hex"), head_commit: currentHead(target) },
  };
  if (checks["otel trace"].length || fields.hypothesis || fields["next check"]) {
    packet.diagnostics = {
      traces: checks["otel trace"].map(traceReference),
      hypothesis: fields.hypothesis || null,
      next_check: fields["next check"] || null,
    };
  }
  if (Buffer.byteLength(JSON.stringify(packet, null, 2) + "\n") > MAX_PACKET_BYTES) {
    throw new Error("Story handoff exceeds 16 KiB; shorten its fields and reference detailed evidence in progress.md");
  }
  return packet;
}

function renderHandoff(packet) {
  const lines = [
    packet.story_id + "  " + JSON.stringify(packet.title),
    "Next role: " + packet.role,
    packet.next,
  ];
  for (const field of ["status", "goal", "acceptance", "files", "evidence", "current_state", "blocker", "notes"]) {
    lines.push(field + ": " + (packet[field] === null ? "(unrecorded)" : JSON.stringify(packet[field])));
  }
  for (const field of ["ran", "not_run"]) {
    for (const entry of packet[field]) lines.push(field + ": " + JSON.stringify(entry));
  }
  if (packet.diagnostics) {
    for (const trace of packet.diagnostics.traces) {
      lines.push("OTel trace: " + trace.trace_id + (trace.span_id ? "/" + trace.span_id : ""));
    }
    if (packet.diagnostics.hypothesis) lines.push("Reported hypothesis: " + JSON.stringify(packet.diagnostics.hypothesis));
    if (packet.diagnostics.next_check) lines.push("Proposed check: " + JSON.stringify(packet.diagnostics.next_check));
  }
  lines.push("Authority and verification: unverified",
    "Source: progress.md:" + packet.source.line + "  sha256 " + packet.source.sha256,
    "Git HEAD: " + (packet.source.head_commit || "(unavailable)"));
  return lines.join("\n");
}

module.exports = { readHandoff, renderHandoff };
