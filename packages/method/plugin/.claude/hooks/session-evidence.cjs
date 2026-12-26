#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 NOMARK
// SPDX-License-Identifier: Apache-2.0
const fs = require("fs");
const path = require("path");
const {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomUUID,
  sign,
  verify,
} = require("crypto");

const KEYRING_VERSION = "nep/1.0";
const PROTOCOL_VERSION = "nep/1.0";
const SOURCE = "nomark-method-observe";
const SOURCE_EVENT_TYPES = new Set(["session_started", "session_ended", "correction"]);
const SPKI_ED25519_PREFIX_LENGTH = 12;
const LOCK_WAIT_MS = 25;
const LOCK_TIMEOUT_MS = 5000;
const LOCK_STALE_MS = 30000;

function canonicalize(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonicalize(value[key])).join(",") + "}";
  }
  if (typeof value === "number" && !Number.isInteger(value)) {
    throw new Error(`signed evidence requires integer numbers, got ${value}`);
  }
  if (!["string", "number", "boolean"].includes(typeof value) && value !== null) {
    throw new Error(`unsupported signed evidence value: ${typeof value}`);
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

// "canonical" is the tracked, published chain; "local" is the git-ignored per-checkout
// ledger the session hooks append to, seeded from the canonical chain so its records
// extend it and publish-session-evidence.cjs can re-seal them onto the canonical tip.
// "view" is the local ledger when this checkout has one (canonical plus its own
// unpublished sessions), else the canonical chain: the read for reporting tools.
function evidencePaths(projectDir, ledger = "canonical") {
  if (ledger === "view") {
    ledger = fs.existsSync(path.join(projectDir, ".nomark", "sessions", "evidence", "session-evidence.jsonl")) ? "local" : "canonical";
  }
  if (ledger !== "canonical" && ledger !== "local") throw new Error(`unknown session evidence ledger: ${ledger}`);
  const dir = ledger === "local" ? path.join(projectDir, ".nomark", "sessions", "evidence") : path.join(projectDir, ".nomark", "evidence");
  return {
    stream: path.join(dir, "session-evidence.jsonl"),
    keyring: path.join(dir, "session-evidence-keyring.json"),
    privateKey: path.join(projectDir, ".nomark", "private", "session-evidence-key.json"),
    lock: path.join(projectDir, ".nomark", "locks", "session-evidence.lock"),
  };
}

function sourceEventId(eventType, sessionId, correctionId = "") {
  return sha256(`${SOURCE}\0${eventType}\0${sessionId}\0${correctionId}`);
}

// Byte-layout rule 6 (packages/protocol/vectors/README.md): the emitted `ts` is
// UTC with a Z designator and exactly three fractional digits. isRfc3339 stays
// permissive on the way in — RFC 3339 admits 0-9 fractional digits and any
// numeric offset — and this pins the way out, because the same instant spelled
// two ways hashes two ways and prev_hash carries that into every later record.
// It normalizes rather than rejects for the same reason canonicalize() sorts
// keys instead of refusing unsorted input: producing the canonical form is the
// emitter's job. The instant is preserved exactly; only its spelling is fixed.
function rule6Timestamp(ts) {
  return new Date(Date.parse(ts)).toISOString();
}

function appendSessionEvidence(projectDir, event, { ledger = "canonical" } = {}) {
  validateEvent(event);
  const normalized = { ...event, ts: rule6Timestamp(event.ts) };
  return withSessionEvidenceLock(projectDir, () => appendSessionEvidenceLocked(projectDir, normalized, ledger));
}

function seedLocalLedger(projectDir) {
  const local = evidencePaths(projectDir, "local");
  if (fs.existsSync(local.stream)) return;
  const canonical = evidencePaths(projectDir, "canonical");
  if (!fs.existsSync(canonical.stream)) return;
  fs.mkdirSync(path.dirname(local.stream), { recursive: true });
  if (fs.existsSync(canonical.keyring)) fs.copyFileSync(canonical.keyring, local.keyring);
  fs.copyFileSync(canonical.stream, local.stream);
  fs.chmodSync(local.stream, 0o600);
}

function appendSessionEvidenceLocked(projectDir, event, ledger) {
  if (ledger === "local") seedLocalLedger(projectDir);
  const paths = evidencePaths(projectDir, ledger);
  const existing = readSessionEvidence(projectDir, { ledger });
  const keyMaterial = loadOrCreateKey(projectDir, existing.length > 0, event.ts, ledger);
  const keyring = readKeyring(paths.keyring);
  verifySessionEvidence(existing, keyring);
  const identity = streamIdentity(projectDir, existing);

  const id = event.source_event_id || sourceEventId(event.event_type, event.session_id, event.correction_id || "");
  const normalizedPayload = {
    source_event_id: id,
    source: SOURCE,
    source_event_type: event.event_type,
    session_id: event.session_id,
    project_root_hash: identity.project_root_hash,
    data: normalizeJsonObject(event.payload || {}),
  };
  const duplicate = existing.find((record) => record.payload && record.payload.source_event_id === id);
  if (duplicate) {
    const sameIdentity = duplicate.type === recordTypeFor(event.event_type)
      && duplicate.payload.session_id === event.session_id
      && duplicate.payload.source_event_type === event.event_type;
    if (!sameIdentity) throw new Error(`source_event_id conflict: ${id}`);
    return {
      status: "duplicate",
      record: duplicate,
      paths,
      changed_payload: duplicate.ts !== event.ts || canonicalize(duplicate.payload) !== canonicalize(normalizedPayload),
    };
  }

  const previous = existing.length > 0 ? existing[existing.length - 1] : null;
  const unsealed = {
    proto: PROTOCOL_VERSION,
    stream_id: identity.stream_id,
    seq: previous ? previous.seq + 1 : 0,
    ts: event.ts,
    type: recordTypeFor(event.event_type),
    payload: normalizedPayload,
    payload_schema: null,
    control_ids: [],
    prev_hash: previous ? previous.hash : null,
    key_id: keyMaterial.key_id,
  };
  const hash = sha256(Buffer.from(canonicalize(unsealed), "utf8"));
  const privateKey = createPrivateKey({
    key: Buffer.from(keyMaterial.private_key_pkcs8_base64, "base64"),
    format: "der",
    type: "pkcs8",
  });
  const record = {
    ...unsealed,
    hash,
    sig: sign(null, Buffer.from(hash, "utf8"), privateKey).toString("base64"),
  };

  fs.mkdirSync(path.dirname(paths.stream), { recursive: true });
  const fd = fs.openSync(paths.stream, fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_WRONLY, 0o600);
  try {
    fs.writeSync(fd, canonicalize(record) + "\n", null, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.chmodSync(paths.stream, 0o600);

  const after = readSessionEvidence(projectDir, { ledger });
  verifySessionEvidence(after, keyring);
  if (after.length !== existing.length + 1 || after[after.length - 1].hash !== record.hash) {
    throw new Error("session evidence append verification failed");
  }
  return { status: "appended", record, paths };
}

// Proof that a pid in a lock token means the same process here as where it was
// written. A hostname does not prove it: cloned VMs and containers routinely
// share one, and a false match probes a foreign pid locally, reads ESRCH, calls
// a live holder dead and reaps its lock — two appenders, duplicate sequence
// numbers, and the signed chain this lock exists to protect permanently broken.
// The kernel answers exactly instead. The boot id changes every boot, and the
// inode of /proc/self/ns/pid identifies the PID namespace, which is precisely
// what decides whether a pid refers to the same process. Two processes agreeing
// on both agree on what a pid means; anything else must not pid-reap at all.
//
// An empty answer is not a match — it is the absence of proof, and callers must
// treat it as such, or every host that cannot answer would trust every token.
// lazy: locality is only provable through Linux /proc here; the ceiling is that
// other platforms fall back to staleness-only reaping, and the upgrade trigger
// is the harness running on macOS or Windows hosts.
let localityCache;
function localityId() {
  if (localityCache !== undefined) return localityCache;
  try {
    const bootId = fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
    const pidNamespace = fs.statSync("/proc/self/ns/pid").ino;
    localityCache = bootId && pidNamespace ? `${bootId}.${pidNamespace}` : "";
  } catch {
    localityCache = "";
  }
  return localityCache;
}

// What a lock token says about its holder. The token is `<pid>:<uuid>:<locality>`;
// signal 0 asks the kernel whether that pid is still running without delivering
// anything to it. Only "dead" licenses reaping, and it takes all three of a
// parseable pid, a proven-shared PID namespace, and a kernel ESRCH. Everything
// else reads "unknown" and is treated as held: a token half-written by a holder
// that has created the lock but not yet filled it, a pid this process may not
// signal (EPERM), a pid this process owns, and any token whose locality is not
// provably this one. One fd serves both reads so the mtime and the token
// describe the same file rather than two generations of it.
function inspectLock(lockPath) {
  let token;
  let mtimeMs;
  try {
    const fd = fs.openSync(lockPath, "r");
    try {
      mtimeMs = fs.fstatSync(fd).mtimeMs;
      token = fs.readFileSync(fd, "utf8");
    } finally {
      fs.closeSync(fd);
    }
  } catch (error) {
    if (error && error.code === "ENOENT") return { state: "gone", token: "", mtimeMs: 0 };
    throw error;
  }
  const fields = token.split(":");
  const pid = Number(fields[0]);
  const locality = localityId();
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid
      || locality === "" || fields.slice(2).join(":") !== locality) {
    return { state: "unknown", token, mtimeMs };
  }
  try {
    process.kill(pid, 0);
    return { state: "alive", token, mtimeMs };
  } catch (error) {
    return { state: error && error.code === "ESRCH" ? "dead" : "unknown", token, mtimeMs };
  }
}

// Remove a lock whose holder is established gone. The token is re-read first,
// because between judging a lock and unlinking it the holder can have released
// and a live writer acquired, and unlinking that one hands the stream to two
// appenders at once.
function reapLock(lockPath, token) {
  try {
    if (fs.readFileSync(lockPath, "utf8") !== token) return false;
    fs.unlinkSync(lockPath);
    return true;
  } catch (error) {
    if (error && error.code === "ENOENT") return true;
    throw error;
  }
}

function withSessionEvidenceLock(projectDir, operation) {
  const lockPath = evidencePaths(projectDir).lock;
  const token = `${process.pid}:${randomUUID()}:${localityId()}`;
  const enteredAt = Date.now();
  const deadline = enteredAt + LOCK_TIMEOUT_MS;
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });

  while (true) {
    let fd;
    try {
      fd = fs.openSync(lockPath, "wx", 0o600);
      fs.writeFileSync(fd, token, "utf8");
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      break;
    } catch (error) {
      if (fd !== undefined) fs.closeSync(fd);
      if (!error || error.code !== "EEXIST") throw error;
      const holder = inspectLock(lockPath);
      if (holder.state === "gone") continue;
      if (holder.state === "dead" && reapLock(lockPath, holder.token)) continue;
      // A shared filesystem whose clock leads this machine's stamps a lock in
      // the future. Its age then reads negative — never stale, so never reaped —
      // and an absolute bound derived from it can sit the whole clock skew away,
      // hours rather than the documented interval. Clamping the observation to
      // when this call started measures both from local time instead, so a
      // future-dated lock is bounded exactly like one stamped now.
      const observedAt = Math.min(holder.mtimeMs, enteredAt);
      if (Date.now() - observedAt > LOCK_STALE_MS && reapLock(lockPath, holder.token)) continue;
      // A holder that cannot be proven alive must not fail an append merely
      // because the give-up deadline is shorter than the staleness threshold.
      // LOCK_TIMEOUT_MS sat wholly inside LOCK_STALE_MS, so a holder that died
      // without releasing hard-failed every writer for the 25s between the two:
      // too late to wait, too early to reap. Such a lock is now waited out to
      // the point where it becomes reapable. A holder that answers alive is real
      // contention and still gives up at the original deadline.
      const giveUp = holder.state === "alive"
        ? deadline
        : Math.max(deadline, observedAt + LOCK_STALE_MS + LOCK_WAIT_MS);
      if (Date.now() >= giveUp) throw new Error("timed out acquiring session evidence append lock");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOCK_WAIT_MS);
    }
  }

  try {
    return operation();
  } finally {
    let current;
    try {
      current = fs.readFileSync(lockPath, "utf8");
    } catch (error) {
      if (error && error.code === "ENOENT") throw new Error("session evidence append lock disappeared");
      throw error;
    }
    if (current !== token) throw new Error("session evidence append lock ownership changed");
    fs.unlinkSync(lockPath);
  }
}

