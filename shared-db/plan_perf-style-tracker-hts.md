---
summary: "Implementation plan to speed up PopDAM Master Data count and profile DesignFlow HTS search using measured fixes only (#7709)."
kind: plan
status: done
read-when: working on style_tracker_rows_with_bridge speed, PopDAM Master Data load time, or HTS RAG search latency
---

# Implementation plan — Master Data page and HTS search speed (#7709)

Issue: https://github.com/popcre/shared-db/issues/7709 ·
Handoff: [HANDOFF.d/20261214T1818Z-edge-dev4-claude-perf-style-tracker-hts.md](HANDOFF.d/20261214T1818Z-edge-dev4-claude-perf-style-tracker-hts.md) ·
Evidence: [measurements.md](docs/verification/perf-style-tracker-hts/20261214T1818Z/measurements.md)

## STATUS

| Step | State | Evidence |
|---|---|---|
| 0. Plan + measurements merged | ✅ done (2026-12-14) | PR #7712, PR #7716, PR #7720; [measurements.md](docs/verification/perf-style-tracker-hts/20261214T1818Z/measurements.md) |
| 1. PopDAM row count from base table | ✅ done (2026-12-14) | `u2giants/popdam3` PR #1994 (merge `44f06b52818aa8ac87620494b629cb4173edc9fa`, unit test `src/test/style-tracker-fetch-count.test.ts`); SQL pre-checks in [production-proof.md](docs/verification/perf-style-tracker-hts/20261214T2031Z/production-proof.md) |
| 2. ~~View RFQ re-key~~ — dropped 2026-12-14 | ✅ decided | timed share ≈ 12 % of a page ([measurements.md §1b](docs/verification/perf-style-tracker-hts/20261214T1818Z/measurements.md)); below the 25 % bar; see §7 |
| 3. ~~Preview proof of step 2~~ — dropped with step 2 | ✅ decided | same as step 2 |
| 4. Production live proof of step 1 | ✅ done (2026-12-14) | Deploy run `49384408700`, live `version.json` `44f06b5`; `License.Style` 13,173 (1,105.5 ms → 141.6 ms admin / 157.7 ms viewer), `Generic.Style` 3,407 (459.9 ms → 54.2 ms admin / 59.2 ms viewer); [production-proof.md](docs/verification/perf-style-tracker-hts/20261214T2031Z/production-proof.md) |
| 5. HTS search profiling on preview | ✅ done (2026-12-14) | Preview (`PREVIEW_PROJECT_REF`) verified 0 rows across `hts_rag`; read-only production profiling across all 3 HTS paths and 5+ query shapes recorded in [hts-profile.md](docs/verification/perf-style-tracker-hts/20261214T2031Z/hts-profile.md) |
| 6. HTS fix decision (fix, or close as "no proven fix") | ✅ decided — no proven fix (2026-12-14) | GiST KNN trigram scan (80–88 % of main shape) cannot switch to GIN without regressing broad queries (`"toy"` = 16,714 matches); FTS + `held_codes` < 20 %; `productWordsLeg` (200 calls) needs table backfill/index unprovable on 0-row preview; [hts-profile.md](docs/verification/perf-style-tracker-hts/20261214T2031Z/hts-profile.md) |

**A fresh session starts at the first ⬜ row.** Re-read Part 3 for that phase before
starting it; production may have changed since 2026-12-14.

---

## Part 1 — Why

### 1. The ultimate goal

Albert (owner, POP Creations) asked to make the shared database faster. Two places are
measurably slow for real people:

- **PopDAM "Master Data" screen** (the style tracker grid). Opening the License.Style sheet
  waits ~3.4 s for the row count and ~3.0 s for each 4,000-row page.
- **DesignFlow HTS ruling search** (customs tariff-ruling lookup). It averages 0.9–1.4 s
  and sometimes takes 57–70 s.

