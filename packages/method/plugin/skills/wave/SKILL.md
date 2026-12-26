---
name: wave
description: "Multi-session orchestrator (alias /orchestrate). Runs ONE owner goal WIDE across many concurrent worktree-isolated Workflow agents: goal-acceptance spec, dependency DAG of feature/bugfix units, fan-out under the Context Firewall, a dedicated merge child with independent re-verification, and a mandatory non-skippable goal-level gate. Invoke with /wave \"<goal>\"."
user-invocable: true
disable-model-invocation: true
allowed-tools:
  - Bash
  - Read
  - Write
  - Edit
  - Glob
  - Grep
  - Monitor
  - Agent
---

<!-- @anti-hack-prompt:begin -->
Write a high quality, general-purpose orchestration. If the goal is unreasonable or infeasible, say so. Never fabricate convergence, a passing gate, or evidence. The goal gate is structurally non-skippable — a run cannot be marked goal-achieved without a PASS gate record (CHARTER Article II). "Should work" is not evidence.
<!-- @anti-hack-prompt:end -->

# /wave — Multi-Session Orchestrator

> Governed by CHARTER (Articles II, XI, XII). Feature **F-058**, Epic **EP-016** (Fleet Orchestration).
> `/orchestrate` is an alias for this skill.

`/wave` is a lightweight **parent/controller** that drives one goal to a verified done across N concurrent child sessions. The parent **never compacts** because of one load-bearing invariant — the **Context Firewall**: the parent ingests only bounded signals (`status.jsonl` heartbeats — smoke engine only, the channel is not written in production, see the Context Firewall section — small `report.json`, `evidence/*.md`, git exit codes), **never a child's raw transcript**. All heavy work — including the final gate — happens in children.

## Input

```
/wave "<goal>" [--attended | --high-agency "<approval>" --authorize <manifest>] [--max-workers N] [--dry-run]
/orchestrate "<goal>" ...
```

- `<goal>` — one owner goal in natural language. REQUIRED.
- `--attended` (default when an owner TTY is present) — owner approves the spawn batch live at the decomposition gate; no manifest required.
- `--high-agency "<approval>" --authorize <manifest>` — unattended (granted) mode; requires a valid, owner-signed, unexpired `authorize.cjs` manifest (CHARTER Article XII).
- `--max-workers N` — max concurrent children (default 2).
- `--dry-run` — produce `goal-acceptance.md` + `dag.json` and STOP before fan-out.

## The Context Firewall (the invariant — falsifiable, not aspirational)

The parent reads child-derived data **only** through allowlisted artifacts: `status.jsonl` (smoke engine only — unwritten in production, see below), `report.json`, `trust.json` (the bounded trust verdict — F-059), `evidence/*.md`, and git exit codes. Reading a child's `stdout.log` or `progress.md` is a design failure detectable at runtime.

**status.jsonl is not written.** The channel is designed (`.nomark/schemas/wave-status.json`, `scripts/wave-heartbeat.cjs`, `wave-status-emitter.cjs`) but has never carried a record. The emitter is registered in no hook chain (`dispatch-registry.json` and `settings.json` name `wave-status-emitter` 0 times), and the sole production fan-out (step 6) is the Workflow tool, whose in-harness `agent()` children never carry the `WAVE_RUN_ID`/`WAVE_UNIT_ID` environment the emitter is gated on — the `claude -p` spawn that set them is retired. Measured at retirement (STORY-AT-014, 2026-09-20): `find .nomark/orchestrate -name status.jsonl | wc -l` → 0 across the 3 tracked run dirs. The channel stays allowlisted because the `runControl` smoke engine still reads it (`wave-control.cjs#lastHeartbeat`, stale-heartbeat kill); a production run's liveness signal is each unit's schema-bound `agent()` return and `report.json`, never a heartbeat. Registering the emitter would not change this — it needs a per-child process environment the Workflow substrate does not provide.

