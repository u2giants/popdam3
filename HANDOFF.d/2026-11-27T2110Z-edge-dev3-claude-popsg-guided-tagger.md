---
summary: Handoff for issue 1505 (catalog-guided PopSG picture tagger, wipe and re-tag) — re-tag paused on an OpenRouter daily key limit.
kind: handoff
status: active
read-when: Continuing issue 1505 or touching ai-tag-popsg.
---

# Handoff — issue 1505 catalog-guided PopSG tagger

Updated 2026-11-28 6:50 PM EST. Plan (STATUS table first, source of truth):
https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1505-popsg-guided-tagger.md
Issue: https://github.com/u2giants/popdam3/issues/1505

## 1. Goal
Albert's words: wipe the possibly-wrong picture tags and redo them, with "our
data 'guiding' it" — catalog licensor → property → character lists give the
candidates, the model only picks among them. Done when the guided tagger is
live, the re-tag is finished, tag quality is proven on a sample, and the
"Search test set" workflow shows no PopSG regression.

## 2. Done (with evidence)
- Guided tagger (rule `vision-v2`) merged ab8e976a9 (PR #1507), live on Railway
  worker (deployment 03328571 SUCCESS).
- Licensor map `admin_config.POPSG_LICENSOR_CATALOG_MAP` (private; 25 keys).
- Old `vision_ai` links backed up (913,175 rows, private gzip JSONL on
  edge-dev3 in the owner's home `backups/popdam3-1505/`, mode 600) and deleted.
  Old vision state rows kept on purpose: `vision-v1` rows are re-tagged.
- Sample of 57 files checked correct (issue comment 7230406824).
- Plan status PR #1510 merged 2026-11-27 5:58 PM EST.

## 3. Current state — re-tag PAUSED
`admin_config.BULK_OPERATIONS` → `ai-tag-popsg` status `paused`, run_id
`popsg-guided-20261127` (set by this session 6:50 PM EST 11-28).
`style_guide_tagging_state` vision-v2: 37,871 completed, 151,505 failed, all
`error_code ai_call` "OpenRouter 403 … Key limit exceeded (daily limit)",
first 1:56 AM EST, last 6:38 PM EST 11-28. `vision_ai` links: 476,383.
Failed rows are NOT "done" (done = completed + vision-v2), so a resumed run
retries them. Nothing lost.

## 4. Root cause
OpenRouter key hit its daily spend limit. The Straitly backup only takes over
on bad answers / structured-output errors / OpenRouter 404 (see
`isStructuredOutputRerouteError`-style list in
https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/ai-tagging.ts#L175-L192
and routing in
https://github.com/u2giants/popdam3/blob/main/apps/worker/src/openrouter.ts#L638-L660),
not on 402/403 key or credit limits. Each file then failed in seconds, so the
run burned through ~151k files in a day.

## 5. Next step (7a) — exact
1. On a branch, make an OpenRouter 402, or a 403 whose body says key/credit
   limit, send that call to Straitly (and remember for a short while so later
   calls go straight to Straitly). Unit test: mocked OpenRouter 403 "Key limit
   exceeded" → call succeeds through Straitly; other 403 (bad key) still fails
   loudly.
2. `npm test` in apps/worker for popsg + openrouter tests, tsc clean, PR,
   merge, confirm Railway worker deploy SUCCESS.
3. Set `BULK_OPERATIONS.ai-tag-popsg.status` back to `running` (jsonb_set via
   Supabase Management API, token 1Password vibe_coding "Supabase CLI Personal
   Access Token"/SUPABASE_ACCESS_TOKEN, injected with op_run env). Verify within
   15 minutes that new vision-v2 completions appear and failures stop growing.
Do NOT raise the OpenRouter limit: that is a paid upgrade and needs Albert.
Albert was asked 6:44 PM EST 11-28 whether to do this fix; answer pending.

## 6. After the run finishes
- Search test set workflow vs baseline run 46033084361 (11:22 AM EST 11-27:
  PopDAM 137/137, PopSG guides 60/65, files 57/65), only after the 1430
  session (local_25cabb5e) says its stale-search-document rebuild is done.
- Fill plan STATUS rows 7 and 8, tick issue #1505 checklist.

## 7. Phase 2 (plan step 9) — handed to coordinator, UNOWNED
Shared-db read-only function: input PopSG style_guide_file ids → character
ids linked (per-licensor scrape tables) to scraped assets with the same
normalized file name (`plm.asset_file_style_guide_index`, `file_name_norm`;
read-only role cannot execute `file_name_norm` today, so grant execute or
SECURITY DEFINER). Claim first on a popcre/shared-db issue with the
shared-db-change skill; preview rehearsal and automatic promotion only. Then
union those ids into `resolvePopSGGuide` in
https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/popsg-catalog-guide.ts
(keep the 400 cap). Coordinator session local_3fbde3de messaged 6:50 PM EST.

## 8. Tried and rejected
- Plain folder-name = property-name match: only ~10% hit; replaced by the
  licensor map + licensor-scoped matching (68% get a property).
- Long sleeps inside op_run: the call dies at ~10 minutes; run jobs in rounds.
- `pkill -f` on script names: killed the session's own shell; kill exact PIDs.

## 9. Rules in force
Repo is PUBLIC: never put licensed names or SKUs in files, commits or posts.
No paid upgrades. Never push to main; branch + PR, merge green PRs yourself.
Times in EST. Secrets only by 1Password reference.
