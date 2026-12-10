---
summary: "Return consistent PDF sampling progress from Windows and the NAS without losing platform-specific errors."
kind: plan
status: open
read-when: "implementing cleanup 12 on pdf sampling on both agents"
---

# 12. PDF sampling on both agents

[Tracking issue](https://github.com/u2giants/popdam3/issues/1200) · [Handoff and all twenty plans](../../HANDOFF.d/2026-11-19T1750Z-edge-dev3-codex-cleanup-plans.md)

## STATUS

| Step | State on 2026-11-19 | Evidence to record |
|---|---|---|
| 1. Establish current behavior | ✅ established | Before/after comparison on current main. Bridge includes skip reason in progress while Windows reports it on the result only. |
| 2. Make the scoped change | ✅ implemented | Six platform replays matched progress ordering, 25-item reporting, skip details and final-submit failure. Bridge 95 and Windows 171 tests and builds passed; native launcher check requires Windows. |
| 3. Verify and land | ✅ merged | [#1218](https://github.com/u2giants/popdam3/pull/1218) at `afc06d55`. Implementation checks passed. |
| 4. Accept in use | ✅ verified on both agents | Windows: on December 9, 2026 (12:42–12:43 PM EST) the released Windows agent (`0.17.4.249`, `f3453d7`) sampled three synthetic fixture PDFs through the public targeted action. Progress arrived in order (starting → per-file step → done), with the text PDF extracted (687 characters, 2 pages), the 110 MB PDF skipped (`skipped`, skip reason on the result only, as before the change), and a missing file failed with the native Windows error (`ENOENT … stat 'Z:\…'`). An unreadable PDF returns `failed` with no error text, unchanged from the pre-#1218 code. The fixture was then fully removed. NAS: on December 10, 2026, with owner approval, the render policy was set to `fallback_only` from 5:50:09 to 5:50:52 PM EST. It was then restored exactly to `mode: primary`, with every other field unchanged and the restore verified. The NAS bridge (`synology-bridge-1`, `1.17.14`, `f3453d7`) claimed the same three-PDF fixture. Progress arrived in order with per-file results. The text PDF was extracted (687 characters, 2 pages, `pdf_text`), the 105 MB PDF was skipped with the reason `File too large (105.0 MB > 100 MB limit)`, and the unreadable PDF returned `failed`, the same as on Windows. The final count was 3. The fixture was then fully removed. See the [tracking issue](https://github.com/u2giants/popdam3/issues/1200) for receipts. |

Albert authorized this item as part of the November 19 portfolio. Release and live proof are tracked on #1200.

Review follow-up: #1221 (fingerprint hardening and Helper import guard) → [issue-1221-check-in-fingerprint-hardening.md](issue-1221-check-in-fingerprint-hardening.md).

## 1. Ultimate goal

Return consistent PDF sampling progress from Windows and the NAS without losing platform-specific errors. If a step conflicts with this goal, the goal wins — stop and flag it.

## 2. Application

PopDAM manages licensed artwork, and PopSG serves licensor style guides. Designers and administrators use these systems to find, review and maintain production art. This plan touches Synology NAS bridge, Windows render agent. The source is [u2giants/popdam3](https://github.com/u2giants/popdam3), release branch main.

## 3. Trigger

The November 19 source audit ranked this item medium impact. Reproduce the finding by inspecting the definitions and callers in §5 at [the audited revision](https://github.com/u2giants/popdam3/tree/0009728fd16fd8f79dcc9b24a557efd58f904997). This was a source comparison. Production failure frequency was never established.

## 4. Scope

Change only the responsibilities, callers and packaging required by §5–6. Exclude other numbered cleanups, shared database structures, model selection, permissions policy, unrelated formatting, and production data repair.

## 5. Current state and source evidence

`apps/bridge-agent/src/pdf-text-sampler.ts:332` and `apps/windows-agent/src/pdf-text-sampler.ts:314` duplicate the ordered batch loop, progress updates, failure collection and final submission. Extract `runPdfSampleBatch(assets,{process,progress,complete,describeResult})` into agent-common. Keep native rendering, containment, lease handling and platform-specific failure descriptions local. Test mixed results, report truncation, sequential ordering, skipped reasons and final-submit failure on both agents.

The cited application files were unchanged at planning baseline d097a6a934ae. No implementation or deployment is claimed by this plan. Locate renamed symbols on current main before editing.

## 6. Root cause and target design

Add runPdfSampleBatch to packages/agent-common/src. Use injected process, progress, complete and describeResult operations. Ship through the existing agent-common sync.

## 7. Rejected approach

Do not unify or remove behavior based only on matching text. In this item, the specific boundaries and exceptions in §5 would be lost. The alternative considered was leaving the implementations untouched; that retains the maintenance burden described there. No implementation was attempted in planning.

## 8. Decisions

Locked on November 19, 2026: preserve the observable outcomes in §5 and §10, including existing errors and compatibility behavior. Open to the lead: exact internal filenames or dependency injection if current packaging requires them. Choose the smallest change passing all named cases. Any intentional behavior change is a separate decision.

## 9. Ordered implementation

1. **Lead-only — establishes the contract.** In a current-main worktree, trace the §5 entry points and packaging from `apps/bridge-agent/src/pdf-text-sampler.ts`. Record current outcomes for §10 and compare current source against the cited revision. Gate: every consumer and baseline case is accounted for on the tracking issue. If already delivered, verify the installed result before retiring this proposal.
2. **Lead-only — owns the behavior change risk.** After step 1 implement §6 at the named §5 callers. Add runPdfSampleBatch to packages/agent-common/src. Use injected process, progress, complete and describeResult operations. Ship through the existing agent-common sync. Gate: the same test inputs give the §10 outputs before and after. Inspect the diff for any surface outside §4.
3. **Helper-ok — repeatable suite and packaging checks.** After step 2 run the §12 commands and named §10 fixtures against the modified callers. Return finished results or the failing test and exact error. Stop and ask the lead if any baseline differs, a case skips, or an affected build lacks a test runner. The lead inspects the complete diff and repeats decisive tests, then commits, pushes and lands through the repo queue.
4. **Lead-only — live acceptance and rollback decisions.** After landing, verify publish-bridge-agent release with package version bump and installed bridge build_sha after requested update; publish-windows-agent release and installed Windows build_sha. Run a controlled mixed PDF sample on both installed agents. Compare order, progress, final counts and native failure text. Gate: record both revision and observed result, update this STATUS table, then close only this item's checklist entry.

## 10. Required tests and adversarial cases

Add named parameterized cases to the closest existing test suite for the §5 production entry points. Use controlled fixtures and record the exact pre-change values where the assertion calls for parity. Each row is an observable acceptance test.

| Input or hostile condition | Required observation | Proposed test name |
|---|---|---|
| unreadable PDF | keeps native error | pdf-sampling-on-both-agents_case_1 |
| path outside allowed roots | still enforces containment | pdf-sampling-on-both-agents_case_2 |
| mixed success/skip/failure | preserves order and report caps | pdf-sampling-on-both-agents_case_3 |
| final submit failure | propagates original failure | pdf-sampling-on-both-agents_case_4 |

## 11. Constraints

Use an isolated worktree and the repository task gates, then a reviewed diff and normal PR. Preserve old callers and persisted records. No app-side migration, bypass, suppressed error, or direct server edit. UI changes require visual proof on the affected screens. Keep live-proof evidence on the same issue.

## 12. Access and environment

Read AGENTS.md and use docs/INDEX.md to locate the component and deployment instructions. GitHub access was verified for planning. Release, test-account and runtime access must be checked on the execution host. Use existing authorized test identities via the documented 1Password references in the vibe_coding vault. Fixtures need no production secrets. Do not include credential values in evidence.

- Synology NAS bridge. From the repository root in a separate shell: cd apps/bridge-agent && npm ci && npm test && npm run build.
- Windows render agent. From the repository root in a separate shell: cd apps/windows-agent && npm ci && npm test && npm run build.

## 13. Done, risks and rollback

Done requires all four STATUS rows to cite independently checkable evidence, including a merged revision, passing checks, installed revision, and this observation: Run a controlled mixed PDF sample on both installed agents. Compare order, progress, final counts and native failure text. The primary risk is losing one of the distinctions in §5 or §10. On a regression, revert only the owning change through a PR, redeploy the previous verified behavior to every affected consumer and repeat the failed case. Keep `- [ ] live proof` on the same issue while acceptance is outstanding.

## Self-audit

1. Can a fresh session execute this? Sections 5–6 identify the baseline and callers; sections 9–12 name the sequence, tests, environment and observed outputs.
2. Is the reasoning recoverable? Sections 3–8 distinguish the audit evidence, compatibility constraints, rejected approach and the remaining implementation judgment.
3. Can the lead resolve a conflict? Section 1 states the business outcome, section 8 bounds discretion, and section 13 gives acceptance and rollback. Self-audit passed for this scoped plan.

## Lead launch prompt

```text
Execute only approved cleanup 12, PDF sampling on both agents, in u2giants/popdam3. Read AGENTS.md, docs/INDEX.md, this plan’s STATUS and linked handoff. Do step 1 and step 2 yourself. Delegate step 3 verification only. Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model. Follow https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md . Require finished work or a blocker with the exact evidence. The helper makes no design decisions, merges or posts, and stops at the step 3 trigger. Take the work back after 30 minutes stuck. Personally verify the tests and diff, own landing, carry out step 4 and update STATUS and the tracking issue.
```