function readSessionEvidence(projectDir, { ledger = "canonical" } = {}) {
  const file = evidencePaths(projectDir, ledger).stream;
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") return [];
    throw error;
  }
  const records = [];
  for (const [index, line] of raw.split("\n").entries()) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch (error) {
      throw new Error(`invalid session evidence JSON at line ${index + 1}: ${error.message}`);
    }
  }
  return records;
}

function verifySessionEvidence(records, keyring) {
  if (records.length === 0) return true;
  const keys = new Map(keyring.keys.map((key) => [key.key_id, key]));
  let previous = null;
  const identity = streamIdentity(null, records);
  const expectedStreamId = identity.stream_id;
  const expectedProjectHash = identity.project_root_hash;
  for (const [index, record] of records.entries()) {
    if (record.proto !== PROTOCOL_VERSION) throw new Error(`unsupported session evidence protocol at line ${index + 1}`);
    if (record.stream_id !== expectedStreamId) throw new Error(`session evidence stream_id mismatch at line ${index + 1}`);
    if (record.payload?.project_root_hash !== expectedProjectHash) throw new Error(`session evidence project root mismatch at line ${index + 1}`);
    if (!isRfc3339(record.ts)) throw new Error(`session evidence timestamp is not RFC3339 at line ${index + 1}`);
    if (record.seq !== index) throw new Error(`session evidence sequence gap at line ${index + 1}`);
    if (record.prev_hash !== (previous ? previous.hash : null)) throw new Error(`session evidence chain mismatch at line ${index + 1}`);
    const { hash: _hash, sig: _sig, ...unsigned } = record;
    const computed = sha256(Buffer.from(canonicalize(unsigned), "utf8"));
    if (computed !== record.hash) throw new Error(`session evidence hash mismatch at line ${index + 1}`);
    const key = keys.get(record.key_id);
    if (!key) throw new Error(`unknown session evidence key ${record.key_id}`);
    if (!isRfc3339(key.valid_from) || (key.valid_to !== null && !isRfc3339(key.valid_to))) {
      throw new Error(`session evidence key has invalid validity window at line ${index + 1}`);
    }
    const recordTime = Date.parse(record.ts);
    if (recordTime < Date.parse(key.valid_from) || (key.valid_to && recordTime > Date.parse(key.valid_to))) {
      throw new Error(`session evidence key outside validity window at line ${index + 1}`);
    }
    const publicDer = Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      Buffer.from(key.public_key, "base64"),
    ]);
    const publicKey = createPublicKey({ key: publicDer, format: "der", type: "spki" });
    if (!verify(null, Buffer.from(record.hash, "utf8"), publicKey, Buffer.from(record.sig, "base64"))) {
      throw new Error(`session evidence signature mismatch at line ${index + 1}`);
    }
    previous = record;
  }
  return true;
}