Done means: the Master Data screen's count returns in well under a second (today ~3.4 s,
paid on every sheet open), with **exactly the same number on screen**; and the HTS search either
gets a proven fix or is closed with a written reason why no safe fix exists.
Page loading itself has **no proven safe fix** in this plan (§6, §7); do not promise it.

**If a step conflicts with this goal, the goal wins — stop and flag it on #7709.**
Speed is never worth a changed value on screen, a permission change, or a wrong item match.

### 2. What these applications are

- **shared-db** (`popcre/shared-db`, this repo): owns the structure of the shared
  production Supabase Postgres (project ref `qsllyeztdwjgirsysgai`). Structural changes
  are new files in `supabase/migrations/`, rehearsed on the preview project
  (repository variable `PREVIEW_PROJECT_REF`), then promoted to production automatically
  by `shared-supabase-migrations.yml`. Never run ad-hoc SQL against production.
  Read [`AGENTS.md`](AGENTS.md) and [`docs/agents/current-workflow.md`](docs/agents/current-workflow.md).
- **PopDAM** (`popcre/popdam`, local clone `D:\repos\popdam`): React + Supabase web app.
  Master Data screen code: `src/pages/styles/api.ts` (`fetchRowsPage`, `fetchCount`,
  `fetchStyleRow`); `src/hooks/useOrderList.ts:504` (`fetchLinkCandidates`). Its own
  `AGENTS.md`/`CLAUDE.md` give its branch, test and deploy route — read them first.
- **DesignFlow backend** (`popcre/designflow-backend`, local `D:\repos\dflow_plm\designflow-backend`,
  branch `develop`): Node API; HTS code under `helpers/hts-rag/`
  (`nearest-product-retrieval.js`). Database role `designflow_hts_alsand_worker`.
  Ship with the `dflow-ship` skill (sandbox branch → `develop` → `main`).
- **Grafana Cloud** (`mellowgoat2296.grafana.net`, free tier) now scrapes both Supabase
  projects (main and Oracle). Useful for before/after load graphs; not required.

### 3. What triggered this work

2026-12-14: Albert connected Grafana and asked for errors and performance improvements.
A read-only sweep (evidence file above) found no database errors; it found four
candidate improvements. A Codex second opinion said "measure first, fix only proven items"
and rejected blanket index work. Measurement then proved the two slow paths above.

Reproduce (read-only, any role with SELECT):
`explain (analyze, timing off) select count(id) from public.style_tracker_rows_with_bridge where source_sheet='License.Style';`
→ ~3,400 ms on 2026-12-14.

### 4. Scope

In: steps 1, 4, 5 and 6 below (steps 2–3 were dropped after measurement).

**NOT in this plan:**
- Dropping any of the ~701 "unused" indexes (4.7 GB) or adding indexes on the ~431
  unindexed foreign keys. Rejected; see §7.
- Changing the **ERP item lateral** inside the view (the `... LIMIT 1) erp ON (true)` part).
- Changing the view at all (the RFQ re-key was measured and dropped; §7).
- Vacuum or autovacuum tuning; realtime publication changes; RLS policy rewrites
  (202 `multiple_permissive_policies`, 47 `auth_rls_initplan` advisor findings).
- The Grafana exporter scrape errors (they follow database load; see evidence §3).
- Any index for the retired HTS phrase-only query (see §6).
- PopDAM paging redesign — PopDAM already pages (1,000 + 500 then 4,000 rows).

---

## Part 2 — What we already know

### 5. Current state of the code

- View `public.style_tracker_rows_with_bridge` was last rewritten by
  `supabase/migrations/20261225120502_c4_retire_dam_legacy_lists.sql` (a `DO $view$`
  block that edits `pg_get_viewdef(...)` text and recreates the view). The RFQ part was
  added around `supabase/migrations/20261225091306_dam_master_data_rfq_lookup_index_predicate.sql`
  (which created the partial index `idx_dflow_prod_rfqitem_style_number_normalized`).
  The live definition is the source of truth: read it with
  `select pg_get_viewdef('public.style_tracker_rows_with_bridge'::regclass);`.
