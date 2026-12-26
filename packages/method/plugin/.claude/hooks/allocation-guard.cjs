#!/usr/bin/env node
/**
 * PreToolUse: Allocation Guard (Hook ID: allocation-guard)
 *
 * Intent: an Agent or Workflow spawn runs on a model somebody chose, and that model is the
 *   one the routing Decision for the work expects. Three checks:
 *   1. Model pin (F-065). An Agent call with no `model`, or a Workflow `agent(` call whose
 *      second argument is absent or an object literal without a `model` key, inherits the
 *      session model at flagship rates. `model: "inherit"` (Agent) and the
 *      `// allocation: inherit` marker anywhere in a Workflow script are the deliberate
 *      escape, for this check and for check 2.
 *   2. Decision model (STORY-R10, router design §7). The open Decision is the one named by
 *      NOMARK_ROUTE_DECISION_ID, resolved in <root>/.nomark/metrics/routing/decisions.jsonl,
 *      where root is NOMARK_ROOT, else CLAUDE_PROJECT_DIR, else cwd (route.cjs writes under
 *      --root, else NOMARK_ROOT, else cwd). The id must be in the environment the session
 *      starts with: a Bash-tool export mid-session does not reach hooks. There is no
 *      fallback: the hook never guesses a Decision from the latest ledger line, because a
 *      spawn carries no task id the ledger could be joined on. The expected model is the
 *      route of the current attempt: attempt 1 is the Decision's `model`; attempt k is
 *      escalation step k-1's route_id, read as that catalog row's `alias` in
 *      .nomark/config/provider-catalog.json. Every outcomes.jsonl line for the decision is
 *      validated before any is used: schema nomark.route.outcome/v1, integer attempt_n >= 1,
 *      boolean verified, string producer_route_id and verified_by, verified_by not equal to
 *      producer_route_id. Only then does a verified line close the decision; otherwise the
 *      current attempt is one past the highest attempt_n. The spawn's model matches when it
 *      equals the expected alias, or names exactly one catalog alias (by alias, model_id or
 *      canonical_model_id) and that alias is the expected one; a name shared by two aliases
 *      matches neither. The Decision's checker route is not accepted: checking work gets its
 *      own Decision (R20). Only an explicit, non-inherit model is checked.
 *      Workflow `agent(` calls: the second argument must be an object literal whose model is
 *      exactly one top-level `model: "<alias>"` (or 'alias') entry with no escapes. When a
 *      Decision is named (NOMARK_ROUTE_DECISION_ID non-empty), a call whose model cannot be
 *      read that way is undeterminable and is warned, never blocked: options that are not an
 *      object literal or have anything after its closing brace; the word `model` more than
 *      once anywhere in the object (duplicate key, nested key, text inside another string); a
 *      comment, regex or other `/`, or a backtick anywhere in the object outside quotes; an
 *      entry that is not `key: value` or a non-model shorthand (spread, computed key,
 *      getter, method, escaped identifier key, `model` shorthand); a model value that is not
 *      one plain quoted string (variable, template, concatenation, escape sequence); a call
 *      whose closing paren cannot be found. No `model` word at all is left to check 1. With
 *      no Decision named, undeterminable calls are skipped (no false positives).
 *      Owner decision 2026-12-13, option (b): this is a text scan, not a JS parser, so it
 *      cannot be exact. The call-level scan knows quotes but not comments, regexes or nested
 *      templates, so a quote inside one of those in the FIRST argument can shift it onto a
 *      decoy object; a callee that is not the literal token `agent(` (an alias, `agent?.(`,
 *      `agent.call(`) is not scanned at all. So under an open Decision every Workflow spawn
 *      (unless it carries the inherit marker) gets an advisory "cannot be fully verified"
 *      warning naming the expected alias, undeterminable calls are advisory, and only a
 *      literal model that names a different alias blocks. The Agent tool check (an explicit
 *      `model` field) is exact and keeps blocking on any mismatch.
 *   3. Brief assertions (LES-002) via ./brief-assertions.cjs on the Agent `prompt` /
 *      Workflow `script`: unresolved [NEEDS CLARIFICATION] markers, false absence claims,
 *      worktree branch names outside verify-worktree-isolation's allowlist. File-borne
 *      briefs (/intake, relay, work-queue) are gated by scripts/verify-brief.cjs instead.
 *
 * Failure Mode: inert (exit 0, silent) for every tool but Agent/Workflow and for input that
 *   is not JSON. All checks are skipped only when NOMARK_DISABLED_HOOKS contains
 *   "allocation-guard", the single deliberate override.
 *   - Brief assertions fail closed in every profile: exit 2 (a warning let LES-002 recur
 *     for 19 days); any model finding is reported in the same verdict.
 *   - Pin violation, Decision mismatch, and a Decision that cannot be used are the blocking
 *     class: warn (stderr, exit 0) by default and under standard, block (exit 2) under
 *     NOMARK_HOOK_PROFILE=strict, skipped under minimal. "Cannot be used" fails closed per
 *     fail-closed-evaluation.md and covers: a ledger that exists but cannot be read, is not a regular file (opened non-blocking), is over
 *     64 MiB or has a line over 1 Mi characters; a line
 *     naming the decision that is not JSON or lacks the record shape (a decision line whose
 *     schema is not nomark.route.decision/v1; any outcome line that fails the validation
 *     above, even one after a verified line); the decision recorded twice; an escalation
 *     step whose route is not in a readable catalog (read only as a regular file of at most
 *     MAX_CATALOG_BYTES, opened non-blocking, so a FIFO, device, directory or larger file is
 *     unreadable and never hangs the hook); an attempt past the last ladder step;
 *     a parked decision (route_id null), which no model may run. An undeterminable Workflow
 *     model and the Workflow "cannot be fully verified" notice are advisory (option (b)).
 *   - No Decision is the advisory class: warn under standard and strict, never block (most
 *     spawns today run under none), skipped under minimal. It covers the env var unset, an
 *     id that is not 64 hex (not echoed), a 64-hex id with no decision line (including no
 *     ledger file), and a closed decision (a valid outcome with verified true).
 *
 * Trust Boundary: tool_input is agent-supplied; the env, the routing ledger and the catalog
 *   are project state written by route.cjs (route-ledger.cjs). Nothing from the prompt or
 *   script reaches stderr except the existing pin message's `description` and the first 60
 *   characters of an unpinned agent( call site; the spawn's model, the expected alias and
 *   its route are echoed only when they are short tokens (show()), the decision id only when
 *   it is 64 hex.
 *
 * Invariants: no check widens what the pin check allowed: a spawn that passes today's pin
 *   check can only gain findings. Only decisions.jsonl and outcomes.jsonl lines that contain
 *   the decision id are parsed, and a parsed line counts only when its decision_id equals
 *   the id (an id inside another line's attempt.prior is not that decision). A corrupt line
 *   that no longer contains the id is not attributed to it.
 *
 * Performance Shape: one streamed pass over each ledger in 64 KiB chunks decoded with a
 *   StringDecoder (a UTF-8 character split across chunks stays intact), linear in ledger
 *   bytes; JSON.parse only on lines naming the id; the catalog is read only when the
 *   spawn's model is not literally the expected alias or the attempt is past 1; the Workflow
 *   options scan is linear in each agent( call's text. Synchronous reads, no network, no
 *   timeout needed beyond the filesystem's.
 *
 * Extension Point: decisionCheck() is where a richer "open Decision" source (e.g. a task id
 *   on the spawn) would replace the env var; expectedAlias() is the one place the attempt's
 *   route becomes a model alias. route-egress-guard.cjs (STORY-R11) requires openDecision(),
 *   expectedAlias(), readCatalog(), rawLinesNaming(), LEDGER_DIR and show(): a cannot-use
 *   error thrown after the decision line parsed carries that record as e.record, a closed
 *   decision returns closed: true and its record, and rawLinesNaming() returns every raw line
 *   containing the id, so that hook can apply its data-class rule to a Decision it otherwise
 *   refuses; readCatalog() returns the whole catalog (rows filtered to objects) so that hook
 *   checks the route row and re-runs the router's eligibility on one read of the file
 *   (STORY-R23). Every ledger value in a message goes through show().
 *
 * Validation: node --test packages/method/nomark_v2/code/claude-harness/hooks/__tests__/allocation-guard.test.cjs
 *   node --test packages/method/nomark_v2/code/scripts/__tests__/brief-assertion-gate.test.cjs
 */
