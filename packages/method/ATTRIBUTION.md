# Attribution

This file records the third-party material bundled in the `nomark-method` plugin
under a cleared, redistribution-permitting license. It is the human-readable
counterpart to `provenance.json` (the machine-checkable gate) and to `NOTICE`
(the operative Apache-2.0 §4(d) file that redistributors must carry forward —
where the two overlap, `NOTICE` is authoritative). A skill may only be
classified `third-party-cleared` when its upstream license permits redistribution
**and** it is recorded here with an evidence trail.

Provenance policy (PRD Clarification C4): where a bundled component's provenance
cannot be positively established, the default disposition is **EXCLUDE** from the
sellable bundle. Integration markers (a CHARTER/`.nomark` reference injected into a
skill) prove integration, not authorship — a derived skill is `third-party-cleared`
(verified upstream license + an entry here) or `excluded`, never `nomark`. The build
refuses to ship any `unclassified` skill and any lifecycle-manifest routing target
that does not resolve to a shipped or waived skill.

## Cleared third-party material

### Lifecycle validators — MIT and BSD-3-Clause

`scripts/lib/vendor/validators.cjs` bundles these packages unmodified apart from
bundling and minification. Their full licence texts are in the header of that file.

- ajv@8.20.0 (MIT)
- fast-deep-equal@3.1.3 (MIT)
- fast-uri@3.1.7 (BSD-3-Clause)
- json-schema-traverse@1.0.0 (MIT)
- require-from-string@2.0.2 (MIT)
- js-yaml@4.3.2 (MIT)

### `mattpocock/skills` — MIT (Copyright (c) 2026 Matt Pocock)

- **Upstream:** https://github.com/mattpocock/skills — raw `LICENSE` fetched 2026-07-14, MIT.
- **License compatibility:** MIT permits redistribution + relicensing with attribution; compatible with the plugin's Apache-2.0 bundle.
- **Derived skills** (each SKILL.md carries an explicit `Adapted from` / `Folds in mattpocock/skills <path> — rewritten for NOMARK governance` marker):
  `brainstorming` (productivity/grill-me + engineering/grill-with-docs), `caveman` (productivity/caveman),
  `git-guardrails` (misc/git-guardrails-claude-code), `improve-codebase-architecture` (engineering/improve-codebase-architecture),
  `migrate-to-shoehorn` (misc/migrate-to-shoehorn), `plan_feature` (engineering/to-prd), `prototype` (engineering/prototype),
  `relay` (productivity/handoff), `scaffold-exercises` (misc/scaffold-exercises), `setup-engineering-skills` (engineering/setup-matt-pocock-skills),
  `setup-pre-commit` (misc/setup-pre-commit), `skill-create` (productivity/write-a-skill), `systematic-debugging` (engineering/diagnose),
  `tdd` (engineering/tdd), `to-issues` (engineering/to-issues), `triage` (engineering/triage), `wayfinder` (engineering/wayfinder), `zoom-out` (engineering/zoom-out).
- **Nature of derivation:** the NOMARK-governance rewrite is layered on top; the upstream skill provided the base pattern. Redistributed under MIT with this attribution.

### `DietrichGebert/ponytail` — MIT (Copyright (c) 2026 DietrichGebert)

- **Upstream:** https://github.com/DietrichGebert/ponytail — raw `LICENSE` fetched 2026-07-14, MIT.
- **Derived skills:** `lazy` ("lazy senior dev"), `lazy-debt` (`ponytail-debt`) — each SKILL.md carries the `Adapted from DietrichGebert/ponytail` marker.

### `thematic-synthesis` — MIT (Copyright (c) 2026 Cookiy AI)