- The RFQ part of the live view (verbatim shape):
  `LEFT JOIN LATERAL ( SELECT jsonb_agg(jsonb_build_object('id', per_group.id, 'name', per_group.name, 'linked_at', to_char(...)) ORDER BY per_group.linked_at DESC NULLS LAST, per_group.id DESC) AS rfq_groups FROM ( SELECT g."RFQGroup_id" AS id, ... FROM dflow_prod."RFQItem" i JOIN dflow_prod."RFQGroup" g ON ... WHERE upper(TRIM(BOTH FROM i."rfqItem_style_number")) = upper(TRIM(BOTH FROM (r.row_data ->> 'rfq_code'))) AND NULLIF(TRIM(BOTH FROM (r.row_data ->> 'rfq_code')), '') IS NOT NULL AND i."rfqItem_rfq_group" IS NOT NULL AND NULLIF(TRIM(BOTH FROM i."rfqItem_style_number"), '') IS NOT NULL GROUP BY g."RFQGroup_id", g."RFQGroup_name") per_group) rfq ON (true)`
- PopDAM `fetchCount` (`src/pages/styles/api.ts`, ~line 101) counts **the view**:
  `.from("style_tracker_rows_with_bridge").select("id", { count: "exact", head: true }).eq("source_sheet", sourceSheet)`.
- DesignFlow `helpers/hts-rag/nearest-product-retrieval.js:177-181` already uses the
  indexed expression `to_tsvector('english'::regconfig, plain_phrase || ' ' || coalesce(description_text, ''))`.
- Nothing from this plan is committed except this plan and the evidence file.

### 6. Key findings and root cause (all in the evidence file)

1. **Row count is slow because counting the view runs the ERP lateral for every row**
   (13,173 loops, 3,446 ms). The planner cannot remove a lateral subquery even when no
   column of it is used. The view returns exactly one row per `public.style_tracker_rows`
   row (bridge: 16,580 rows, 16,580 distinct `style_tracker_row_id`; every lateral is
   `LIMIT 1` or an aggregate), so counting the base table gives the same number.
   This is also enforced: `plm.style_tracker_item_bridge_row_unique` is a UNIQUE index
   (checked 2026-12-14 via `pg_index.indisunique`).
2. **The RFQ lateral cannot be cached** (Memoize keyed on the whole `r.row_data` jsonb;
   page: 0 hits / 5,500 misses) — but **timed**, it costs only ~0.035 ms x 5,500 = ~190 ms of a
   1,550 ms warm page (~12 %). Not worth a view rewrite (§7).
3. **Page time is mostly per-row lookups and cold reads:** warm page 1,550 ms vs 3,048 ms on
   the first run; the ERP lateral ~360 ms; `style_groups` pkey lookups ~760 ms in the warm
   run (0.138 ms each, likely cache misses; the table is only 18 MB). None is a proven,
   safe fix today; the ERP lateral is deliberately left alone (§7).
   **`rfq_groups` is never NULL:** the view returns `COALESCE(rfq.rfq_groups, '[]'::jsonb)`
   (`supabase/migrations/20261029162652_masterdata_view_indexed_erp_identity.sql:74`; NULL is
   forbidden by `20260802194000_fix_style_tracker_rfq_groups_timeout.sql`).
4. **HTS:** the phrase-only statement (`to_tsvector($3, p.plain_phrase)`, 1,042 calls,
   2.4 s mean, role `designflow_hts_alsand_worker`) is retired — no current code has it and
   its call count stopped moving. The live slow paths are `hts_rag.hts_rag_search_rulings`
   (two text variants, 1.4 s / 0.9 s mean, max 57 s / 70 s), `hts_rag.hts_rag_nearest_products`
   (1.2 s mean) and the indexed product FTS query (200 calls, 15 s mean). Their inner
   plans could not be read: `supabase_read_only_user` lacks EXECUTE (`42501`).

