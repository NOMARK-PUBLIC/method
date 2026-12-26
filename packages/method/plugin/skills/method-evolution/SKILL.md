---
name: method-evolution
description: "Use for an evidenced change to NOMARK skills or governance. Freeze a proposal, request independent evaluation, and hand off signed shadow application; never self-promote."
---
<!-- SPDX-FileCopyrightText: 2026 NOMARK -->
<!-- SPDX-License-Identifier: Apache-2.0 -->
# Method Evolution

Read `docs/reference/method-evolution.md` before changing executable Method policy.

The proposing role may inspect development evidence and describe one bounded
textual change with its predicted effect and regression risk. It does not get
private oracle fixtures, signing keys, or the authority to apply that change.

The trusted coordinator freezes the description with
`node scripts/method-evolution.cjs propose --input=<canonical-proposal.json>`.
Commit only the resulting candidate record. The separately installed oracle uses
`node scripts/method-evolution-oracle.cjs prepare` and `issue` under its private
operator account. It receives actual paired measurements, not model self-scores.

The verifier runs `node scripts/method-evolution.cjs verify` on the signed result.
A separate applier uses `node scripts/method-evolution.cjs apply-shadow` only with
a distinct owner-signed grant, in a clean detached worktree at the frozen parent.
There is no production command. Retain the result even when no candidate wins.

For an owner-reviewed kernel correction, use
`node scripts/method-evolution.cjs apply-amendment` with the exact content-addressed
amendment, signed grant and replacement bytes. A grant alone is insufficient.
Never generate production keys, provision an anchor or relax a gate as part of
a candidate run. Unprovisioned means proposal-only, not "assume approval".

## Required verification

From the monorepo root, run the contract and negative tests before accepting an
implementation change, then test the committed distribution's behavior:

```sh
node --test packages/method/nomark_v2/code/scripts/__tests__/method-evolution-*.test.cjs
node --test packages/method/packages/method-init/scripts/__tests__/method-evolution-parity.test.cjs
node packages/method/packages/method-init/scripts/build-reuse-closure.cjs --check
```

Retain command output and the exact tested commit. These commands verify the
implementation, not live-agent improvement, protected-corpus secrecy or
production approval. Installed consumers without the source test tree must use
the published release's exact-commit evidence; do not invent a local test pass.