function findLatestOpenSession(projectDir, { ledger = "canonical" } = {}) {
  const records = readSessionEvidence(projectDir, { ledger });
  if (records.length > 0) verifySessionEvidence(records, readKeyring(evidencePaths(projectDir, ledger).keyring));
  const open = new Map();
  for (const record of records) {
    const payload = record.payload || {};
    const sessionId = payload.session_id;
    if (!sessionId) continue;
    if (payload.source_event_type === "session_started") open.set(sessionId, record);
    if (payload.source_event_type === "session_ended") open.delete(sessionId);
  }
  const values = [...open.values()];
  return values.length > 0 ? values[values.length - 1].payload.session_id : null;
}

function loadOrCreateKey(projectDir, streamExists, validFrom, ledger = "canonical") {
  const paths = evidencePaths(projectDir, ledger);
  let material;
  try {
    material = JSON.parse(fs.readFileSync(paths.privateKey, "utf8"));
  } catch (error) {
    if (!error || error.code !== "ENOENT") throw new Error(`invalid session evidence private key: ${error.message}`);
    material = createKeyMaterial(validFrom);
    require("../../scripts/lib/private-dir.cjs").ensureKeyPathIgnored(paths.privateKey);
    fs.mkdirSync(path.dirname(paths.privateKey), { recursive: true });
    writeJsonAtomic(paths.privateKey, material, 0o600);
  }
  validateKeyMaterial(material);

  let ring;
  try {
    ring = readKeyring(paths.keyring);
  } catch (error) {
    if (streamExists) throw error;
    ring = { keyring: KEYRING_VERSION, keys: [] };
  }
  const present = ring.keys.find((key) => key.key_id === material.key_id);
  if (present && present.public_key !== material.public_key) {
    throw new Error(`session evidence key_id collision: ${material.key_id}`);
  }
  if (!present) {
    ring.keys.push({
      key_id: material.key_id,
      algo: "ed25519",
      public_key: material.public_key,
      valid_from: material.created_at,
      valid_to: null,
    });
    fs.mkdirSync(path.dirname(paths.keyring), { recursive: true });
    writeJsonAtomic(paths.keyring, ring, 0o644);
  }
  return material;
}

