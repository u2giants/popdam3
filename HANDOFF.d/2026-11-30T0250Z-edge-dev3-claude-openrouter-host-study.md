# OpenRouter host consistency study (7 days, ends 2026-12-05)

Tracking issue: https://github.com/u2giants/popdam3/issues/1493 — the source of truth; every step below posts there.

## 0. Business decisions only the owner can make
- **Pending, not blocking:** after the final report (2026-12-05), Albert decides whether to adopt a central per-model approved/blocked host list and an auto-demotion rule. Recommendation will be in the final comment. Do NOT apply any list change without his OK.
- Already settled — do NOT re-ask: fp8-only rule lifted (2026-11-27); popdam3 allowlist for z-ai/glm-5.3-flash = morph/fp8, wafer/us, wafer/nvfp4, deepinfra/fp4 (2026-11-27); same list applied to DesignFlow ("fix the allowlist leak", 2026-11-28); Oracle deploy approved ("Yes, deploy it", 2026-11-27); daily caps raised and credit added by Albert (2026-11-28).

## 1. What this is
POP's apps call AI models through OpenRouter, which routes each call to one of many hosting companies. Some hosts return broken answers far more often. The study measures, per app/model/host, whether good hosts stay good and bad stay bad, to decide on a permanent approved/blocked list.

## 2. Goal this session
Albert (2026-11-27 3:16 PM EST): "a long-term (1 week) study in all of our repos that use openrouter: are the models that give good results consistently good? ... Can/should we set up a provider whitelist & blacklist?"

## 3. Current state (verified)
- Inventory of all OpenRouter-using repos is in the issue body.
- Per-minute outcome logging (`openrouter-call`, host/model/ok/schema/error/latency) is live in: popdam3 worker (https://github.com/u2giants/popdam3/pull/1496, Railway logs, verified lines present 2026-11-28); designflow-backend (https://github.com/popcre/designflow-backend/pull/647, /650 to develop; Cloud Logging) — no live line seen yet; theoracle brain (https://github.com/u2giants/theoracle/pull/732, deployed 2026-11-27 3:36 PM EST, Coolify logs) — no live line seen yet.
- Allowlist leak fixed: DesignFlow HTS classifier was sending GLM Flash to bad hosts (~16.6k calls on pareto-inference/nvfp4 on 2026-11-27). Fixed in https://github.com/popcre/designflow-backend/pull/665 (sandbox), /666 (develop), /667 (main, live 2026-11-29 8:42 AM EST). Not yet proven by traffic.
- First full daily snapshot posted 2026-11-29 9:38 AM EST on the issue.
- Scheduled tasks (Claude desktop app on edge-dev3, run only while the app is open): `openrouter-host-study-daily` (9:30 AM EST daily, through 2026-12-05); `openrouter-study-live-proof` (one-time 2026-11-30 11:00 AM EST: proves the allowlist fix and all three logs); `openrouter-host-study-final` (2026-12-05 10:30 AM EST: day-7 pinned-host probe + verdict + recommendation).

## 4. Tried and did not work
- First daily run 2026-11-28 paused on a permission prompt; second run died on an app restart. Fixed by adding tool permissions to user settings and Albert clicking Allow once (2026-11-29).
- Trying to sign in as "popcre" on gh: popcre is an organization, not a login; u2giants is correct.
- Direct DB host for Oracle is IPv6-only; use the pooler field `oracle_session_pooler` of the 1Password item "Supabase DB Direct URL - The Oracle (CURRENT PROD...)".

## 5. Key findings
- OpenRouter `/api/v1/activity` (management key) gives daily requests per (model, host) account-wide; no success data.
- 2026-11-28 overnight: popdam3 got ~3,000/min HTTP 403s — daily key cap reached, not a host fault. Treat 401/402/403 as account errors.
- Day-1 probe = https://github.com/u2giants/popdam3/pull/1486#issuecomment-7226969319.

## 6. Exact next steps
1. Read each scheduled-task comment on the issue as it lands. If `openrouter-study-live-proof` reports FAIL, fix that item (via PR per repo rules).
2. If any daily comment is missing for a day, run the daily task manually (scheduled tasks sidebar → Run now) — it is self-contained.
3. After the 2026-12-05 final comment, put the recommendation to Albert; apply nothing without his OK. Then close the issue and delete this file.

## 7. Constraints
- Never change any provider allowlist without Albert's OK. Never print secrets (1Password `vibe_coding`, via op_run only). No wait >30 min. Branch + PR everywhere; DesignFlow follows GATEKEEPER.md.

## 8. Access
- Secrets: OpenRouter management key item "OpenRouter Management API Key - POP AI services (production)"; Coolify "Coolify API token - Oracle deploy - release sessions only (theoracle)". Railway MCP, gcloud, gh (u2giants) authenticated on edge-dev3.
- Study data files live outside the repo on edge-dev3 (side-session notes folder `openrouter-study/`); the issue comments are the portable copy.

## 9. Open risks
- Scheduled tasks need the desktop app open on edge-dev3; if closed for a day, that day's snapshot is missed (activity data can be backfilled from `/activity`, which covers ~30 days).
- DesignFlow and Oracle volume may be too small to rank hosts; verdict may rest mostly on popdam3 + account-wide activity.