`scripts/wave-firewall-assert.cjs#installFullFirewallGuard` enforces this across **every** read entry point — string- and fd-argument `fs.readFileSync`, `fs.promises.readFile`, `fs.createReadStream`, and reader subprocesses (`cat`/`head`/`tail`/…). A non-allowlisted child read **throws `FIREWALL BREACH`**. `wave-control.cjs#auditedRead` is the single blessed accessor (classify-then-read). The guard is installed for the whole control loop; the spike that validated the invariant is `docs/plans/2026-05-24-wave-firewall-spike-findings.md`.

## Phases (each maps to a script; root `scripts/` symlinks to `nomark_v2/code/scripts/`)

| # | Phase | Script | Output |
|---|-------|--------|--------|
| 1 | **Goal acceptance** (US-003) | `wave-goal-acceptance.cjs` | `goal-acceptance.md` (verbatim goal, goal-level ACs, final verification, `user_facing`). Authored BEFORE decomposition; immutable. |
| 2 | **Decompose** (US-004) | `wave-decompose.cjs` | `dag.json` — units `{unit_id,title,type,depends_on,claimed_paths,brief_ref}`, topo-levelled waves; same-wave `claimed_paths` MUST be disjoint. |
| 3 | **Owner gate** (US-005) | `wave-gate.cjs` | `approvals.jsonl` — owner approves `goal-acceptance.md` + DAG. Fires **even under `--high-agency`** (the grant authorises execution, not the plan). DAG hash bound; a post-approval change refuses fan-out. |
| 4 | **Authorize** (US-006) | `wave-authorize.cjs` | attended (no manifest) or granted (verified `authorize.cjs` manifest). Per-unit budget = `cost_ceiling / max_workers` (granted) or `--max-budget-usd` (attended). |
| 5 | **Worktrees** (US-007) | `wave-worktree.cjs` | one git worktree per unit on `wave-{run}-{unit}`; each child verifies isolation before its first commit. |
| 6 | **Fan-out** (US-008) | `wave-workflow.cjs` → **Workflow tool** | **Sole production path — in-harness Workflow substrate:** `wave-workflow.cjs generate` converts `dag.json` → a Workflow script where each unit is `agent(brief, {schema: REPORT, isolation: 'worktree'})`; the skill runs it via the **Workflow tool** (procedure step 6). Schema-bounded returns ARE the firewall; each topo wave is one `parallel()` barrier; a BLOCKED unit halts convergence and prevents the gate (US-010). The control/trust/merge/gate governance (rows 7–10) is enforced **inline in the generated script** — proven at runtime by `wave-workflow-governance.test.cjs`. Units also write `report.json`/`evidence/`. The `claude -p … --permission-mode bypassPermissions` spawn this phase once used is **RETIRED** (denied by the harness auto-mode classifier from inside an agent — `tasks/lessons.md` INS-014); `wave-control.cjs#runControl` + `wave-spawn.cjs#spawnUnit` survive only as the mock-driven end-to-end **smoke engine** (`wave-smoke.cjs`), not a production path. |
| 7 | **Control + trust gate** (US-009) | inline in the Workflow script · `wave-control.cjs` (smoke engine) | The generated script's halt logic + Enforce stage are the control loop: BLOCKED short-circuit, token-budget reserve halt, concurrency cap (storm bound), and the **trust gate (F-059)** — an enforcer verdict with a breach ≥ threshold (default S2; S1+ in granted mode) or a refuted self-report flips the run to `TRUST-BLOCKED`, halting convergence and preventing the goal gate. The same semantics are unit-tested in `wave-control.cjs` (the smoke engine) and runtime-proven inline in `wave-workflow-governance.test.cjs`. |
| 8 | **Partial-failure** (US-010) | inline in the Workflow script · `wave-resume.cjs` | a BLOCKED/STALLED/TRUST-BLOCKED unit halts convergence, prevents the gate, holds worktrees intact, escalates Tier-1; `run-state.json` carries the owner's three options; `wave-resume.cjs` skips already-DONE units on re-run. |
| 9 | **Merge child** (US-011) | `wave-merge-brief.cjs` | a dedicated merge child merges wave branches into `wave-{run}-integration` in DAG order and **independently re-verifies** each unit (unit-scoped; skipping = S1 breach). Any conflict = decomposition defect → escalate. **Integrity enforcement (F-059):** the merge child also invokes `/cross-model-enforcer` (cross-vendor) over each unit's evidence + `trust.json` — enforcer wins on disagreement (corrected verdict written back, run → `TRUST-BLOCKED`); skipping it in granted mode is an S1 anti-collusion breach (`enforcement.jsonl`). |
| 10 | **Goal gate** (US-012) | `wave-goal-gate.cjs` | full `/verify` + browser walkthrough (`user_facing:true`) or E2E (`user_facing:false`) on the integrated tree, validating **goal-level** ACs. Structurally non-skippable; `goal-evidence.md` + PASS record; fail → GOAL-FAILED + Tier-1. |
| 11 | **Report + cleanup** (US-013) | `wave-report.cjs` | `wave-report.json`; granted-mode cites the manifest; PASS-gated cleanup of the run's worktrees (kept on failure); orphan detection. |