### 7. Approaches considered and REJECTED

| Approach | Why rejected |
|---|---|
| Drop ~701 `idx_scan = 0` indexes (4.7 GB) | Codex review 2026-12-14 and the precedent in `docs/verification/database-efficiency/20261122T0208Z/unused-index-live-proof.md`: some "unused" indexes serve rare reads or constraints. Not proven to cost anything users feel. |
| Add indexes on 431 unindexed foreign keys | Adds write cost on hot tables; no slow join or delete was shown to need them. |
| Vacuum `asset_tags` / `asset_effective_tags` / `coldlion.change_log` | All under the 20 % autovacuum threshold; no blocker; autovacuum will run. |
| Make PopDAM page the screen | It already pages (`fetchRowsPage`, 1,000 + 500 then 4,000). |
| Rewrite the ERP lateral set-wise | Codex 2026-12-14: risks the ERP identity precedence (division-code match, `source_id`, `id` order; legacy identity rules in `20261029162652_masterdata_view_indexed_erp_identity.sql`) and the fast single-row read. Not in scope. |
| Re-key the RFQ lateral on a normalized code (Codex 2026-12-14 first choice) | Timed with `explain analyze` (timing on) 2026-12-14: ~190 ms of a 1,550 ms page (~12 %), below the 25 % bar. It would also have to rewrite the contract test `supabase/tests/style_tracker_rfq_lookup_index_predicate.sql` (requires an `Index Cond` on `upper(trim(... rfq_code))`), and the CI view reads `dflow."RFQItem"` while production reads `dflow_prod` (GLM-5.4 review). Cost exceeds benefit. |
| Pre-aggregate RFQ groups and join (old design) | Already tried and removed: `20260731230000_style_tracker_rows_rfq_groups.sql` made the first 1,000-row request time out in production (`20260802194000`). |
| GIN index on `to_tsvector('english', plain_phrase)` | The only caller of that expression is retired. Also, a cast alone would not make PostgREST/driver generic plans use a partial expression index; constants must match. |
| Count via `count: "estimated"` or `planned` in PopDAM | Changes the number shown on screen; the goal forbids that. |

### 8. Decisions

Locked (2026-12-14, Claude after two Codex reviews; do not relitigate):
- L1. Fix only measured problems; every fix ships with before/after timing.
- L2. The view's output (columns, types, values, row count, order) must stay identical.
- L3. The ERP lateral is not touched; the view is not changed in this plan.
- L4. No index drops and no blanket index additions. At most one targeted index on an
  `hts_rag` table, and only through the step 6 recipe (preview build-lock and ingest
  write-cost proof, >= 25 % gain, identical results). (Codex Astra review 2026-12-14.)
- L5. Structural changes go through shared-db migrations + preview rehearsal + automatic
  promotion; app changes go through each app's own route.

Open (implementer judges, criteria given in the step):
- O2. Whether HTS gets a fix at all (step 6).

---

## Part 3 — How to build it

Phases: **A** = steps 1 and 4 (Master Data). **B** = steps 5–6 (HTS). A and B are
independent and may run in parallel sessions. Context cut point: between A and B.

### Step 1 — PopDAM counts the base table (PopDAM repo) — `lead-only`

Reason: it changes a number users see; the equality check is a judgment.

