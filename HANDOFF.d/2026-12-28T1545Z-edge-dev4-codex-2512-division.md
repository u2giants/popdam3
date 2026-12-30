---
summary: "PopDAM #2512: owner decision, verified rebuild prerequisite, and division rollout evidence still due."
kind: ops
status: open
read-when: Continuing the PopDAM division rollout or the artwork review of the 15 exception groups.
---

# PopDAM division closeout for the performance coordinator

## 0. Business decisions

- Settled December 27: Albert approved the division change in the original task chat. He required saving the existing values first, preserving the exceptions, waiting for the second successful rebuild night, and measuring zero writes on a second full comparison. Do not re-ask. The approved decision is in the private work record pointed to in section 8.
- One separate decision still needs Albert: whether to treat seven potential PopDAM tag errors separately from eight basketball-related designs needing a rights check. Recommend the targeted review. Waiting leaves all 15 held. Check the private Questions for Albert page for an existing question before using the prepared draft. This question does not block the division rollout while those items remain held.

## 1. Application

[PopDAM](https://dam.designflow.app) is POP's artwork library. Style Groups show item details supplied by files and the nightly rebuild. ColdLion supplies the authoritative item division under [the division rules](https://github.com/popcre/shared-db/blob/main/docs/business-rules/merchandise-and-product-taxonomy.md#what-each-division-produces).

## 2. Scope

This session inspected the 15 held Style Groups, refreshed the owner question and prepared the rollback evidence. [PopDAM issue 2512](https://github.com/u2giants/popdam3/issues/2512) is the operational record. The [performance coordinator's handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1741Z-al8960ofc-claude-close-nested-performance.md) owns release and closure.

## 3. Verified state

- [The second rebuild proof passed](https://github.com/popcre/shared-db/issues/8411#issuecomment-8142786807). The December 28 rebuild checked 69,009 files and made 30 writes. None moved away from ColdLion. This satisfies the owner's prerequisite. The later [shared-db migration](https://github.com/popcre/shared-db/pull/8616) has a separate proof owner and acceptance test on [shared-db issue 8411](https://github.com/popcre/shared-db/issues/8411).
- The division setting was still off on December 28, with 122 exception entries. [Issue 2512 live evidence](https://github.com/u2giants/popdam3/issues/2512#issuecomment-8142786711) reports zero division writes with the setting off. A fresh read during wrap-up independently confirmed the setting and exception count. The rollout was never started by this chat.
- The verified December 27 baseline contains 167,282 active files, 11,753 Style Groups, the entire setting and the forecast with checksums. It is historical and must be replaced with a fresh pre-switch capture. The owner-question estimate was 4,305 different plus 1,013 blank Style Groups, excluding exceptions. Those are group counts, distinct from the actual file-write forecast.
- Ninety-six previews across all 15 groups were inspected. Seven show no visible tie to the displayed Licensor label, seven depict basketball players, and one credits a player for a quote. The pictures do not establish rights. The artwork question is drafted privately. This session did not edit the Questions page.
- This session changed no application code or production data. There is no application commit or deployment from it.

## 4. Attempts to avoid repeating

The all-in-one query joining every candidate group to its own files hit the read-only statement timeout. The narrower group estimate and a separate file-level snapshot and forecast succeeded. A proposed follow-up automation was withheld before creation by automatic approval with reason destination-not-approved. Nothing was scheduled by this session and the rejected action was not sent by another route.

## 5. Findings

The [PopDAM comparison](https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/admin-handlers/metadata-handlers.ts) considers numbered active files with exactly one eligible current ColdLion row. A string exception holds the entire item and a division exception holds that field. Unnumbered fallback files do not receive division. Ordinary file intake has a separate rule and may move a held item independently, so attribution matters when comparing before and after. The [worker](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/late-licensing.ts) checks that it is outside the night window, that the scan is idle, and that no other worker job is active before each page. The existing comparison can pause between pages. A completed turn is required as evidence.

## 6. Successor steps

1. Read the [second-night proof](https://github.com/popcre/shared-db/issues/8411#issuecomment-8142786807), recheck the latest [issue 2512](https://github.com/u2giants/popdam3/issues/2512) and coordinate release timing and active jobs on [issue 2053](https://github.com/u2giants/popdam3/issues/2053). Proceed only when ownership and a quiet window are clear.
2. Follow [child handoff step 6](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1729Z-al8960ofc-claude-8411-rebuild-proof.md#6-exact-next-steps) for the pre-switch capture and comparison proof. Check current production scope and save the values of all active files and Style Groups, the complete current setting and exception list, and a count of eligible and held differences. Verify unique IDs, row counts and digests. Keep the fresh rollback evidence private.
3. Follow the approved application procedure in step 6 only after the prerequisites pass. Verify the saved exception list exactly matches before and after. The [settings route](https://github.com/u2giants/popdam3/blob/main/supabase/functions/admin-api/index.ts) accepts the prior update timestamp for a stale-save check. Leave closure with the coordinator.
4. Capture two completed full comparison runs and compare against the fresh baseline. Verify all eligible current-item files match ColdLion, no held division was changed by this job, no unrelated write is attributed to it, and the second full comparison reports zero writes. If a scan changes records during proof, account for it separately. Record live proof on the existing issue. The artwork review is a separate owner question and should be routed only once.

## 7. Constraints

Keep the Questions page untouched unless separately authorized. Preserve all exception entries. Never enable during midnight to 5:00 AM EST, a scan or a paid job. Do not borrow a proof night. No direct production SQL writes, manual restarts to force a second run, public row data, or duplicate prompts. The coordinator retains release turns and closure.

## 8. Access and private evidence

Use the read-only access and company AI Dropbox folder documented under [Access and environment](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1729Z-al8960ofc-claude-8411-rebuild-proof.md#8-access-and-environment). In that folder, look for the issue 2512 division owner decision, the division question, the 15 Style Groups question draft and the timestamped division baseline. No credentials or item records are in this handoff.

## 9. Open risks

The post-switch runs remain unproven. The second good rebuild night and the second full division comparison are different checks. Intake and the worker can overlap if a run pauses. Independent live proof of the new unknown-item intake behavior remains with issue 2512's owner. Never treat the earlier baseline, an estimate or the separate rebuild migration as rollout acceptance.