const fs = require("fs");
const path = require("path");
const { StringDecoder } = require("string_decoder");
const { scanBriefAssertions } = require("./brief-assertions.cjs");

const INHERIT_MARKER = "// allocation: inherit";
const HEX64 = /^[0-9a-f]{64}$/;
const SHOWABLE = /^[A-Za-z0-9._:\[\]-]{1,64}$/;
const DECISION_SCHEMA = "nomark.route.decision/v1";
const OUTCOME_SCHEMA = "nomark.route.outcome/v1";
const LEDGER_DIR = [".nomark", "metrics", "routing"];

function findMatchingParen(str, openIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      if (ch === "\\") { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; continue; }
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevelArgs(str) {
  const args = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      if (ch === "\\") { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; continue; }
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth--;
    else if (ch === "," && depth === 0) {
      args.push(str.slice(start, i));
      start = i + 1;
    }
  }
  args.push(str.slice(start));
  return args;
}

function scanWorkflowScript(script) {
  if (!script || script.includes(INHERIT_MARKER)) return [];
  const violations = [];
  const callRe = /\bagent\s*\(/g;
  let match;
  while ((match = callRe.exec(script))) {
    const openIndex = match.index + match[0].length - 1;
    const closeIndex = findMatchingParen(script, openIndex);
    if (closeIndex === -1) continue; // unparseable — pass, avoid false positive
    const inner = script.slice(openIndex + 1, closeIndex);
    const args = splitTopLevelArgs(inner).map((a) => a.trim()).filter((a) => a.length > 0);
    const snippet = script.slice(match.index, Math.min(closeIndex + 1, match.index + 60));
    if (args.length < 2) {
      violations.push(snippet);
      continue;
    }
    const secondArg = args[1];
    if (!secondArg.startsWith("{")) continue; // not an object literal — can't tell, pass
    if (!/\bmodel\s*:/.test(secondArg)) violations.push(snippet);
  }
  return violations;
}

const UNDETERMINED = { undetermined: true };
const IDENT = /^[A-Za-z_$][\w$]*$/;
const KEY_ENTRY = /^(?:([A-Za-z_$][\w$]*)|"([^"\\\n]*)"|'([^'\\\n]*)'|\d+)\s*:([\s\S]*)$/;
const STRING_LIT = /^(?:"[^"\\\n]*"|'[^'\\\n]*')$/;

