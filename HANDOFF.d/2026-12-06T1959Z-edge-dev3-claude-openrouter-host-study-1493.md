---
issue: 1493
status: OPEN
repo: u2giants/popdam3
---

# OpenRouter host consistency study: finish final report and recommendation

## Goal
Albert (2026-11-27): "a long-term (1 week) study in all of our repos that use openrouter: are the models that give good results consistently good? ... Can/should we set up a provider whitelist & blacklist?" Deliver the day-7 verdict and a recommendation; apply no list change without his OK.

## Done-when
Final comment (day-7 pinned-host probe, verdict, recommendation) posted on #1493, recommendation put to Albert in plain words, issue closed on his answer.

## Current verified state (checked 2026-12-06)
- https://github.com/u2giants/popdam3/issues/1493 is state CLOSED (closed 2026-11-27 right after setup, but daily comments continued). Last comment: daily snapshot of 2026-12-02 posted 2026-12-03. NO comments for 12-03 to 12-05 and NO final comment yet: the study is unfinished. Reopen the issue (or track on a new one) when posting.
- Outcome logging merged: popdam3 PR #1496, designflow-backend #647/#650, theoracle #732. DesignFlow allowlist leak fixed (designflow-backend #665/#666/#667). Live-proof check 2026-11-30 reported allowlist fix PASS.
- Related and already closed: central provider list adoption (shared-db #7294, ai-devops #2925, monitor #47). PopDAM tagging now runs on direct Z.ai, so popdam3 OpenRouter volume is tiny; DesignFlow/Oracle volume may be too small to rank hosts, so verdict may rest on account-wide OpenRouter `/api/v1/activity` data.
- Scheduled tasks `openrouter-host-study-daily`, `-live-proof`, `-final` lived in the Claude desktop app on edge-dev3 and die with the wipe. They are not needed any more except the final.

## Remaining steps
1. Pull OpenRouter `/api/v1/activity` (~30 days back) to backfill daily snapshots 12-03 to 12-05 and read the log tallies (Railway for popdam3; Cloud Logging for DesignFlow; Coolify for Oracle).
2. Run the day-7 pinned-host probe; post final verdict and recommendation (central approved/blocked host list plus auto-demotion rule) on #1493.
3. Put the recommendation to Albert; apply nothing without his OK. Then close the issue.
Decisions already settled, do not re-ask: fp8-only rule lifted (2026-11-27); popdam3 GLM Flash allowlist morph/fp8, wafer/us, wafer/nvfp4, deepinfra/fp4; same list for DesignFlow (2026-11-28); daily caps raised by Albert.

## Traps / learnings
- 401/402/403 are account errors (key daily cap), not host faults.
- `popcre` is a GitHub org, not a login; use u2giants.
- Oracle direct DB host is IPv6-only: use the pooler field `oracle_session_pooler` of the relevant 1Password item.
- 2026-12-02: GLM Flash ran on cohere/nvfp4 and particle-ai/nvfp4, outside the DesignFlow list; source repo unidentified. Worth one check.
- Secrets via 1Password `vibe_coding` and op_run only (OpenRouter management key item "OpenRouter Management API Key - POP AI services (production)"). Never print them.
- Study raw data files were on edge-dev3 outside the repo (`openrouter-study/` side-session notes); issue comments are the portable copy.

## Windows notes
Edge-dev3 side-session notes folder is lost on wipe; rely on issue comments. Railway MCP, gcloud, gh and 1Password need re-login on the Windows machine.

## Source handoffs replaced
2026-11-30T0250Z-edge-dev3-claude-openrouter-host-study.md

## Next-session prompt
```
Repo: u2giants/popdam3 (Windows: C:\repos\popdam3). Read HANDOFF.d/2026-11-30T0250Z-edge-dev3-claude-openrouter-host-study.md from main on GitHub and this consolidated handoff, then issue https://github.com/u2giants/popdam3/issues/1493 (it is closed but the final report was never posted). First action: reopen/track it, backfill the missed daily snapshots from OpenRouter activity, then run the final probe and write the recommendation. Apply no provider-list change without Albert's OK.
```
