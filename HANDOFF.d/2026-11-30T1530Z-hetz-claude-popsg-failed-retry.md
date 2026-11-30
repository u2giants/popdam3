# Handoff — PopSG failed-picture retry after z.ai cap fix (#1505)

## 1. Goal
Finish re-tagging PopSG style-guide pictures (issue https://github.com/u2giants/popdam3/issues/1505) on Albert's z.ai GLM subscription only.

## 2. Done
- PR https://github.com/u2giants/popdam3/pull/1574 merged; Railway deploy SUCCESS 9:16 AM EST 2026-11-30. One 1302 burst lowers the cap once (max(3, floor(cap*0.75)), 30 s hold); +1 every 2 min back to base 6; slow 10-min probe above base. Watch 9:16–9:49 AM EST: average cap ~6.4; one 1302 at 9:42 lowered 8→6 only.
- PR #1575 (another session) restored ZAI_CODING_ONLY so no GLM call reaches OpenRouter; deployed 10:05 AM EST.

## 3. State at 10:17 AM EST
style_guide_tagging_state (pipeline vision, rule vision-v2): 204,692 completed, 16,342 failed. ~15,600 failures were "OpenRouter 401 User not found" fallbacks before #1575; ~400 are structured-output errors. Run popsg-guided-20261127 retries failed files automatically each pass: 172 done / 1 failed in first 11 min (~940/h).

## 4. Still open
- Waiting on the live run to clear the 16,342 failed files; expected ~3 AM EST 2026-12-01.
- Pictures that fail again with structured-output errors may never succeed; decide after the pass ends.
- Note: the run only starts a new pass when the last hour tagged something (handlers/popsg-ai-tag.ts taggedRecentlyDefault); if a whole hour fails, the run ends with failures left.

## 5. Next action
Run: `select status,count(*) from style_guide_tagging_state where pipeline='vision' group by 1` and `... error_code,left(error_detail,70)` for failed rows. Check Railway logs (project 8645c5fe-ae60-413e-8464-508456c65365, service f777713f-d0f8-4f9b-9685-37c9090c98ef) filter "zai-coding".

## 6. Done when
Failed count stops falling and every remaining failure has a known non-retryable cause reported to Albert.

## 7. Tried / failed
Nothing failed this session. Do not touch run state in admin_config BULK_OPERATIONS.

## 8. Code
https://github.com/u2giants/popdam3/blob/main/apps/worker/src/zai-coding.ts
https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/popsg-ai-tag.ts

## 9. Secrets
None used; Supabase reads via MCP.
