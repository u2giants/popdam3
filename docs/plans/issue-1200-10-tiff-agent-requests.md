---
summary: "Keep image-processing requests reliable while making their six operations maintainable together."
kind: plan
status: open
read-when: "implementing cleanup 10 on tiff agent requests"
---

# 10. TIFF agent requests

[Tracking issue](https://github.com/u2giants/popdam3/issues/1200) · [Handoff and all twenty plans](../../HANDOFF.d/2026-11-19T1750Z-edge-dev3-codex-cleanup-plans.md)

## STATUS

| Step | State on 2026-11-19 | Evidence to record |
|---|---|---|
| 1. Establish current behavior | ✅ established | Before/after comparison on current main. Six existing dispatch and authentication paths feed the same handler bodies. |
| 2. Make the scoped change | ✅ implemented | Twelve full mocked before/after routes matched responses and persistence. 54 targeted and 1215 full tests passed with one unrelated opt-in skip; normalized Deno diagnostics match baseline. |
| 3. Verify and land | ✅ merged | [#1220](https://github.com/u2giants/popdam3/pull/1220) at `612da3ee`. Implementation checks passed. |
| 4. Accept in use | ✅ verified | On December 9, 2026 (12:57–12:59 PM EST) one labelled synthetic 12 MB uncompressed TIFF was written to the write NAS (fixture folder `ZZ_QA_1200_FIXTURE_DO_NOT_USE`) and given one queue row exactly as the scan would report it; the whole-share scan itself was not run because it is unbounded. The admin queue action set it to `queued_process`. The registered Windows agent (`d287e3f9`, `0.17.4.249`) claimed it within a second, completed it 5 seconds later (12,000,140 → 28,800 bytes, original removed, modified and created dates unchanged), and then claimed and completed a selected date re-inspection of the same row. The fixture file (on both NAS units), its queue row and the re-inspection request were then removed; the queue is back to zero rows. See the [tracking issue](https://github.com/u2giants/popdam3/issues/1200) for receipts. |

Albert authorized this item as part of the November 19 portfolio. Release and live proof are tracked on #1200.

## 1. Ultimate goal

Keep image-processing requests reliable while making their six operations maintainable together. If a step conflicts with this goal, the goal wins — stop and flag it.

## 2. Application

PopDAM manages licensed artwork, and PopSG serves licensor style guides. Designers and administrators use these systems to find, review and maintain production art. This plan touches Supabase edge functions for the shared Virginia project qsllyeztdwjgirsysgai. The source is [u2giants/popdam3](https://github.com/u2giants/popdam3), release branch main.

## 3. Trigger

The November 19 source audit ranked this item medium impact. Reproduce the finding by inspecting the definitions and callers in §5 at [the audited revision](https://github.com/u2giants/popdam3/tree/0009728fd16fd8f79dcc9b24a557efd58f904997). This was a source comparison. Production failure frequency was never established.

## 4. Scope

Change only the responsibilities, callers and packaging required by §5–6. Exclude other numbered cleanups, shared database structures, model selection, permissions policy, unrelated formatting, and production data repair.

## 5. Current state and source evidence

Six TIFF handlers form one cohesive slice in `supabase/functions/agent-api/index.ts:2791–3093`. Move them together to `_shared/agent-handlers/tiff.ts`, preserving existing signatures such as `handleClaimTiffScan(body,agentId)` and `handleCompleteTiffJob(body)`. Repoint the same six dispatch cases near 5259. Leave authentication and unrelated handlers in place. Verify claim ownership, empty queue, failed report and successful completion with identical status and response bodies.

The cited application files were unchanged at planning baseline d097a6a934ae. No implementation or deployment is claimed by this plan. Locate renamed symbols on current main before editing.

## 6. Root cause and target design

Move six named TIFF handlers together to _shared/agent-handlers/tiff.ts. Pass existing dependencies or import their edge owners. Retain dispatch and authentication in agent-api/index.ts.

## 7. Rejected approach

Do not unify or remove behavior based only on matching text. In this item, the specific boundaries and exceptions in §5 would be lost. The alternative considered was leaving the implementations untouched; that retains the maintenance burden described there. No implementation was attempted in planning.

## 8. Decisions

Locked on November 19, 2026: preserve the observable outcomes in §5 and §10, including existing errors and compatibility behavior. Open to the lead: exact internal filenames or dependency injection if current packaging requires them. Choose the smallest change passing all named cases. Any intentional behavior change is a separate decision.

## 9. Ordered implementation

1. **Lead-only — establishes the contract.** In a current-main worktree, trace the §5 entry points and packaging from `supabase/functions/agent-api/index.ts`. Record current outcomes for §10 and compare current source against the cited revision. Gate: every consumer and baseline case is accounted for on the tracking issue. If already delivered, verify the installed result before retiring this proposal.
2. **Lead-only — owns the behavior change risk.** After step 1 implement §6 at the named §5 callers. Move six named TIFF handlers together to _shared/agent-handlers/tiff.ts. Pass existing dependencies or import their edge owners. Retain dispatch and authentication in agent-api/index.ts. Gate: the same test inputs give the §10 outputs before and after. Inspect the diff for any surface outside §4.
3. **Helper-ok — repeatable suite and packaging checks.** After step 2 run the §12 commands and named §10 fixtures against the modified callers. Return finished results or the failing test and exact error. Stop and ask the lead if any baseline differs, a case skips, or an affected build lacks a test runner. The lead inspects the complete diff and repeats decisive tests, then commits, pushes and lands through the repo queue.
4. **Lead-only — live acceptance and rollback decisions.** After landing, verify deploy-supabase workflow and deployed function version. Observe authenticated TIFF claim and report on the deployed function using a controlled job. Check the original route and completion receipt. Gate: record both revision and observed result, update this STATUS table, then close only this item's checklist entry.

## 10. Required tests and adversarial cases

Add named parameterized cases to the closest existing test suite for the §5 production entry points. Use controlled fixtures and record the exact pre-change values where the assertion calls for parity. Each row is an observable acceptance test.

| Input or hostile condition | Required observation | Proposed test name |
|---|---|---|
| missing authentication | keeps current rejection | tiff-agent-requests_case_1 |
| empty queue | preserves empty payload | tiff-agent-requests_case_2 |
| foreign claim | matches prior ownership filtering | tiff-agent-requests_case_3 |
| failed report or completion | returns same status and body | tiff-agent-requests_case_4 |

## 11. Constraints

Use an isolated worktree and the repository task gates, then a reviewed diff and normal PR. Preserve old callers and persisted records. No app-side migration, bypass, suppressed error, or direct server edit. UI changes require visual proof on the affected screens. Keep live-proof evidence on the same issue.

## 12. Access and environment

Read AGENTS.md and use docs/INDEX.md to locate the component and deployment instructions. GitHub access was verified for planning. Release, test-account and runtime access must be checked on the execution host. Use existing authorized test identities via the documented 1Password references in the vibe_coding vault. Fixtures need no production secrets. Do not include credential values in evidence.

- Supabase edge functions for the shared Virginia project qsllyeztdwjgirsysgai. From the repository root in a separate shell: npm ci && npm test; run deno check on each affected edge entry point and run its matching tests with their declared runner (the canonical ERP tests use Vitest).

## 13. Done, risks and rollback

Done requires all four STATUS rows to cite independently checkable evidence, including a merged revision, passing checks, installed revision, and this observation: Observe authenticated TIFF claim and report on the deployed function using a controlled job. Check the original route and completion receipt. The primary risk is losing one of the distinctions in §5 or §10. On a regression, revert only the owning change through a PR, redeploy the previous verified behavior to every affected consumer and repeat the failed case. Keep `- [ ] live proof` on the same issue while acceptance is outstanding.

## Self-audit

1. Can a fresh session execute this? Sections 5–6 identify the baseline and callers; sections 9–12 name the sequence, tests, environment and observed outputs.
2. Is the reasoning recoverable? Sections 3–8 distinguish the audit evidence, compatibility constraints, rejected approach and the remaining implementation judgment.
3. Can the lead resolve a conflict? Section 1 states the business outcome, section 8 bounds discretion, and section 13 gives acceptance and rollback. Self-audit passed for this scoped plan.

## Lead launch prompt

```text
Execute only approved cleanup 10, TIFF agent requests, in u2giants/popdam3. Read AGENTS.md, docs/INDEX.md, this plan’s STATUS and linked handoff. Do step 1 and step 2 yourself. Delegate step 3 verification only. Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model. Follow https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md . Require finished work or a blocker with the exact evidence. The helper makes no design decisions, merges or posts, and stops at the step 3 trigger. Take the work back after 30 minutes stuck. Personally verify the tests and diff, own landing, carry out step 4 and update STATUS and the tracking issue.
```