function literalModelOf(arg) {
  if (!arg.startsWith("{")) return UNDETERMINED;
  const entries = [];
  let depth = 0;
  let quote = null;
  let start = 1;
  for (let i = 0; i < arg.length; i++) {
    const ch = arg[i];
    if (quote) {
      if (ch === "\\") { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === "`" || ch === "/") return UNDETERMINED;
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") {
      depth--;
      if (depth === 0) {
        if (i !== arg.length - 1) return UNDETERMINED;
        entries.push(arg.slice(start, i));
      }
    } else if (ch === "," && depth === 1) {
      entries.push(arg.slice(start, i));
      start = i + 1;
    }
  }
  if (quote || depth !== 0) return UNDETERMINED;
  const words = arg.match(/\bmodel\b/g) || [];
  if (words.length === 0) return { none: true };
  if (words.length > 1) return UNDETERMINED;
  let model;
  for (const raw of entries) {
    const e = raw.trim();
    if (e === "") continue;
    const m = KEY_ENTRY.exec(e);
    if (!m) {
      if (IDENT.test(e) && e !== "model") continue;
      return UNDETERMINED;
    }
    if ((m[1] ?? m[2] ?? m[3]) !== "model") continue;
    const value = m[4].trim();
    if (!STRING_LIT.test(value)) return UNDETERMINED;
    model = value.slice(1, -1);
  }
  return model === undefined ? UNDETERMINED : { model };
}

