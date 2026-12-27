---
issue: 2090
status: OPEN
owner: claude/handoff-ai-routing
---

# AI routing and image tagging: what is left after December 24, 2026

## 0. Business decisions only the owner can make

None. Nothing in this workstream needs the owner.

Already settled, do not ask again:

- Which models are used, allowed or kept as backup is set only in Central Admin (Albert, December 24, 2026; [popdam3#1863](https://github.com/u2giants/popdam3/issues/1863)).
- The order when Meta refuses: first Meta key, second Meta key, OpenRouter, backup ([decision](https://github.com/u2giants/popdam3/blob/main/docs/decisions/2026-12-24-image-tagging-order-when-meta-refuses.md)).
- Never ask Albert to add AI credit.

## 1. What this application is

PopDAM is POP Creations' library of artwork and product files, used by its staff. The PopSG part holds licensors' style guides. A background program ("the worker", folder [apps/worker](https://github.com/u2giants/popdam3/tree/main/apps/worker), hosted on Railway as service `popdam3`) sends each new picture to an AI model that writes its tags, and sorts new ERP items into product categories with another model. Central Admin (repository [central_admin](https://github.com/u2giants/central_admin)) is POP's settings portal: it holds the AI keys and the model choices. The database is the shared Supabase one. The worker deploys itself when `main` changes.

## 2. What we set out to do, and why

1. Close nine AI routing findings.
2. Restart tagging of new files, stopped since December 17 because Meta refused PopDAM's key ([#2091](https://github.com/u2giants/popdam3/issues/2091)).
3. Make Central Admin the only place that controls PopDAM's models ([#1863](https://github.com/u2giants/popdam3/issues/1863)).

## 3. Current state

All code is merged to `main` and live. Nothing is half done.

- [#2143](https://github.com/u2giants/popdam3/pull/2143) and [#2150](https://github.com/u2giants/popdam3/pull/2150): models only from Central Admin; the four-step order. The steps live in [meta-refusal.ts](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/meta-refusal.ts).
- [central_admin#30](https://github.com/u2giants/central_admin/pull/30) and [central_admin#31](https://github.com/u2giants/central_admin/pull/31): the full OpenRouter model list, and a slot for the second Meta key, which is DesignFlow's key.
- Proven live December 24, 2026: 303 files tagged (240 second Meta key, 53 OpenRouter, 10 backup). The waiting line went from 484 to 0.
- The shared database restarted December 25 at 9:07 AM EST. The worker logged five connection errors, the last at 9:08 AM, and was saving its heartbeat again at 9:10 AM.
- Item-description shortening and PopSG tagging ran without errors after the change to Central Admin.

Not seen yet, as of 10:54 AM EST December 25:

- **ERP item sorting since the change.** Its last run started December 24 at 2:41 PM EST, before the change went live (about 5:30 PM). It starts itself when new ERP items arrive ([code](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/erp-classify-check.ts)); no run has started since.
- **Tagging of a new file after the restart.** No file is waiting and none has been tagged since.

Not started: notes 2, 4, 5 and 7 of [#2090](https://github.com/u2giants/popdam3/issues/2090). None blocks anything.

## 4. Everything we tried that did not work

- Waiting for the first Meta key. Meta answers its tagging requests with HTTP 402, "Billing verification failed". The model list still answers normally with that key, so a successful list call does not prove the key works.
- Moving the check that tagging is switched on, in the automatic start. One worker test failed because the settings were then read a different number of times. The original order was restored; it also lets the master switch stop automatic restarts.
- Reading worker logs with a search on `message:tag`. It returns an enormous result. Search for exact phrases such as `tagging now uses` or `queued tagging`.
- Using OpenRouter as the main route. It works but is slow, and 12 of the first 80 files got no usable answer (note 7). The waiting line has since reached 0.

## 5. Root causes and key findings

- Tagging stopped because a refusal ended the run and nothing tried another route. Now a refusal moves it to the next step, and the first key is tried again after 30 minutes. A refusal line in the log while files are being tagged is therefore normal.
- Four old settings rows in `public.admin_config` (`AI_MODEL_POOL`, `AI_TASK_MODELS`, `PDF_EXTRACTION_CONFIG`, `AI_MODELS`) were deleted December 24 at about 6:43 PM EST. Nothing in code, database functions or views read them. A copy is in the coordinator chat's notes folder on computer edge-dev4, file `popdam-retired-model-rows-2026-12-24.json`.
- Files with no answer stay waiting and are tried again, so none is lost.

## 6. Exact next steps

1. **Check ERP item sorting.** Read `BULK_OPERATIONS` in `public.admin_config` (read only), entry `erp-classify`. You'll know it worked when `started_at` is later than December 24, 5:30 PM EST (22:30 UTC), `status` is `completed`, `classified` is above 0 and `failed` is 0. If a run failed, read `error` and the worker log lines starting `erp-classify:`.
2. **Check a new file after the restart.** Count `public.assets` rows with `ai_tagged_at` later than December 25, 9:07 AM EST (14:07 UTC). You'll know it worked when there is at least one, with `ai_model` filled.
3. Record both results on [#2090](https://github.com/u2giants/popdam3/issues/2090). You'll know it worked when notes 8 and 9 there each have a result.
4. **Notes 4, 5 and 7 of #2090.** One small pull request from fresh `main`. For note 7, raise the answer limit OpenRouter gets in `callTagAssetModel` ([ai-tagging-shared.ts](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/ai-tagging-shared.ts)). You'll know it worked when the worker tests pass and each note's behavior has a test.
5. **Note 2 of #2090** changes shared agent code, so it needs an agent release; do it with the next one. You'll know it worked when the released agent refuses a model outside the allowed list.
6. Delete this file when steps 1 to 5 are done and #2090 is closed. You'll know it worked when `HANDOFF.d/` no longer lists it.

## 7. Constraints and gotchas

- Branch and pull request only; never push to `main`. A merge to `main` can restart the worker. Read [AGENTS.md](https://github.com/u2giants/popdam3/blob/main/AGENTS.md) first.
- Do not change which models are chosen. That happens in Central Admin.
- Start no large paid AI run without Albert's yes.
- This repository is public: no secrets, SKUs, licensed character names or file names.
- Production data is read only unless the issue's procedure allows the write.

## 8. Access and environment

- Database: the shared Supabase project's connection pooler; the password is in the 1Password vault `vibe_coding`.
- Worker logs: Railway, service `popdam3`, production.
- Key checks: [key rotation runbook](https://github.com/u2giants/popdam3/blob/main/docs/runbooks/ai-provider-key-rotation.md).
- Worker tests: from `apps/worker`, `SUPABASE_URL=http://localhost SUPABASE_SERVICE_ROLE_KEY=test npx tsx --test "src/**/*.test.ts"`.

## 9. Open questions and risks

- Tagging depends on the second Meta key, which DesignFlow also uses. If Meta refuses that one too, tagging goes on through OpenRouter, more slowly (December 25, 2026).
- What Meta charges on the second key was not measured. OpenRouter cost about $0.82 on December 24.
- The alert that tagging has stopped may repeat after a worker restart, because the restart clears its 24-hour memory. Seen December 24, not fixed, and recorded as note 10 of #2090.