1. Pre-check (read-only SQL, production):
   - `select (select count(*) from public.style_tracker_rows) a, (select count(*) from public.style_tracker_rows_with_bridge) b, (select count(*) - count(distinct style_tracker_row_id) from plm.style_tracker_item_bridge) dupes;` → need `a = b` and `dupes = 0`.
   - Production policy check (read-only): `select policyname, roles, qual from pg_policies
     where schemaname='public' and tablename='style_tracker_rows' and cmd in ('SELECT','ALL');`
     must show `{authenticated}` with `qual = true` (it did on 2026-12-14:
     "Authenticated users read style tracker rows"). Anything narrower: stop and flag.
   - The view is deliberately **not** `security_invoker` (owner rights, bypasses RLS;
     `20260729210000_close_anon_read_leaks_in_public.sql:66-85`), so comparing policies
     always "differs" — do not use that. Instead prove the PopDAM role sees the same count:
     `has_table_privilege('authenticated','public.style_tracker_rows','select')` must be true
     (it was on 2026-12-14; grant in `20261009073649_popdam_orderlist_sheets_integration.sql:11`),
     and on **preview** run, inside a rolled-back transaction,
     `set local role authenticated; set local request.jwt.claims = '<claims of a real PopDAM user>';`
     then count both relations per `source_sheet` (pattern in `20260729210000...sql:196-198`).
     Counts must be equal for every sheet. If not, **stop and flag on #7709** (do not change RLS).
2. Edit `src/pages/styles/api.ts` `fetchCount`: `.from("style_tracker_rows")` instead of
   the view; keep `select("id", { count: "exact", head: true })` and `.eq("source_sheet", sourceSheet)`.
   Add a one-line comment: the view is one row per base row; counting the base table avoids
   running the view's per-row lookups.
3. Behavior when done: same count, returned in milliseconds.
4. **You'll know it worked when:** PopDAM's unit/type check passes; in the running app
   the License.Style sheet shows 13,173-ish (the current production count) and the network
   request for the count returns in < 300 ms (browser devtools or Grafana).

### Steps 2–3 — dropped

Measured and rejected on 2026-12-14 (§6 item 2, §7). Do not implement.

### Step 4 — Production live proof of step 1 — `lead-only`

**Before** deploying step 1, open the PopDAM Master Data screen and record each sheet's
displayed count alongside its count-request latency from the browser network panel.
After deployment, repeat both measurements for every sheet. Each displayed count must
match its recorded count and each count request must return in < 300 ms. Record both
sets of measurements in `docs/verification/perf-style-tracker-hts/<UTC>/production-proof.md`
and tick the #7709 checklist.

### Step 5 — HTS profiling on preview — `lead-only`

Reason: needs judgment about representative inputs.

0. Access: the read-only MCP cannot reach preview (`docs/agents/standing-facts.md:53-55`).
   Use the preview database connection from 1Password vault `vibe_coding`
   (search "preview" + "shared supabase"; never print it) with `psql`. Profiling as the owner
   role is representative: the functions are `SECURITY DEFINER`, `STABLE`
   (`20261101000005...:140-143`).
1. First run `select extensions.similarity('a','a');` in the session (the pass function's
   pinned trigram setting errors otherwise; `20261225152605...:7-9,56`). Build the `tsquery`
   the way the outer function does (`20261101000005...:149`). Profile the main production
   shape first: **no chapters, no embedding** (`designflow-backend/helpers/hts-rag/nearest-product-retrieval.js:154`).
   For embedding cases, take a stored vector from `hts_rag` (e.g. a ruling product's
   `phrase_embedding`), never an invented one. **`EXPLAIN` of a function call shows only a
   Function Scan and hides the scans inside** (these SQL functions are not inlined), so profile
   the inside: either (a) in the preview session run `LOAD 'auto_explain'; SET
   auto_explain.log_min_duration = 0; SET auto_explain.log_analyze = on; SET
   auto_explain.log_nested_statements = on;` and read the nested plans from the preview
   Postgres logs, or (b) copy each function body's SQL (from `pg_get_functiondef`) and run
   `explain (analyze, buffers)` on it with the same inputs and the same `SET` options the
   function pins (`proconfig`, e.g. `search_path = ''`, the trigram threshold). Profile
   `hts_rag.hts_rag_search_rulings` and `hts_rag.hts_rag_search_rulings_pass` for 5 real query shapes: with and without `p_chapters`, with and without
   `p_query_embedding`, one broad query ("toy"), one narrow ("ceramic mug with decal").
   Take query texts from DesignFlow test fixtures or logs, not invented.