function createKeyMaterial(createdAt) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const privateDer = privateKey.export({ format: "der", type: "pkcs8" });
  const publicDer = publicKey.export({ format: "der", type: "spki" });
  const publicRaw = Buffer.from(publicDer).subarray(SPKI_ED25519_PREFIX_LENGTH);
  return {
    format: "nomark-session-evidence-key/v1",
    key_id: `session-${sha256(publicRaw).slice(0, 16)}`,
    created_at: createdAt,
    public_key: publicRaw.toString("base64"),
    private_key_pkcs8_base64: Buffer.from(privateDer).toString("base64"),
  };
}

function readKeyring(file) {
  let ring;
  try {
    ring = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`invalid session evidence keyring: ${error.message}`);
  }
  if (ring.keyring !== KEYRING_VERSION || !Array.isArray(ring.keys)) {
    throw new Error("invalid session evidence keyring shape");
  }
  return ring;
}

function validateKeyMaterial(material) {
  if (!material || material.format !== "nomark-session-evidence-key/v1") throw new Error("invalid session evidence key format");
  if (typeof material.key_id !== "string" || typeof material.public_key !== "string" || typeof material.private_key_pkcs8_base64 !== "string") {
    throw new Error("incomplete session evidence key material");
  }
  const privateKey = createPrivateKey({
    key: Buffer.from(material.private_key_pkcs8_base64, "base64"),
    format: "der",
    type: "pkcs8",
  });
  const derived = createPublicKey(privateKey).export({ format: "der", type: "spki" });
  const raw = Buffer.from(derived).subarray(SPKI_ED25519_PREFIX_LENGTH).toString("base64");
  if (raw !== material.public_key) throw new Error("session evidence public/private key mismatch");
}