function workflowModels(script) {
  const out = { models: [], undetermined: 0 };
  if (!script || script.includes(INHERIT_MARKER)) return out;
  const callRe = /\bagent\s*\(/g;
  let match;
  while ((match = callRe.exec(script))) {
    const openIndex = match.index + match[0].length - 1;
    const closeIndex = findMatchingParen(script, openIndex);
    if (closeIndex === -1) {
      out.undetermined++;
      continue;
    }
    const args = splitTopLevelArgs(script.slice(openIndex + 1, closeIndex)).map((a) => a.trim());
    if (args.length < 2 || args[1] === "") continue;
    const found = literalModelOf(args[1]);
    if (found.undetermined) out.undetermined++;
    else if (found.model !== undefined && found.model !== "inherit") out.models.push(found.model);
  }
  return out;
}

const show = (v) => (typeof v === "string" && SHOWABLE.test(v) ? `"${v}"` : "(not echoed)");

function cannotUse(reason) {
  const e = new Error(reason);
  e.cannotUse = true;
  return e;
}

const MAX_LEDGER_BYTES = 64 * 1024 * 1024;
const MAX_LINE_CHARS = 1024 * 1024;

function rawLinesNaming(file, id) {
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw cannotUse(`${path.basename(file)} is not readable (${e.code || "error"})`);
  }
  const found = [];
  const buf = Buffer.alloc(65536);
  const decoder = new StringDecoder("utf8");
  let rest = "";
  let total = 0;
  try {
    if (!fs.fstatSync(fd).isFile()) throw cannotUse(`${path.basename(file)} is not a regular file`);
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      total += n;
      // lazy: a ledger past MAX_LEDGER_BYTES fails closed instead of being read, ceiling: a few
      // thousand decisions, upgrade trigger: a real ledger nearing the cap (rotate or index it).
      if (total > MAX_LEDGER_BYTES) throw cannotUse(`${path.basename(file)} is over ${MAX_LEDGER_BYTES} bytes`);
      const parts = (rest + decoder.write(buf.subarray(0, n))).split("\n");
      rest = parts.pop();
      for (const l of [...parts, rest]) if (l.length > MAX_LINE_CHARS) throw cannotUse(`a ${path.basename(file)} line is over ${MAX_LINE_CHARS} characters`);
      for (const l of parts) if (l.includes(id)) found.push(l);
    }
    rest += decoder.end();
  } catch (e) {
    if (e.cannotUse) throw e;
    throw cannotUse(`${path.basename(file)} is not readable (${e.code || "error"})`);
  } finally {
    fs.closeSync(fd);
  }
  if (rest.includes(id)) found.push(rest);
  return found;
}

function linesNaming(file, id) {
  const found = rawLinesNaming(file, id);
  if (found === null) return null;
  return found.map((l) => {
    let o;
    try {
      o = JSON.parse(l);
    } catch {
      throw cannotUse(`a ${path.basename(file)} line naming the decision is not JSON`);
    }
    if (o === null || typeof o !== "object" || typeof o.decision_id !== "string") {
      throw cannotUse(`a ${path.basename(file)} line naming the decision has no decision_id`);
    }
    return o;
  }).filter((o) => o.decision_id === id);
}

const MAX_CATALOG_BYTES = 8 * 1024 * 1024;