2. Also profile `hts_rag.hts_rag_nearest_products` and the product FTS statement in
   `designflow-backend/helpers/hts-rag/nearest-product-retrieval.js:177`.
3. Record plans and times in `docs/verification/perf-style-tracker-hts/<UTC>/hts-profile.md`.
4. **You'll know it worked when:** each slow path has a named dominant plan node
   (e.g. "seq scan on X", "ts_rank_cd over N rows") with its share of runtime.

### Step 6 — HTS fix decision — `lead-only`

Criteria: a fix is in scope only if it (a) targets the dominant node from step 5,
(b) keeps result ranking identical on the 5 profiled queries plus DesignFlow's HTS test
suite, (c) needs no new index on `hts_rag_ruling_products` during active ingest, or if it
does, proves build lock and ingest write cost on preview first. If no fix meets this,
write "no proven fix" with the reason on #7709 and close the HTS part.

Proof recipe for any fix: (1) a new migration with a plain-SQL raising test (§10), or a
DesignFlow code change shipped via the `dflow-ship` route; (2) on preview, median of 3 runs
for each of the 5 profiled queries before and after, with identical result lists and order;
(3) keep the fix only if the main shape (no chapters, no embedding) gets **at least 25 %
faster** and no profiled query gets slower by more than 10 %; otherwise revert before
promotion; (4) collect production proof without EXECUTE rights (the read-only user lacks
them, measurements.md §2). **Before release**, identify the statements for the affected HTS
operation, capture `calls`, `total_exec_time`, and `pg_stat_statements_info.stats_reset` at both
ends of a baseline window of at least 24 h, and verify DesignFlow's request logs identify
query shape and duration. Save the baseline request timings before release. After release,
collect the same measurements over an equal window. For a query rewrite, measure the old
statements in the baseline and the replacement statements after release for the same
operation. Compute the **mean** (Δ total_exec_time ÷ Δ calls) from matching statement entries
within each window. Require calls in each window and an unchanged `stats_reset` within each
window. Compare the **tail** (p95 and max) from DesignFlow's request logs for the same
operation and query shape in both windows. Record both in
`docs/verification/perf-style-tracker-hts/<UTC>/hts-production-proof.md`.

### 9b. Helper use

All steps are `lead-only`. Mechanical sub-tasks a helper may do, each with a
**stop-and-ask trigger**:
- Copy the evidence-file SQL into the proof files and run it read-only, returning raw output
  — stop and ask if any number differs from the evidence file by more than 20 %.

### 10. Tests required

- No new database test in phase A (no migration). If step 6 adds a migration, its test is a
  plain SQL script under `supabase/tests/` that raises on failure (`do $$ ... raise exception`),
  like `supabase/tests/style_tracker_rfq_lookup_index_predicate.sql` — this repo has no pgTAP;
  CI runs each file with `psql -v ON_ERROR_STOP=1` (`.github/workflows/database-contract-tests.yml`).
- PopDAM: a unit test that `fetchCount` queries `style_tracker_rows` with the `source_sheet` filter.
- Existing that must stay green: the full `supabase/tests` suite; `SQL migration guards`;
  PopDAM's own test/typecheck command (from its `AGENTS.md`); DesignFlow HTS tests if step 6 changes code.

### 11. Constraints and gotchas