function writeJsonAtomic(file, value, mode) {
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2) + "\n", { flag: "wx", mode });
  fs.renameSync(temp, file);
  fs.chmodSync(file, mode);
}

function validateEvent(event) {
  if (!event || !SOURCE_EVENT_TYPES.has(event.event_type)) throw new Error("unsupported session evidence source event type");
  if (typeof event.session_id !== "string" || event.session_id.trim().length === 0) throw new Error("session evidence requires session_id");
  if (typeof event.ts !== "string" || !isRfc3339(event.ts)) throw new Error("session evidence requires RFC3339 timestamp");
  normalizeJsonObject(event.payload || {});
  if (event.event_type === "correction" && (!event.correction_id || typeof event.correction_id !== "string")) {
    throw new Error("session evidence correction requires correction_id");
  }
}

function isRfc3339(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12
    && day >= 1 && day <= (days[month - 1] || 0)
    && Number(match[4]) <= 23
    && Number(match[5]) <= 59
    && Number(match[6]) <= 59
    && Number(match[7] || 0) <= 23
    && Number(match[8] || 0) <= 59
    && Number.isFinite(Date.parse(value));
}

function normalizeJsonObject(value) {
  if (value === null || Array.isArray(value) || typeof value !== "object") throw new Error("session evidence payload must be an object");
  const normalized = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    normalized[key] = normalizeJsonValue(item, `payload.${key}`);
  }
  return normalized;
}

function normalizeJsonValue(value, location) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isInteger(value)) throw new Error(`${location} must be a finite integer`);
    return value;
  }
  if (Array.isArray(value)) return value.map((item, index) => normalizeJsonValue(item, `${location}[${index}]`));
  if (typeof value === "object") return normalizeJsonObject(value);
  throw new Error(`${location} has unsupported type ${typeof value}`);
}

function recordTypeFor(eventType) {
  if (eventType === "session_started") return "execution";
  if (eventType === "session_ended") return "outcome";
  return "evidence";
}

// Stream identity is stored at genesis, not re-derived from the current path,
// so a stream created on one machine stays verifiable and appendable in clones.
function streamIdentity(projectDir, records) {
  if (records.length > 0) {
    const genesis = records[0];
    if (typeof genesis.stream_id !== "string" || genesis.stream_id.length === 0) {
      throw new Error("session evidence stream identity missing at line 1");
    }
    return {
      stream_id: genesis.stream_id,
      project_root_hash: genesis.payload?.project_root_hash ?? null,
    };
  }
  const rootHash = sha256(path.resolve(projectDir));
  return { stream_id: `nomark/session/${rootHash.slice(0, 24)}`, project_root_hash: rootHash };
}

module.exports = {
  appendSessionEvidence,
  localityId,
  canonicalize,
  evidencePaths,
  findLatestOpenSession,
  readKeyring,
  readSessionEvidence,
  sourceEventId,
  verifySessionEvidence,
  withSessionEvidenceLock,
};
