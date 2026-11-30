# Handoff — PopSG tagger on the z.ai GLM subscription only (#1505)

## 1. Goal
Finish run `popsg-guided-20261127` (PopSG picture re-tag, rule `vision-v2`, model `z-ai/glm-5.3-flash`) using **only** Albert's z.ai GLM Coding Plan subscription. Owner ruling 2026-11-30 10:01 AM EST, quoted: "i want everything going through the subscription." Albert disabled the OpenRouter key on purpose to prove nothing uses it; he re-enables it himself once satisfied.

## 2. State at 10:30 AM EST 2026-11-30
- Run `ai-tag-popsg` in admin_config `BULK_OPERATIONS`: status running, cursor `e8b8c68c…`.
- `style_guide_tagging_state` (pipeline vision): completed vision-v2 = 204,872; failed = 16,162 (almost all are OpenRouter 401 "User not found" from before the 10:05 AM EST fix; they are retried on the next pass — failed rows are not "done").
- Since deploy 10:05 AM EST: only host `zai-coding`, zero failures, ~12–22 pictures/min.

## 3. What shipped (all merged, Railway deploy SUCCESS)
- https://github.com/u2giants/popdam3/pull/1534 — z.ai subscription provider (`apps/worker/src/zai-coding.ts`).
- https://github.com/u2giants/popdam3/pull/1537 — subscription-only mode + self-tuning cap (later removed by #1540, see §5).
- https://github.com/u2giants/popdam3/pull/1574 — cap drops once per rate-limit burst (floor 3), recovers +1/2 min to base 6, probes above base every 10 min (max 32). Measured average 6.4 in flight.
- https://github.com/u2giants/popdam3/pull/1575 — restores subscription-only at the single choke point `chatCompletion` in https://github.com/u2giants/popdam3/blob/main/apps/worker/src/openrouter.ts : with `ZAI_CODING_ONLY=on` every `z-ai/*` call goes to the subscription, waits for a slot, retries 429/5xx, never reaches OpenRouter/Straitly.

## 4. Configuration (admin_config, shared POP database)
- `ZAI_CODING_API_KEY` = 1Password vibe_coding item `jjgy3uyww3creybrcz4w6lrfm4`, field `api key` (the `credential` field is stale/401).
- `ZAI_CODING_CONCURRENCY` = 6 (base cap). `ZAI_CODING_ONLY` = on.
- Subscription limits measured: 6 in flight sustained; 7–8 hit z.ai code 1302 within minutes.

## 5. Traps / what went wrong
- PR https://github.com/u2giants/popdam3/pull/1540 (another session, 2026-11-29 3:55 PM EST) removed subscription-only mode citing an "owner ask". Albert says that was wrong. A comment on https://github.com/u2giants/popdam3/issues/1505 records the ruling; do not reintroduce OpenRouter fallback for GLM without a new owner ruling.
- Resetting `BULK_OPERATIONS` cursor while the run is `running` gets overwritten by the worker. Pause first, wait ~90 s, then reset and resume.
- The 1Password "Railway API" token returns Not Authorized; that is why the key lives in admin_config rather than a Railway variable.
- z.ai rejects image URLs (code 1210): images must be base64 (handled in code).

## 6. Still open (next steps, in order)
1. Watch the run until the 16,162 failed files are retried and the run reports done. Check: count of `status=failed` in `style_guide_tagging_state` (pipeline vision) falls toward 0; Railway logs `ai-tag-popsg: hosts served` show only `zai-coding`.
2. Confirm zero OpenRouter calls for any `z-ai/*` model across all worker features (search Railway logs for `openrouter-call` entries whose host is not `zai-coding`, and for `OpenRouter 401`). When proven, tell Albert he can re-enable the OpenRouter key.
3. If remaining failures are "invalid structured tag data" answers (a handful seen), report the count; they are model-answer quality, not provider.
4. After the run finishes: the Search test set vs baseline run 46033084361 (see #1505 plan https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-1505-popsg-guided-tagger.md).

## 7. Verification commands
Read-only REST via 1Password op_run with the Supabase service-role key (item `3hhxwrljnaq2tykxi7hplq5ryi`, field `SUPABASE_SERVICE_ROLE_KEY`): `GET /rest/v1/style_guide_tagging_state?select=style_guide_file_id&pipeline=eq.vision&status=eq.failed` with `Prefer: count=exact`. Railway project `8645c5fe-ae60-413e-8464-508456c65365`, service `f777713f-d0f8-4f9b-9685-37c9090c98ef`.

## 8. Not touched
No shared-db structure changes, no claims held. Only application data in admin_config was written.

## 9. Owner
Albert Hazan (business owner). Issue https://github.com/u2giants/popdam3/issues/1505.
