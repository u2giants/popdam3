---
issue: 4248
status: OPEN
repo: popcre/shared-db
---

# DesignFlow legacy to canonical move (#4248): remaining areas

Written 2026-12-06 on edge-dev3 by Claude (consolidation before the machine is reinstalled as Windows 11).

## Goal
Finish moving DesignFlow's legacy-shaped tables (`dflow_prod`, a copy of its old Cloud SQL database) onto the shared canonical tables (`core.*`, `plm.*`, `app.*`) in production Supabase `qsllyeztdwjgirsysgai`. ColdLion is authoritative for items, licensors, divisions, vendors and merch groups.

## Done when
Each remaining open piece below is closed with live production proof, and parent #4248 is closed.

## Current verified state (2026-12-06)
- Parent #4248 OPEN. Closed: Phase 0 #4249, Phase 1 #4250, Phase 2 #770 (host cutover, production on Supabase `dflow_prod` since 2026-10-17), Phase 4 #4252 (Cloud SQL retired, recovery proof 2026-11-30/12-01). Area issues closed: license agreements #4705, `core.merch_group` load #4706, items and child tables #4707, factories #4708.
- Still OPEN: Phase 3 #4251 (multi-schema cutover; map move-group proposal merged in #5737 on 2026-11-25: per-table placement is acceptable once all four services carry identical map entries per moved group), Phase 5 #4253 (customers, artists, characters, factories, users as `core.*`; owner rule 2026-10-13), RFQ #4709 (`plm.rfq_item_price`, `plm.rfq_step`; depends on 4707, 4708; both done), production orders #4710 (`plm.production_order`, `plm.production_order_document`; needs a ColdLion production-order load first, none exists), #1431 (repoint `public.style_tracker_rows_with_bridge` from `dflow` to `dflow_prod`), #4217 (final-home user FKs, backend grants and notification linkage for plm item assignment/action).
- Drift observed 2026-11-23 (read-only): `dflow_prod.users` 64 vs `app.users` 53; `user_notification` 110,896 vs 105,241; `ProdOrderHeader` 3,666 vs `plm.ProdOrderHeader` 3,530 (both copies are written).
- No session currently owns these issues; the last structural claims lapsed.
- Factory approvals (a separate workstream, #7070) is tracked by its own handoffs (`2026-11-26T1441Z-edge-dev-antigravity-close-nested-factory-approvals.md`, shared-db main).

## Remaining steps, in order
1. Read #4248 and each open issue's latest comments; confirm nobody has started (search open PRs and claims).
2. #4251 Phase 3: the plan is `docs/designflow-cloudsql-to-supabase-plan.md` section 4/6 and the 2026-10-22 workplan comment on #4251. Production branch in each service's `table-schema-map.js` (every `dflow` entry to `dflow_prod` in production), identical map entries across backend, item-master, tracking and data-syncing, copy only where Phase 0 marked the destination safe; the four "different-live" destinations (`plm.itemHeader`, `plm.itemDetail`, `plm.RFQItem`, `app.user_notification`) need a data verdict first. App-repo changes go through Uma's develop flow (no self-merge in DesignFlow; `GATEKEEPER.md`).
3. #4709 and #4710: structural work via `shared-db-change`, claim-first on the area issue (claim titles must start `CLAIM: #<issue>`; if a lease expired, release and re-claim). #4710 first needs the ColdLion production-order load.
4. #4253 Phase 5 after #4251 is stable; never overwrite existing `core.customer` rows.
5. #1431 and #4217 at their cutover points.

## Traps and learnings
- Docs PRs must say a single `Refs #4248`; a PR body naming two issues was routed to the guarded-migration merge and refused.
- `ai-pr-wait` refuses docs-only branches (pre-existing broken link check): watch the PR merge state instead.
- The task-gate class escalates to `code` if a CSV is in the diff. The public data venue guard fails any PR adding a data CSV; the 923-row crosswalk CSV is in private repo `u2giants/licensor-source-data` (`shared-db-relocated/2026-10-23/...`). Never put supplier names in this public repo.
- Plaintext `ALTER ROLE ... PASSWORD` is unsafe (statement logging); use SCRAM verifiers. The direct Supabase host is IPv6-only; use the pooler `aws-1-us-east-1.pooler.supabase.com`.
- Owner rulings are in the plan's "Value-mapping decisions" section (factory party types, `core.factory_representation`, `core.factory.display_name`, Friends TV deleted, etc.).
- Production is read-only for AI; structure reaches production only through the automatic promotion workflow.

## Source handoffs replaced
- `2026-10-25T2338Z-edge-dev3-claude-dflow-canonical-areas.md`
- Background only (STALE, all phases it lists as open are closed): `2026-10-13T1710Z-edge-dev3-claude-770-dflow-migration-program.md`.

## Windows notes
- Private workbooks (`/home/ahazan/Dropbox/ai/factory-review.xlsx`, `product_categories.csv`) live in Dropbox; use the Windows Dropbox path. Private worktrees and branches named in the 770 handoff (`codex/770-*`, `claude/770-*`, encrypted recovery evidence mounts) existed only on edge-dev3 and are gone on reinstall; Phase 2/4 are finished so they are not needed.
- Supabase and `gh` access work from Windows; no Linux-only tool is required.

## Next-session prompt
```
Repo: popcre/shared-db (fresh worktree under C:\repos). Read HANDOFF.d/2026-12-06T1955Z-edge-dev3-claude-dflow-canonical-program.md on the GitHub default branch (main); no chat context is assumed. Parent issue: https://github.com/popcre/shared-db/issues/4248. First action: read the latest comments on #4248, #4251, #4709, #4710, #4253 and confirm which of them anyone has started; load the shared-db-change skill; then pick the first unstarted area per the handoff and claim it on its issue.
```
