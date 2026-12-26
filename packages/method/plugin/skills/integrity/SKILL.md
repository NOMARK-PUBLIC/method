---
name: integrity
description: "Runtime integrity for CHARTER Article II: tool-bound claim checks, fail-closed verdicts, split-verifier countersign. Use when asked to prove a claim, runtime integrity, witness anchor, split verifier."
user-invocable: true
---

# Runtime Integrity — Structural CHARTER Article II Enforcement

The integrity subsystem (`chains/integrity/`) is the cryptographic teeth behind
"no false completion." Where the chains ledger governs chain *runs*, the
integrity runtime governs *claims*: the agent submits only the bindings that say
HOW each atom is verified — it has no field in which to type a result. The
runtime runs the tools, builds the evidence, and deterministic fail-closed gates
decide. This is the EP-020 follow-on the chains engine was designed to grow into.

Contract: [`chains/integrity/nomark-runtime-integrity-spec.md`](../../../chains/integrity/nomark-runtime-integrity-spec.md).
Operator overview: [`chains/integrity/README.md`](../../../chains/integrity/README.md).

## Layout

| Path | What |
|------|------|
| `chains/integrity/runtime/integrity.py` | Builder: loader, executor, gates, chain, `evaluate` |
| `chains/integrity/runtime/signing.py` | ed25519 keypair, sign/verify, signature payloads |
| `chains/integrity/runtime/anchor.py` | External witness + `audit()` cross-check |
| `chains/integrity/verifier/verify.py` | Split verifier — separate process, signs verdicts |
| `chains/integrity/verifier/countersign_receipt.py` | Local receipt countersigner (EP-020) |
| `chains/integrity/schemas/*.schema.json` | The four contracts (submission, evidence, manifest, chain record) |
| `chains/integrity/tools/*.py` | Deterministic manifest-bound executables |
| `chains/integrity/manifest.json` | Closed capability set with real tool hashes |
| `chains/integrity/conformance/vectors*.py` | The vectors that judge the runtime (live with the spec) |

## Commands

```bash
# Conformance — the runtime graded by the spec (vectors live outside the runtime)
python3 chains/integrity/build_manifest.py                 # hash tools into the manifest
python3 chains/integrity/build_manifest.py --check         # exit 1 if manifest is stale
python3 chains/integrity/conformance/vectors.py            # 10 base vectors, exit 0 on all-pass
python3 chains/integrity/conformance/vectors_hardening.py  # 9 hardening vectors (split verifier + anchoring)

# Live wiring 1 — anchor the chain ledger tail (witness and/or portfolio; comma-list)
#   witness   → hash-linked witness log, basis for witness_audit's cross-check
#   portfolio → git commit into NOMARK_PORTFOLIO_PATH (immutable external history)
NOMARK_ANCHOR_TARGET=witness,portfolio   # set in settings.json (session) + schedule.crontab (autonomous)
#   witness path: NOMARK_ANCHOR_WITNESS_PATH, else $NOMARK_PORTFOLIO_PATH/anchors/
#   nomark-chain-witness.jsonl (OUTSIDE this repo), else chains/ledger/chain-witness.jsonl
python3 chains/integrity/witness_audit.py   # session-end ledger↔witness cross-check (also in the Stop hook)

# Live wiring 2 — independent ed25519 countersignature on an F-078 receipt
python3 chains/ledger/receipt.py countersign-local <chain_run_id>
python3 chains/ledger/receipt.py verify <receipt.json> --local-countersigned
```

## Rules (enforced by the runtime, not by prose)

- **The submission cannot carry a result.** No `evidence`/`status`/`verified`
  field; `additionalProperties:false` makes adding one a schema rejection.
- **Fail-closed everywhere.** Verdict starts DENY; timeout, off-manifest tool,
  schema reject, exception — all terminal, never a silent pass.
- **An ALLOW must be independently countersigned.** `g6_signed_off` rejects an
  ALLOW lacking a verifier ed25519 signature that validates — a rogue builder
  cannot forge one (it lacks the private key).
- **Tools are hash-pinned.** A tool whose disk bytes do not match its registered
  manifest hash cannot be invoked; rebuild the manifest when a tool changes.
- **The witness is separate.** Anchoring shifts trust from "storage-holder is
  honest" to "storage-holder and witness do not collude"; `anchor.audit()`
  cross-checks the two and catches a rewound history.
- **Local countersignature is repo-local, not third-party.** The ed25519
  asymmetry makes it unforgeable by the emitter, but it is not an independent
  external attestation — that remains the control-plane (F-079) path.

## Preconditions

`python3 -c "import jsonschema, referencing, cryptography"` — fail loudly if
absent (the runtime and the split verifier need all three).