- **Upstream:** [`cookiy-ai/user-research-skill`](https://github.com/cookiy-ai/user-research-skill), MIT.
- **What was derived:** the vendor-neutral five-phase research-synthesis pipeline (`phases/`). NOMARK adaptations (`.nomark/research/` output paths, INS-XXX insight IDs, the `silence-audit` / `hostile-critic` quality lenses, orchestrator `SKILL.md`) are layered on top. No upstream Cookiy platform integration is included.
- **Evidence:** full upstream MIT text vendored in-repo at `.claude/skills/thematic-synthesis/ATTRIBUTION.md`.

### `decision-page` — MIT (Copyright (c) 2026 Cathryn Lavery)

- **Upstream:** [`cathrynlavery/decision-pages`](https://github.com/cathrynlavery/decision-pages), MIT.
- **What was derived:** the workflow pattern only: a plan sent as one diagram plus up to 8 tap-to-answer cards, with the answers copied back as a JSON block. The builder (`scripts/decision-page.cjs`), the review-hash binding, the KITT ledger integration and the skill text are NOMARK's own; no upstream code or prose is included.
- **Evidence:** full upstream MIT text vendored in-repo at `.claude/skills/decision-page/ATTRIBUTION.md`.

## Excluded — verified license incompatible

### `trailofbits/skills` — CC-BY-SA-4.0 (share-alike)

- **Upstream:** https://github.com/trailofbits/skills — license confirmed **CC-BY-SA-4.0** (2026-07-14).
- **Derived skills:** the `owasp-security-*` family (differential-review, fp-check, insecure-defaults, second-opinion, sharp-edges, supply-chain-audit) each carry an `Adapted from Trail of Bits' <name> skill` marker.
- **Disposition:** **EXCLUDED.** CC-BY-SA-4.0 is a copyleft/ShareAlike license. Redistributing derivatives inside the Apache-2.0 commercial bundle would carry a ShareAlike obligation that has not been cleared. This is **not** a simple attribution clearance — it is an owner + counsel decision. Excluded pending that decision.

## Waivers — referenced by a lifecycle manifest, pending owner decision

There are currently **no open waivers**. When a lifecycle manifest routes a stage to an
**excluded** skill, that skill is recorded as a **NEEDS-OWNER-DECISION** waiver in
`provenance.json` so the dangling reference is owner-visible rather than a silent broken
route, resolvable by: clear (find + verify an upstream license, add an entry above),
rewrite (author a clean NOMARK-native replacement), or descope (remove from the manifest
routing).

### Resolved waivers

`inverted-thinking` (routed by `discover`), `git-worktrees` (routed by `plan` and
`ship`), and `receiving-code-review` (routed by `verify`) were bulk-imported skills with
no in-repo authorship trail and no clearable upstream, held as NEEDS-OWNER-DECISION
waivers. Per owner decision **dec-owner-f069-waivers**, all three were resolved by
**rewrite** on **2026-08-07**: each SKILL.md was replaced by a wholly original
NOMARK-authored text, written from the functional requirement alone (skill name,
manifest routing, chain-gate contract) and grounded in NOMARK's own machinery (CHARTER
Article II, the Verification Protocol, `scripts/verify-worktree-isolation.cjs`, the
F-065 allocation CLI, the chains gate-result schema). The prior upstream-derived texts
were never shipped in any bundle, remain permanently excluded from bundles, and are
retained only in git history. The three names are now classified `nomark` in
`provenance.json` (see its `resolved_waivers` record).

## Excluded material (recorded for audit)

Beyond the licensed cases above, the following are **excluded** because no
redistribution-clearing evidence exists in-repo (dec-004 objection #2):

- `emil-design-eng` — encodes Emil Kowalski's named design philosophy (self-attributed to animations.dev); personality-derived, no license.
- `conductor-*` — derived from the external Conductor orchestration tool.
- `business-strategy-*` — generic McKinsey-style strategy-consultant pack.
- `seo-*` and the wshobson/community subagent catalog under `agents/` — no in-repo per-agent license.
- The generic domain skill packs (`cloud-*`, `cicd-*`, `kubernetes-*`, `observability-*`, `data-engineering-*`, `llm-*`, `mlops-*`, `infra-*`, `ops-*`, `quality-*`, `security-*`, `design-*`, `growth-*`, `startup-*`, `feature-*`) and portable design-taste / ideation skills.

The authoritative, per-entry classification with evidence lines lives in
[`provenance.json`](./provenance.json).