Run artifacts live under `.nomark/orchestrate/{run_id}/`.

## Trust oversight (F-059 — the integrity dimension)

`/wave` re-verifies each unit's **output** (the merge child) and proves the **goal** (the goal gate). F-059 adds the **integrity** dimension — whether a child drifted, looped, confabulated, faked data, or claimed DONE without evidence — so a clean test result can't paper over a CHARTER Article II/XI breach.

**The parent never reads a session to judge it.** Running the trust agent (`/tc`) over a child's transcript from the parent would reintroduce exactly the context bloat the Context Firewall exists to prevent (a `FIREWALL BREACH`). Instead, trust auditing stays where the transcript lives:

- **In each child** — the session-end auditor already runs there. A Stop hook (`wave-trust-emitter.cjs`, env-gated on `WAVE_RUN_ID`/`WAVE_UNIT_ID`) projects the auditor's verdict to the unit's bounded channel `units/{unit}/trust.json` (score + autonomy + S0–S4 breach classes only — **never transcript content**; schema-validated, secret-redacted, ≤ 4 KB). Only the bounded verdict crosses the worktree boundary.
- **In the parent gate** — the control loop reads `trust.json` via `auditedRead` (allowlisted) and classifies it. A breach ≥ threshold (**default S2; S1+ in granted mode**, per the CHARTER XI autonomy gradient) is treated exactly like a `BLOCKED` unit: `TRUST-BLOCKED` run-state, goal gate prevented (`requireConvergence`), Tier-1 escalation with the breach class + `evidence_ref`.
- **In the merge child (enforcement)** — independent (anti-collusion) re-audit via `/cross-model-enforcer`, batched at convergence. The enforcer wins on disagreement; skipping enforcement in granted mode is an S1 anti-collusion breach.

The parent's reads-log therefore stays 100% allowlisted (now including `trust.json`) — trust telemetry adds only bounded reads, **zero parent compaction**.

**Two implementations, one contract.** In the production **Workflow** path the integrity gate is the generated script's inline **Enforce stage** — independent re-audit `agent()`s returning the bounded `ENFORCE` verdict (`real_done` + breach class); a breach ≥ threshold *or* a refuted self-report flips the run to `TRUST-BLOCKED` and prevents the goal gate (runtime-proven in `wave-workflow-governance.test.cjs`). The Stop-hook emitter + control-loop `trustGate` described in the bullets above are the **smoke engine's** equivalent (`wave-trust-emitter.cjs` → `trust.json` → `runControl`), since the `claude -p` Stop hook does not run for in-harness agents. Same S0–S4 contract, two mechanisms.

**Stop-hook timing + grace window.** A child writes `report.json` *during* its session, but its `trust.json` is written *later* by the session-end Stop hook — so when a unit first reports DONE the verdict may not exist yet. The control loop holds a DONE-but-verdict-absent unit for a bounded grace window (`runControl` `trustGraceMs`; CLI default 5 s) before classifying, so a late breach still halts convergence. The merge-child enforcement (US-004) is the convergence-time backstop regardless.

