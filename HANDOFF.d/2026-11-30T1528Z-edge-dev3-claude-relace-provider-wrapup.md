# Handoff — Relace/Pareto provider test and central provider list: open items

Written 2026-11-30 10:28 AM EST by Claude on edge-dev3. Private names never appear here.

## 1. Goal
Make the PopDAM PopSG picture tagger (OpenRouter model `z-ai/glm-5.3-flash`) cheaper or more reliable by choosing OpenRouter providers well. Make every app that calls OpenRouter follow one company-wide provider list.

## 2. Done
- Relace (`relace/fp4`) tested: it cannot accept images, so it can't tag. No change made.
- Pareto tested with the full tagger prompt: 2 of 5 replies were valid. It costs about $0.5 per 1,000 files versus about $1.2, but the failures cancel the saving. Not adopted.
- Company-wide list confirmed live (`core.ai_provider_registry_effective`), and PopDAM obeys it (https://github.com/u2giants/popdam3/blob/main/apps/worker/src/provider-registry.ts).
- Adoption plan for the apps managed from central admin was written and merged: https://github.com/popcre/shared-db/blob/main/plan_ai-provider-registry-adoption.md (tracked on https://github.com/popcre/shared-db/issues/7294).

## 3. Open items (the "Still open" list, most urgent first)
1. **Central provider list adoption — another session is running it** on https://github.com/popcre/shared-db/issues/7294. Next: nothing here; check that issue's STATUS table for progress. Done when the plan's steps 1–7 are ticked with live proof.
2. **Synology monitor and the AI-tools app (ai-devops) do not follow the list.** They aren't managed from central admin, so the plan above excludes them. Issues: monitor #47 and https://github.com/popcre/ai-devops/issues/2925. No owner as of 10:28 AM EST. Next: after #7294 lands, copy its client pattern into each app.
3. **OpenRouter daily spending limit (Albert's decision).** Raising it is a paid upgrade; only Albert can choose it. Ask nothing else of him.
4. **Paused PopSG re-tag run stays paused.** This session was told not to restart it. Its restart path (send 402/403 key-limit errors to the Straitly backup, then resume) is in https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-29T1415Z-edge-dev3-claude-close-nested-1430-1505.md section "Re-tag failover (#1505)".

## 4. Tried and rejected
Relace and sail-research (no image support); Pareto (too many invalid replies). Pinning a provider with no fallback still lets the code drop to Straitly, so it does not prove a provider alone.

## 5. Evidence
Probe notes were kept outside git on edge-dev3 and are not needed to continue; the numbers above are the outcome.
