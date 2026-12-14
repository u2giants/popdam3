---
summary: "Read-only production measurements (2026-12-14) behind plan_perf-style-tracker-hts.md: style tracker view timings, HTS search statement stats, and items needing no action."
kind: evidence
status: current
read-when: checking why the style tracker or HTS performance fixes were chosen
---

# Style tracker + HTS performance measurements — 2026-12-14

Read-only measurements on production project `qsllyeztdwjgirsysgai`, taken
2026-12-14 11:30 AM–1:20 PM EST by Claude (session sweet-williamson-c1486f, edge-dev4)
with the Supabase MCP (`supabase_read_only_user`) and Grafana Cloud. `pg_stat_statements`
counters run since 2026-11-22 00:04 EST (`extensions.pg_stat_statements_info.stats_reset`).
Every query below can be re-run read-only.

## 1. Style tracker view `public.style_tracker_rows_with_bridge`

Caller: PopDAM (`popcre/popdam`) `src/pages/styles/api.ts` — `fetchRowsPage`
(filters `source_sheet`, orders `source_row_number desc`, ranges of 1,000 + 500 then
4,000 rows), `fetchCount` (`select id, count: exact, head: true` + `source_sheet`),
`fetchStyleRow` (one row by id); `src/hooks/useOrderList.ts` `fetchLinkCandidates`
(`ilike sku`, limit 50).

pgss: the PostgREST select on the view — 18,309 calls, mean 2,511 ms, max 7,997 ms.

| Query (admin role, `explain (analyze, timing off)`) | Rows | Time |
|---|---|---|
| `select * … where id = <one id>` | 1 | 10 ms |
| `select * … where source_sheet='License.Style' order by source_row_number desc offset 1500 limit 4000` | 4,000 | 3,048 ms (first run, cold cache; warm re-run 1,550 ms, §1b) |
| `select count(id) … where source_sheet='License.Style'` | 13,173 | 3,446 ms |
| `select * …` (whole view) | 16,580 | 4,948 ms |

Plan facts:
- **RFQ lateral** (`LEFT JOIN LATERAL ( … jsonb_agg … ) rfq`): Memoize `Cache Key: r.row_data`
  (the whole jsonb). Page query: Hits 0 / Misses 5,500, 6.2 MB. Whole view: 9 hits /
  16,571 misses. Only rows with non-empty `row_data->>'rfq_code'` reach the RFQItem index
  (477 of 5,500 on the page; 2,934 of 16,580 overall). The one-time filter still costs an
  Aggregate + Sort + HashAggregate node per row.
- **ERP lateral** (`… LIMIT 1) erp ON (true)`, `Append` over `plm.item i` and
  `legacy_erp_item_identity l2 → plm.item p2` sorted by division match): runs once per row
  (5,500 on the page, 13,173 in the count). It also runs in `count(id)` because the planner
  cannot drop a lateral subquery.
- Count of `public.style_tracker_rows where source_sheet='License.Style'` = 13,173, equal to
  the view count (each base row yields exactly one view row: the bridge has one row per
  style row, `idx_style_tracker_item_bridge_row`, and every lateral is `LIMIT 1`/aggregate).

## 1b. Timed page (timing on), 2026-12-14 ~1:40 PM EST

Same page query with `explain (analyze, costs off, summary)` (warm): 1,550 ms total.
RFQ Memoize node 0.035 ms x 5,500 loops = ~190 ms (~12 %); ERP lateral ~360 ms;
`style_groups_pkey` lookups 0.138 ms x 5,500 = ~760 ms. First (cold) run of the same query:
3,048 ms. View column `rfq_groups` is `COALESCE(rfq.rfq_groups, '[]'::jsonb)`.
`plm.style_tracker_item_bridge_row_unique` is UNIQUE; view `reloptions` is NULL
(not security_invoker); `has_table_privilege('authenticated','public.style_tracker_rows','select')` = true; production
SELECT policy "Authenticated users read style tracker rows" is `TO authenticated USING (true)`.

## 2. HTS RAG (`hts_rag` schema)

| pgss statement (role) | Calls | Mean | Max |
|---|---|---|---|
| `select * from hts_rag.hts_rag_search_rulings($1, cast($2 as text[]), $3, $4, $5)` | 34,632 | 1,387 ms | 57,216 ms |
| same, second text variant | 26,095 | 914 ms | 70,564 ms |
| `select ruling_number from hts_rag.hts_rag_nearest_products(…)` | 14,072 | 1,217 ms | 21,258 ms |
| product FTS on `to_tsvector('english', plain_phrase||' '||coalesce(description_text,''))` (matches index) | 200 | 15,077 ms | 74,632 ms |
| product FTS on `to_tsvector($3, p.plain_phrase)` (no matching index) — role `designflow_hts_alsand_worker` | 1,042 | 2,373 ms | 11,852 ms |

- The 1,042-call statement is **retired**: its call count did not change between
  ~11:50 AM and 1:15 PM EST, and no branch of `popcre/designflow-backend`
  (`origin/develop`, `origin/main`, `origin/sandbox-albert`) or any other local POP repo
  contains it. Current code `helpers/hts-rag/nearest-product-retrieval.js:177-181` uses the
  indexed expression. No index is needed for it.
- `supabase_read_only_user` has no EXECUTE on `hts_rag.hts_rag_search_rulings`
  (`42501`), so its inner plan could not be profiled here.
- Indexes `hts_rag_ruling_products_phrase_trgm_idx` and `…_phrase_hnsw_idx` show
  `idx_scan = 0`.

## 3. Checked and needing no action

- Dead rows: `asset_tags` 13.0 %, `asset_effective_tags` 8.5 %, `coldlion.change_log`
  ~9 % (951,255 real rows) — all under the default 20 % autovacuum scale factor;
  no transaction older than 0 s, no prepared transactions.
- Realtime: both replication slots active, lag 56 B / 0 B. The WAL poll statement is
  12.6 % of total statement time (82,748 s of 655,774 s) but realtime's own WAL is
  0.005 % (see `docs/verification/database-efficiency/20261118T042200Z/wal-realtime-attribution.md`).
- Grafana exporter scrape errors on the main project: 9.2 % of scrapes over 24 h;
  scrapes that error average 24.0 s vs 8.1 s for good ones. Oracle project
  (`eqccjfbyrywsqkxxpjvg`): 0 errors, 1.3 s scrapes.