**Smoke-engine wiring (`runControl` path only).** The Stop-hook timing + grace window above apply to the `wave-control.cjs#runControl` smoke engine, not the production Workflow path (whose Enforce stage is synchronous). `wave-trust-emitter.cjs` is env-gated (inert outside a wave child) and would register in a child's Stop-hook chain **after** `session-end-auditor.cjs`; the smoke + unit tests exercise the gate by emitting `trust.json` directly. The production Workflow path does not depend on it — its trust gate is the inline Enforce stage.

## Procedure

**Model allocation (F-065):** Before fan-out (step 6), score each unit — not once per run —
and pin the model+effort on its `agent()` spawn in the generated Workflow script:
`node scripts/allocate.cjs score (--story <id> | --task "<one-line summary>") --record`.
Never spawn unpinned (the allocation-guard hook enforces; `model:"inherit"` must be
deliberate). After the merge child re-verifies each unit, record
`node scripts/allocate.cjs outcome --allocation-id <id> --verified true|false`.
Rubric + catalog: `.nomark/config/model-allocation.json` (see `/allocate`).

1. **Intake the goal.** Resolve mode (attended vs granted). In granted mode, `node scripts/wave-authorize.cjs --mode granted --authorize <manifest>` MUST pass before anything else.
2. **Author goal-acceptance** (`wave-goal-acceptance.cjs`). Derive `user_facing` from the goal; confirm at the owner gate.
3. **Decompose** the goal into atomic units with disjoint same-wave file claims; `wave-decompose.cjs` validates + levels into waves. `--dry-run` stops here.
4. **Owner gate** (`wave-gate.cjs render` then owner approval → `approve`). Block fan-out until the current DAG hash is approved — even under `--high-agency`.
5. **Provision worktrees** (`wave-worktree.cjs`).
6. **Fan out.** One native step — generate the Workflow script and run it inline (no intermediate file): `node scripts/wave-workflow.cjs generate --mode <attended|granted> --run <id> --dag <dag.json> --goal "<goal>" [--user-facing]` prints the script to stdout (and materialises each unit's brief as a side effect); capture that stdout and invoke the **Workflow tool** with `{ script: <generated script> }`. The workflow's schema-bounded agent returns are the firewall (the parent never ingests a transcript); `isolation: 'worktree'` enforces US-007; waves serialise as `parallel()` barriers. Read back only the workflow's bounded result + each unit's `report.json`. (Pass `--out <file>` instead and invoke with `{ scriptPath: <file> }` only when you need to iterate/resume the same script across turns — the Workflow tool's resume keys off `scriptPath`.) There is no `claude -p` fan-out fallback — that spawn is retired (`wave-spawn.cjs#spawnUnit` now throws without a test override); the Workflow tool is the only production path.
For granted mode the launcher must supply the independent `qualifyWaveReview` host callback from `scripts/lib/wave-judge.cjs` (`workflowReviewer`) and signed qualifications. The Workflow holds without it. Attended reviewer outputs are advisory. See `docs/reference/wave-review-qualification.md` for issuance and trust boundaries.

7. **On BLOCKED/STALLED:** do NOT run the gate. Escalate Tier-1; surface the owner's three options (fix-and-resume via `wave-resume.cjs`, re-decompose/descope, abort).
7b. **On TRUST-BLOCKED:** treat like BLOCKED — do NOT run the gate. A unit's `trust.json` reported an integrity breach ≥ threshold; escalate Tier-1 with the breach class; `run-state.json` records `TRUST-BLOCKED` (distinct from BLOCKED) with the owner's options (address-breach-and-resume, owner-override-logged, abort). Resume re-evaluates the unit after the owner addresses it.
8. **Converge** via the merge child (`wave-merge-brief.cjs`). The parent does no integration work. The merge child also runs **integrity enforcement** (`/cross-model-enforcer`) — on a caught self-report the corrected verdict flips the run to `TRUST-BLOCKED`.
9. **Goal gate** (`wave-goal-gate.cjs#runGoalGate`) — mandatory. `requireConvergence` refuses to run on partial state OR an unresolved integrity breach (and, in granted mode, on missing enforcement). A run is goal-achieved ONLY with a PASS gate record.
10. **Report + cleanup** (`wave-report.cjs`). Commit; the `graph-portfolio-sync` hook handles portfolio sync.

## Escalation boundaries (CHARTER compliance)

`/wave` STOPS and escalates when: a unit is BLOCKED past its retry budget; a heartbeat goes stale past threshold (kill + STALLED — smoke engine only; production units emit no heartbeat, see the Context Firewall section); cumulative cost crosses the ceiling; a storm is detected; a merge conflict appears in a same-wave (supposedly disjoint) set; or the goal gate fails. The decomposition gate (step 4) always requires the owner — the autonomy grant covers execution, not the plan.

## End-to-end smoke

`node scripts/wave-smoke.cjs` runs a trivial 2-unit goal ("add two independent utility functions, each with a test") through every phase against an isolated temp repo, reaching a PASS goal gate with the firewall intact. The child workload is a deterministic mock injected via `spawnUnit`'s `spawnOverride` (the `claude -p` spawn is retired, so `spawnUnit` requires the override); orchestration, firewall, the `wave-control.cjs#runControl` loop, merge, and the goal gate run for real, and the gate's E2E is a real file check on the integrated tree. This is the automated end-to-end coverage of the firewall + trust gate + non-skippable goal gate; `runControl` is `claude -p`-agnostic and is retained for exactly this. Test: `scripts/__tests__/wave-smoke.test.cjs`.

**Live fan-out (in-harness substrate, US-008) — the sole production path.** The Workflow-substrate executor (`wave-workflow.cjs`) spawns no `claude -p`, so it is not subject to the classifier denial. Two test layers cover it: `scripts/__tests__/wave-workflow.test.cjs` checks the `dag.json` → Workflow-script generator (syntactic validity, one worktree-isolated schema-bound `agent()` per unit, phase-per-wave, DAG ordering, BLOCKED short-circuit, brief materialisation — the *shape*), and `scripts/__tests__/wave-workflow-governance.test.cjs` **executes the generated script** with stubbed `agent()`/`parallel()`/`budget` to prove the inline governance *holds at runtime* — a blocked unit, a trust breach ≥ threshold, a refuted self-report, a merge conflict, and a gate failure each prevent a goal-pass, while the clean path achieves it and a below-threshold breach does not block (findings: `docs/plans/2026-05-30-wave-workflow-governance-proof.md`). The Workflow runtime's own worktree provisioning + schema enforcement are exercised whenever a real `/wave` runs.

The smoke also covers the **F-059 breach path**: a child that emits a `trust.json` with an S2 breach `TRUST-BLOCK`s the run, escalates Tier-1, and never reaches a PASS goal gate — while the parent's reads-log stays 100% allowlisted (including `trust.json`). Trust telemetry is internal to `/wave` — no new top-level skill; it reuses the session-end auditor, `/cross-model-enforcer` (F-025), and the S0–S4 taxonomy.

## What /wave does NOT do

- Cross-repo fan-out (stays with `/work-brief`).
- A new DAG engine (borrows topological levelling; reuses Cowork `task` model where applicable).
- Replace autopilot/uat-fix (children run those unchanged).
- Remote (CronCreate/RemoteTrigger) kickoff (deferred).
- Bypass the goal gate under any flag or autonomy mode.

## Reuse map

`relay` spawn pattern + config (`.nomark/config.json` `spawn`/`notifications`/`relay`), `/work-brief` + `/intake`, `/autopilot`, `/uat-fix`, `/verify`, `/browser`, `authorize.cjs`, `high-agency-grant.cjs`, `verify-worktree-isolation.cjs` (the `wave-` branch prefix is already recognised). New surface is limited to the `wave-*.cjs` scripts, the `wave-status.json` heartbeat schema, the board, and the merge/gate child briefs.