function readCatalog(root) {
  let fd;
  try {
    fd = fs.openSync(path.join(root, ".nomark", "config", "provider-catalog.json"), fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > MAX_CATALOG_BYTES) return null;
    const doc = JSON.parse(fs.readFileSync(fd, "utf8"));
    if (doc === null || typeof doc !== "object" || !Array.isArray(doc.rows)) return null;
    return { ...doc, rows: doc.rows.filter((r) => r && typeof r === "object") };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function readCatalogRows(root) {
  const doc = readCatalog(root);
  return doc ? doc.rows : null;
}

function aliasOf(model, rows) {
  const hits = new Set(
    rows
      .filter((r) => typeof r.alias === "string" && [r.alias, r.model_id, r.canonical_model_id].includes(model))
      .map((r) => r.alias)
  );
  return hits.size === 1 ? [...hits][0] : null;
}

function expectedAlias(record, attempt, catalog) {
  const d = record.decision;
  if (attempt === 1) {
    if (typeof d.model !== "string" || d.model === "") throw cannotUse("its decision line names no model");
    return { alias: d.model, route: d.route_id };
  }
  const step = d.escalation[attempt - 2];
  if (!step || typeof step.route_id !== "string") throw cannotUse(`escalation step ${attempt - 1} names no route`);
  const rows = catalog();
  if (!rows) throw cannotUse("the provider catalog is not readable");
  const row = rows.find((r) => r.route_id === step.route_id);
  if (!row || typeof row.alias !== "string") throw cannotUse(`escalation route ${show(step.route_id)} is not in the provider catalog`);
  return { alias: row.alias, route: step.route_id };
}

function openDecision(root, id) {
  const dir = path.join(root, ...LEDGER_DIR);
  const decisions = linesNaming(path.join(dir, "decisions.jsonl"), id);
  if (!decisions || decisions.length === 0) return { advisory: `routing Decision ${id} is not in the routing ledger` };
  if (decisions.length > 1) throw cannotUse("it is recorded more than once");
  const rec = decisions[0];
  const d = rec.decision;
  if (rec.schema !== DECISION_SCHEMA || d === null || typeof d !== "object" || !Array.isArray(d.escalation)) {
    throw cannotUse("its decision line does not have the nomark.route.decision/v1 shape");
  }
  try {
    return openAttempt(dir, id, rec);
  } catch (e) {
    if (e.cannotUse) e.record = rec;
    throw e;
  }
}

function openAttempt(dir, id, rec) {
  const d = rec.decision;
  if (d.route_id === null) throw cannotUse(`it is parked (${typeof d.action === "string" && SHOWABLE.test(d.action) ? d.action : "no action"}); no model may run under it`);
  const outcomes = linesNaming(path.join(dir, "outcomes.jsonl"), id) || [];
  for (const o of outcomes) {
    if (
      o.schema !== OUTCOME_SCHEMA ||
      !Number.isInteger(o.attempt_n) ||
      o.attempt_n < 1 ||
      typeof o.verified !== "boolean" ||
      typeof o.producer_route_id !== "string" ||
      typeof o.verified_by !== "string" ||
      o.verified_by === o.producer_route_id
    ) {
      throw cannotUse("an outcome line for it is not a valid nomark.route.outcome/v1 record (schema, integer attempt_n >= 1, boolean verified, string producer_route_id and verified_by, verified_by not the producer)");
    }
  }
  const closed = outcomes.find((o) => o.verified);
  if (closed) return { advisory: `routing Decision ${id} is closed (verified at attempt ${closed.attempt_n})`, closed: true, record: rec };
  const attempt = 1 + outcomes.reduce((max, o) => Math.max(max, o.attempt_n), 0);
  if (attempt > 1 + d.escalation.length) {
    throw cannotUse(`attempt ${attempt} is off the ladder (${1 + d.escalation.length} attempt(s)); escalate to the owner`);
  }
  return { record: rec, attempt };
}

function decisionCheck(models, undetermined, label, env, workflow = false) {
  const id = env.NOMARK_ROUTE_DECISION_ID || "";
  const advise = (text) => [{ blocking: false, text: `${text} — ${label} runs unrouted; route it with route.cjs score --record and set NOMARK_ROUTE_DECISION_ID in the environment the session starts with (a Bash-tool export mid-session does not reach hooks). STORY-R10.` }];
  if (id === "") return advise("no routing Decision is named (NOMARK_ROUTE_DECISION_ID unset)");
  if (!HEX64.test(id)) return advise("routing Decision (not echoed: not a 64-hex id) is not in the routing ledger");
  const root = env.NOMARK_ROOT || env.CLAUDE_PROJECT_DIR || process.cwd();
  let rows;
  const catalog = () => (rows === undefined ? (rows = readCatalogRows(root)) : rows);
  try {
    const open = openDecision(root, id);
    if (open.advisory) return advise(open.advisory);
    const want = expectedAlias(open.record, open.attempt, catalog);
    const against = `routing Decision ${id} attempt ${open.attempt}, which expects ${show(want.alias)} (route ${show(want.route)})`;
    const out = [];
    if (workflow) {
      out.push({
        blocking: false,
        text: `${label} models cannot be fully verified against ${against}: the check reads the script as text, so a call behind a comment, regex, template or a callee other than agent( is not seen — confirm every agent() runs ${show(want.alias)}. STORY-R10 option (b).`,
      });
      if (undetermined > 0) {
        out.push({
          blocking: false,
          text: `${label} model in ${undetermined} call(s) is not one plain string-literal model key, so it is unchecked against ${against} — give each agent() options object literal exactly one model: "<alias>" key (no spread, comment, computed key, variable or template). STORY-R10.`,
        });
      }
    }
    for (const model of models) {
      if (model === want.alias) continue;
      const known = catalog();
      if (known && aliasOf(model, known) === want.alias) continue;
      out.push({
        blocking: true,
        text: `${label} model ${show(model)} differs from ${against} — spawn with that model or route a new decision. STORY-R10.`,
      });
      return out;
    }
    return out;
  } catch (e) {
    if (!e.cannotUse) throw e;
    return [{ blocking: true, text: `routing Decision ${id} cannot be read: ${e.message} (fails closed) — ${label} is unverified against its route. STORY-R10.` }];
  }
}

function run(input, env = process.env) {
  // NOMARK_DISABLED_HOOKS is the single deliberate override for BOTH checks.
  if ((env.NOMARK_DISABLED_HOOKS || "").includes("allocation-guard")) {
    return { exitCode: 0 };
  }

  let ctx;
  try {
    ctx = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const toolName = ctx.tool_name || "";
  if (toolName !== "Agent" && toolName !== "Workflow") {
    return { exitCode: 0 };
  }

  // The brief gate runs BEFORE the profile short-circuit. It previously sat
  // below it, so NOMARK_HOOK_PROFILE=minimal silently bypassed a gate this
  // module documents as fail-closed regardless of profile — the claim and the
  // code disagreed, which is the exact defect class this gate exists to catch.
  // Caught by the Governance Board's Systems seat (2026-08-08).
  const briefText =
    toolName === "Agent" ? ctx.tool_input?.prompt || "" : ctx.tool_input?.script || "";
  const briefViolations = scanBriefAssertions(
    briefText,
    env.CLAUDE_PROJECT_DIR || process.cwd()
  );

  // The model checks keep the pin check's profile semantics: advisory by default,
  // blocking under strict, skipped under minimal. Computed here so a brief-gate block
  // can report every defect in one verdict.
  const findings = [];
  if (env.NOMARK_HOOK_PROFILE !== "minimal") {
    let pinned = [];
    let undetermined = 0;
    let label = "Agent spawn";
    let workflowUnderDecision = false;
    if (toolName === "Agent") {
      const model = ctx.tool_input?.model;
      if (!model) {
        findings.push({
          blocking: true,
          text: `Agent spawn (description: "${ctx.tool_input?.description || "unknown"}") without explicit model — run /allocate (or pass model:"inherit" deliberately). F-065.`,
        });
      } else if (model !== "inherit") {
        pinned = [model];
      }
    } else {
      label = "Workflow agent()";
      const script = ctx.tool_input?.script || "";
      const violations = scanWorkflowScript(script);
      if (violations.length > 0) {
        findings.push({
          blocking: true,
          text: `Workflow agent() call without explicit model: ${violations[0]} — run /allocate (or pass model:"inherit" deliberately). F-065.`,
        });
      }
      const found = workflowModels(script);
      pinned = found.models;
      if (env.NOMARK_ROUTE_DECISION_ID) undetermined = found.undetermined;
      workflowUnderDecision = Boolean(env.NOMARK_ROUTE_DECISION_ID) && !script.includes(INHERIT_MARKER);
    }
    if (pinned.length > 0 || undetermined > 0 || workflowUnderDecision) {
      findings.push(...decisionCheck(pinned, undetermined, label, env, toolName === "Workflow"));
    }
  }

  if (briefViolations.length > 0) {
    let stderr = "";
    for (const v of briefViolations) {
      stderr += `[ALLOCATION-GUARD] BRIEF ${v.rule}: ${v.message}\n`;
    }
    stderr +=
      "[ALLOCATION-GUARD] Blocked. Resolve every asserted repo fact by command and paste the " +
      "output into the brief before spawning (LES-002).\n";
    for (const f of findings) stderr += `[ALLOCATION-GUARD] Also: ${f.text}\n`;
    return { exitCode: 2, stderr };
  }

  if (findings.length === 0) {
    return { exitCode: 0 };
  }

  let stderr = findings.map((f) => `[ALLOCATION-GUARD] ${f.text}\n`).join("");
  if (env.NOMARK_HOOK_PROFILE === "strict" && findings.some((f) => f.blocking)) {
    stderr += "[ALLOCATION-GUARD] Blocked (strict profile).\n";
    return { exitCode: 2, stderr };
  }
  return { exitCode: 0, stderr };
}

const HOOK_ID = "allocation-guard";
const HOOK_EVENTS = ["PreToolUse"];

if (require.main === module) {
  let input = "";
  try {
    input = fs.readFileSync(0, "utf8");
  } catch {
    process.exit(0);
  }
  const verdict = run(input);
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS, scanWorkflowScript, workflowModels, scanBriefAssertions, openDecision, expectedAlias, readCatalog, rawLinesNaming, show, HEX64, LEDGER_DIR };
