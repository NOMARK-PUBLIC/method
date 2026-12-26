---
name: toolsmith
description: "Mints a missing capability as a governed pure-stdlib Python tool via the toolsmith lifecycle, sandbox-verified with receipts. Use when a session needs a durable tool it lacks and /lazy found nothing."
category: core
user-invocable: true
enforced_by:
  - knight-hook
  - toolsmith-converge
  - toolsmith-sandbox
allowed-tools:
  - Bash
  - Read
  - Write
  - Edit
  - Glob
  - Grep
  - Agent
  - Skill
---

# Toolsmith

Mint a capability the current session lacks, **governed end to end** — never by
running arbitrary code inline, always through the `toolsmith.yaml` lifecycle so
the tool arrives with receipts. In the image of **knight** (a declarative control
plane fences the four control points) and **KITT** (the unchanged
`lifecycle-engine.cjs` drives the stages, parking at the one owner gate).

This skill does NOT build agents and does NOT execute untrusted code as itself.
It registers a **pure-stdlib Python function** that passed cases its author never
saw, under a policy whose sha256 knight's lock covers, with the verdict computed
outside the tool's reach. A tool that cannot be minted this way is not minted.

## When to use

Reach for it only after the ladder (`/lazy`): the capability must not already
exist as a stdlib call, a native feature, an installed dependency, or one line.
The toolsmith is for a capability worth a **durable, reusable, evidenced** record
— not a one-off. Discovery binds to the resource graph of the package the tool is
FOR (longest-prefix match), so the tool connects to *the repo it is in, not just
the base*, and reports "blocked on graph hygiene" rather than guessing.

## The six stages

Run through `lifecycle-engine.cjs` (start / complete / advance / approve /
status), never by hand. Each stage's `check:` id is registered in
`implementation-gates.json` (STORY-TS-006) and named as a stage criterion in
`toolsmith.yaml` (STORY-TS-007):

1. **discover** (surveyor) — build `resource-surface.json` and `tool-gap.json`;
   `check:toolsmith-discover-fresh` refuses on source sha256 drift, an unbindable
   node, or a delegate while delegates are disallowed.
2. **draft** (delegator) — the smith authors `tool-source.py` + `tool-manifest.json`;
   spawned through `allocate.cjs`. Two failed drafts park the run.
3. **guard** (auditor) — `check:toolsmith-guard`: a `python3 -I` ast walk. Imports
   must subset the warm set, no deny-name call, and no host/URL literal or decoded
   assembly of one **is blocked** at this gate. The manifest must equal the gap.
4. **sandbox** (verifier) — `check:toolsmith-sandbox` runs every unseen case
   through the three-layer sandbox and reads the verdict parent-side from a nonce
   pipe. Nondeterminism, collusion, or an under-allocated tester fails it.
5. **register** (registrar) — `check:toolsmith-register` writes an HMAC-sealed
   record; `check:toolsmith-converge` reconciles it. A 4th mint in one session is
   refused (budget). The record is session-scoped and revocable.
6. **promote** (shipper) — **the one owner hard gate**. `trust_gate: 2.0` parks
   the run; `advance` cannot pass it. Only `approve`, backed by an authorization
   manifest `authorize.cjs verify` accepts and whose approval matches
   `owner-signature.json`, promotes. Promotion confers availability only.

## Allocate, sandbox, converge

Three disciplines are non-negotiable, and each is enforced, not asked:

- **Allocate before you spawn.** The smith and the tester are subagents; run
  `/allocate` first (allocation-guard refuses a spawn with no explicit model).
- **Anti-collusion has substance.** The tester's allocation must be a different id
  and at least the smith's tier, the unseen-tests set carries a minimum case count
  and one invalid-input case, and the orchestrator adds one hand-authored case
  from the signature. Re-running a deterministic check is not re-verification.
- **The verdict is never the tool's word.** register and converge re-derive the
  sandbox verdict rather than trust a stored artifact; a record whose last
  converge verdict is not green is refused at call time and at digest time.

**Gate:** the turn cannot end clean while any toolsmith instance is mid-stage and
unparked, or any registry record fails to reconcile — `toolsmith-converge` is a
knight exit check. A half-minted record survives a turn end as an inert file,
never as a callable tool.

## What this skill will not do

It will not register a tool that touched the network, read outside its bound
paths, imported outside the warm set, or behaved nondeterministically. It will not
promote without a verifiable owner manifest. It will not edit `knight.yml` from
inside a session (the control plane denies it — that is an owner action). It will
not widen a gate to make a red mint green; a refused tool is refused.