- Never hand-edit `types/database.types.ts`; regenerate via the generate-database-types
  workflow (the view's columns do not change, so it should be a no-op).
- New migration file only; never edit a migration already applied.
- Rollback = a new forward migration restoring the previous view text (keep a copy in the
  migration's comment header).
- The view is rewritten by text replacement — if `pg_get_viewdef` output differs from the
  text in §5 (another migration changed it), re-read it and adapt; never force.
- `row_data ->> 'rfq_code'` comes from imported sheets: values may have spaces, mixed case,
  or be absent — covered by tests in step 2.3.
- Grafana scrape errors rise during heavy queries; ignore them during proofs.
- Times in human-facing notes are EST/EDT.
- Sign GitHub posts with `$AI_GH_SIGNATURE`.

### 12. Access and environment

- Supabase MCP (read-only user on production) and the preview lane workflows.
- `gh` authenticated as `u2giants` for `popcre/*`.
- Grafana Cloud connector (read; admin role) for before/after load graphs.
- Step 5 needs the preview database connection (1Password vault `vibe_coding`, by location
  only; load the `secrets-to-1password` skill). Nothing else needs a secret.
- A migration (only if step 6 calls for one) must reserve its version per
  `docs/agents/standing-facts.md:41-46` (the tree already holds `20261225...` files; a wall-clock
  timestamp would be backdated), claim its objects on #7709 first
  (`docs/agents/current-workflow.md:77-79`), and keep schema names out of text anchors
  (CI uses `dflow`, production `dflow_prod`).

---

## Part 4 — Landing it

### 13. Definition of done, risks, open questions

Done when: steps 1, 4, 5 and 6 are ✅ with artifacts; PopDAM change merged and deployed
(SHA verified on its host); **if** step 6 produced a migration, it is promoted to production
with its proof (step 6 recipe); proofs committed;
#7709 checklist ticked including "live proof"; this plan's status set to `done`; the
handoff file removed or marked complete.

Risks: (1) the count differs for a user because the view and table have different access
rules — guarded by the role-exercised count in step 1; (2) preview data is smaller than
production, so HTS timings there may differ — say so in the profile and confirm any fix on
production in its own live proof.

Open: whether HTS has a safe fix (step 6).

### Self-audit (2026-12-14)

1. *Could a fresh session execute this without asking?* Yes — goal §1, apps and paths §2,
   current code §5, measured causes §6, each step names files, SQL, access and a gate §9, §12.
   Re-audited after the Codex Astra review (2026-12-14: function-body profiling, production
   proof without EXECUTE, L4 wording, PopDAM before-latency) and after the GLM-5.4 review (2026-12-14): its four blocking findings are resolved by
   dropping steps 2–3 (RFQ share measured at ~12 %), the `[]` fact (§6), the plain-SQL test
   rule (§10) and the preview access note (§12).
2. *Does it carry the background, including what was ruled out?* Yes — §3 trigger, §7 table
   of seven rejected approaches with reasons, §8 locked decisions.
3. *Is the goal clear enough to steer when a step is wrong?* Yes — §1 states "same data, faster;
   speed never beats a changed value", and steps 3 and 6 give stop criteria.

## Lead launch prompt

```text
You are the lead session for popcre/shared-db plan_perf-style-tracker-hts.md (issue #7709).
Read, in order: AGENTS.md, docs/agents/current-workflow.md, plan_perf-style-tracker-hts.md
(STATUS first), docs/verification/perf-style-tracker-hts/20261214T1818Z/measurements.md.
Work in your own git worktree from origin/main; declare `ai-task-gates start --class shared-db`
before the migration, and work in PopDAM per its own AGENTS.md.
Do every step yourself (all are lead-only). Your helper is your own tool's smaller model —
Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash
for Mimo Pro. Never a full-strength model. Give it only the sub-tasks in plan §9b. Helper
rules: return finished work or an evidenced blocker; no design decisions; no merges or posts;
ask you when a stop-and-ask trigger fires; taken back after 30 minutes stuck.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
You check yourself: step 1 pre-check, step 4 production proof, step 5 profiles,
step 6 decision. Update the STATUS table with an artifact for every ✅.
```
