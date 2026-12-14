---
issue: 7709
status: OPEN
owner: claude/plan-perf-style-tracker-hts
---

# Handoff — Master Data count and HTS search speed (plan ready, implementation not started)

Written 2026-12-14 ~2:45 PM EST by Claude (session c492e665 / worktree sweet-williamson-c1486f, machine edge-dev4).
Issue: https://github.com/popcre/shared-db/issues/7709
Plan (the build spec — read its STATUS table first; do not re-derive or re-plan):
https://github.com/popcre/shared-db/blob/main/plan_perf-style-tracker-hts.md
Evidence: https://github.com/popcre/shared-db/blob/main/docs/verification/perf-style-tracker-hts/20261214T1818Z/measurements.md

## 0. Business decisions only the owner can make

None outstanding. Albert's go-ahead to implement is given by the wrap-up request of
2026-12-14 ("give me a prompt to have a new session implement it").

Already settled — do NOT re-ask:
- 2026-12-14: "Yes, measure first" — fix only what measurement proves.
- 2026-12-14: Grafana Cloud free plan watches both Supabase projects (main + Oracle); Albert added Oracle himself.

## 1. What these applications are

- **shared-db** (`popcre/shared-db`): owns the structure of POP Creations' shared production
  Supabase Postgres (project `qsllyeztdwjgirsysgai`). Changes ship as new migrations,
  rehearsed on preview, promoted automatically. Read https://github.com/popcre/shared-db/blob/main/AGENTS.md.
- **PopDAM** (`popcre/popdam`): the team's asset/master-data web app. Its "Master Data" screen
  (style tracker grid) reads view `public.style_tracker_rows_with_bridge`.
- **DesignFlow backend** (`popcre/designflow-backend`): runs the HTS customs tariff-ruling search
  (`hts_rag.*` functions) used when classifying products.

## 2. What we set out to do, and why

Albert connected Grafana and asked for errors and speedups. Goal: make the Master Data screen and
the HTS search faster **without changing any value users see**, using only fixes proven by measurement.

## 3. Current state

- Done and merged on `main`: the plan (PR https://github.com/popcre/shared-db/pull/7712), handoff
  frontmatter (PR https://github.com/popcre/shared-db/pull/7716), Codex review fixes
  (PR https://github.com/popcre/shared-db/pull/7720). Evidence file committed.
- Verified 2026-12-14: no Postgres errors in 24 h; no claims or locks held by this session
  (`ai-shared-db-closeout-check` ok).
- **Not started:** every implementation step (plan STATUS rows 1, 4, 5, 6 are ⬜).

## 4. Tried and did NOT work / rejected

All recorded with reasons in the plan §7. Short list: dropping ~701 "unused" indexes, adding 431
foreign-key indexes, vacuum tuning, paging PopDAM (already pages), rewriting the ERP lateral,
re-keying the RFQ lateral (timed at ~12 % of a page — dropped), the old pre-aggregated RFQ design
(timed out in production before), a phrase-only HTS GIN index (its caller is retired).
Also: Codex model `gpt-6.3-astra` is not available on this Codex account; `gpt-6.2-astra` works.

## 5. Root causes and key findings

- Counting the view runs per-row lookups (3.4 s via admin SQL); the base table
  `public.style_tracker_rows` gives the identical count (bridge row unique; `authenticated` SELECT
  policy `USING (true)`). See evidence §1, §1b.
- HTS: `hts_rag_search_rulings` 0.9–1.4 s mean, 57–70 s max; inner plans not yet profiled because
  `EXPLAIN` of a function call hides its scans and the read-only user lacks EXECUTE. Evidence §2.

## 6. Exact next steps

Follow https://github.com/popcre/shared-db/blob/main/plan_perf-style-tracker-hts.md in STATUS order:
1. Step 1 (PopDAM repo): record real per-sheet count-request latency first; run the pre-checks; switch
   `fetchCount` in `src/pages/styles/api.ts` to `.from("style_tracker_rows")`; unit test; ship via PopDAM's own route.
2. Step 4: production live proof (same counts, < 300 ms).
3. Step 5: profile HTS function bodies on preview (auto_explain nested or body SQL).
4. Step 6: fix only with ≥ 25 % gain and identical results, else write "no proven fix" on #7709.
Update the plan's STATUS table with an artifact for every ✅; tick #7709.

## 7. Constraints and gotchas

Plan §11. Key ones: no ad-hoc production SQL; new migrations only (reserve the version — the tree
already holds `20261225…` files); claim objects on #7709 before any migration; tests are plain SQL
that raise (no pgTAP); CI uses schema `dflow`, production `dflow_prod`; never hand-edit
`types/database.types.ts`; times in EST; sign GitHub posts with `$AI_GH_SIGNATURE`.

## 8. Access and environment

Supabase MCP (read-only, production), Grafana Cloud connector (read), `gh` as `u2giants`,
`ai-codex` / `ai-glm` for second opinions. Preview database connection: 1Password vault
`vibe_coding` (search "preview" + "shared supabase"); never print it.

## 9. Open questions and risks

- Whether HTS has a safe fix at all (plan step 6 decides).
- Preview data is smaller than production; production proof uses pg_stat_statements window means
  plus DesignFlow request timings (plan step 6 recipe).
