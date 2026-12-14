---
summary: "HTS search profiling (2026-12-14): preview empty check, production read-only inner plans, dominant nodes, and step 6 'no proven fix' decision (#7709)."
kind: proof
status: current
read-when: checking step 5 HTS profiling results or why step 6 closed as no proven fix (#7709)
---

# DesignFlow HTS search profiling and step 6 verdict (2026-12-14)

Issue: https://github.com/popcre/shared-db/issues/7709 ·
Plan: [`plan_perf-style-tracker-hts.md`](../../../plan_perf-style-tracker-hts.md) ·
Prior measurements: [`20261214T1818Z/measurements.md`](../20261214T1818Z/measurements.md)

## 1. Non-production data availability check (3:22–3:25 PM EST)

Before profiling, row counts were checked on both non-production databases:

| Database | `hts_rag_rulings` | `hts_rag_ruling_products` | `hts_rag_product_embeddings` | `hts_rag_ruling_codes` |
|---|---:|---:|---:|---:|
| Preview (`PREVIEW_PROJECT_REF`) | 0 | 0 | 0 | 0 |
| DesignFlow non-prod (`designflow-nonprod`) | 0 | 0 | 0 | 0 |
| Production (shared production project, `ai_readonly_reader`) | 222,672 | 326,519 | 281,973 (`te3s-768-v1`) | 1,464,742 |

Because preview holds zero rows in all `hts_rag` tables, preview cannot produce representative plans, prove a >= 25 % latency reduction, or prove index build-lock/write-cost behavior. All profiling below was executed **read-only** against production (shared Supabase production project):
- Function timings: `designflow_hts_alsand_worker` inside `BEGIN READ ONLY; ... COMMIT;` over session pooler port 5432.
- Function-body `EXPLAIN (ANALYZE, BUFFERS)` plans: `ai_readonly_reader` (`BEGIN READ ONLY`) and Supabase read-only query API (`read_only: true`, role `supabase_read_only_user`).

Query texts were drawn from DesignFlow's pilot fixtures (`designflow-backend/config/hts-rag-pilot-fixtures.js`) plus the plan's broad/narrow pair (`"toy"`, `"ceramic mug with decal"`). Stored vectors were read from `hts_rag.hts_rag_ruling_products.phrase_embedding` and `hts_rag.hts_rag_product_embeddings.embedding` (never invented).

## 2. `hts_rag.hts_rag_search_rulings` and `hts_rag_search_rulings_pass`

### Historical context (`pg_stat_statements`)

`extensions.pg_stat_statements_info.stats_reset` is `2026-11-22 00:04 EST`. Migration `20261225152605_hts_rag_ruling_search_fast_vague_phrases.sql` (issue #7269, PR #7283) was promoted to production on **2026-11-30 12:06 AM EST** — eight days after `stats_reset`. The 1.4 s mean and 57–70 s max in `pg_stat_statements` therefore include pre-#7269 calls on the old GIN index (`hts_rag_rulings_subject_trgm_active_idx`: 97,065 scans vs new GiST KNN index `hts_rag_rulings_subject_trgm_gist_idx`: 13,866 scans).

### End-to-end timings (live production, `BEGIN READ ONLY`, `limit = 200`, `min_pass1 = 5`)

| Query shape | Chapters | Embedding | R1 (ms) | R2 (ms) | R3 (ms) | Warm median (ms) |
|---|---|---|---:|---:|---:|---:|
| `"toy"` (main shape, broad) | `null` | `null` | 3,856.3 | 749.7 | 726.5 | **738.1** |
| `"ceramic mug with decal"` (main shape, narrow) | `null` | `null` | 1,342.2 | 508.8 | 571.8 | **540.3** |
| `"cotton tote bag"` (main shape, fixture) | `null` | `null` | 2,372.0 | 1,128.6 | 679.2 | **903.9** |
| `"ceramic mug with decal"` (small scope <= 2,500) | `['69']` | `null` | 428.3 | 467.0 | 453.1 | **453.1** |
| `"cotton tote bag"` (large scope > 2,500) | `['42','63']` | `null` | 5,012.4 | 1,161.7 | 1,237.8 | **1,199.8** |
| `"ceramic mug with decal"` (with stored `phrase_embedding`) | `null` | stored `halfvec` | 710.0 | 543.2 | — | **~543** |

### Inner-plan decomposition (`EXPLAIN (ANALYZE, BUFFERS)`)

| Component inside `hts_rag_search_rulings` / `_pass` | Measured time | Share of main-shape warm runtime | Plan node |
|---|---:|---:|---|
| FTS branch (`all_hits` + `most_hits` + `fts`, capped at 300 rows) | **57.7–81.4 ms** | **~7–14 %** | `Bitmap Index Scan` on `hts_rag_rulings_search_tsv_active_idx` + `Index Only Scan` on `hts_rag_ruling_scope_labels_version_idx` (420–245 shared reads unscoped; 65.4 ms scoped ch 69) |
| Outer `held_codes` aggregation (100 rows) | **36.1 ms** | **~4–7 %** | `Index Only Scan` on `hts_rag_ruling_codes_uq` + `hts_rag_rulings_scope_cover_idx` |
| `vec` branch (only when `p_query_embedding` is non-null) | **309.6 ms** | **0 %** on main shape (`null` emb) | `Index Scan` on `hts_rag_ruling_products_phrase_hnsw_idx` (201.3 ms) + `scope_labels` anti-join (98.5 ms) |
| **`trgm` branch (`trgm_unscoped` / `trgm_scoped_large`) — DOMINANT NODE** | **~450–1,050 ms** | **~80–88 %** | GiST KNN `Index Scan` (`<->>`, `FETCH FIRST 200 ROWS WITH TIES`) on `hts_rag_rulings_subject_trgm_gist_idx` (`gist_trgm_ops(siglen=64)`, 48 MB) |

### Trigram selectivity check (why replacing GiST KNN with GIN fails Step 6)

Measured on all 222,672 active non-revoked rulings using the exact boilerplate-stripped subject expression (`hts_rag_trgm_subject(subject) %> query`, `pg_trgm.word_similarity_threshold = 0.4`):

| Query | Matching active rulings |
|---|---:|
| `"ceramic mug with decal"` | 165 |
| `"classic group"` | 440 |
| `"ceramic mug"` | 1,502 |
| `"cotton tote bag"` | 3,592 |
| `"plastic"` | 6,766 |
| `"toy"` | **16,714** |

A GIN index cannot execute KNN ordering (`<->>`): switching `trgm_unscoped` from GiST KNN back to GIN would force heap-fetching and sorting 3,592–16,714 rows on common queries (`"cotton tote bag"`, `"plastic"`, `"toy"`), regressing broad queries far beyond Step 6's 10 % regression limit (reintroducing the #7269 timeout class). Conversely, tightening the similarity threshold or dropping `WITH TIES` would alter results (violating Step 6 criterion (b) and Locked Decision L2).

## 3. `hts_rag.hts_rag_nearest_products`

Profiled with a stored `te3s-768-v1` embedding (`limit = 600`, `hnsw.ef_search = 400`, `hnsw.iterative_scan = relaxed_order`):

- **Unscoped (`p_scope_chapters = null`, main production shape):**
  - Function calls: R1 **7,233.4 ms** (cold 543 MB HNSW index) → R2 **256.0 ms**, R3 **248.0 ms** (warm).
  - Body `EXPLAIN (ANALYZE, BUFFERS)`: **3,106.2 ms** (cold/partial-cache) — **dominant node is `Index Scan using hts_rag_product_embeddings_hnsw_idx` at 2,856.2 ms (92.0 % of runtime, 5,151 shared reads)**; `Memoize → hts_rag_rulings_scope_cover_idx` 192 ms (6.2 %); `scope_labels` anti-join 21 ms (0.7 %); `hts_rag_ruling_products_pkey` 31 ms (1.0 %).
  - Reducing `hnsw.ef_search` or disabling `iterative_scan` alters approximate nearest-neighbor recall/ordering (violates identical results).
- **Chapter-scoped (`p_scope_chapters = ARRAY['69']`, `limit = 600`):**
  - Inline literal body `EXPLAIN (ANALYZE, BUFFERS)` (ch-69 mug embedding): **1,313.8 ms** (`Parallel Bitmap Heap Scan` on `hts_rag_ruling_products_active_chapter_idx`, 2,492 rows → `hts_rag_product_embeddings_pkey`, 1,012 ms = 77 % → `Top-N heapsort`).
  - Parameterized function call (non-ch-69 embedding): **50,516.2 ms** cold / **20,018.5 ms** warm (only 35 rows returned), because the parameterized plan chooses the HNSW iterative scan over all 281,973 rows and discards non-ch-69 rows until hitting `hnsw.max_scan_tuples`. This is a separate parameterized-plan behavior that does not affect the unscoped main shape and cannot be preview-proven with 0 preview rows.

## 4. `productWordsLeg` (`designflow-backend/helpers/hts-rag/nearest-product-retrieval.js:177`)

Profiled read-only on production (`ai_readonly_reader`, `BEGIN READ ONLY`, 326,519 rows in `hts_rag_ruling_products`; 200 calls in `pg_stat_statements`):

| Query | Total (ms) | Matched rows | Heap blocks | Bitmap Heap Scan (ms / %) | `HashAggregate` + `to_tsvector` + `ts_rank_cd` (ms / %) |
|---|---:|---:|---:|---:|---:|
| `"toy"` | 897.0 | 5,378 | 4,521 | 529.2 (59.0 %) | 364.6 (40.6 %) |
| `"ceramic mug with decal"` | 858.2 | 3,364 | 2,923 | 604.6 (70.4 %) | 248.9 (29.0 %) |
| `"ceramic figurine"` | 601.7 | 3,709 | 3,180 | 222.8 (37.0 %) | 376.2 (62.5 %) |
| `"vacuum insulated bottle"` | 743.6 | 6,267 | 5,314 | 138.5 (18.6 %) | 602.3 (81.0 %) |
| `"cotton tote bag"` (cold) | **7,611.6** | **48,835** | **25,619** | 3,878.3 (50.9 %) | 3,720.1 (48.9 %) |
| `"cotton tote bag"` (warm) | **5,317.2** | **48,835** | **25,619** | 1,041.7 (19.6 %) | **4,260.2 (80.1 %)** |

**Dominant nodes:** (1) OR-expanded `plainto_tsquery` matches 3,364–49,849 product rows (`Bitmap Heap Scan` over 2,923–25,619 blocks), and (2) `HashAggregate` recomputes `to_tsvector('english', plain_phrase || ' ' || coalesce(description_text, ''))` from scratch for `ts_rank_cd(...)` on every matched row because no stored `tsvector` column exists (29–81 % of runtime).

Changing the OR `tsquery` changes ranking (forbidden by Step 6 criterion (b)). Adding a stored `tsvector` column + replacement GIN index on `hts_rag_ruling_products` requires a table backfill + new index on an actively ingested 1.3 GB table whose build lock and write cost **cannot be proven on preview** (0 preview rows, violating Step 6 criterion (c) and L4), and it does not speed up the main shape (`hts_rag_search_rulings`, 60,727 calls vs 200 calls for `productWordsLeg`).

## 5. Step 6 decision — **No proven fix**

No change meets all Step 6 gates (`>= 25 %` faster on the main unscoped `hts_rag_search_rulings` shape, `<= 10 %` regression on any profiled query, identical result lists/order, and preview-proven build/write safety):

1. **`hts_rag_search_rulings` (main shape):** 80–88 % of warm runtime sits in the GiST KNN trigram scan intentionally introduced on 2026-11-30 (#7269) to stop vague-phrase timeouts; GIN regresses broad queries (`"toy"` matches 16,714 rows), and changing thresholds/tie rules changes results. FTS (58–81 ms) and `held_codes` (36 ms) together are < 20 % of runtime.
2. **`hts_rag_nearest_products` (unscoped):** 92 % of cold runtime is the 543 MB HNSW scan (248–256 ms warm); tuning `ef_search`/`iterative_scan` changes results.
3. **`productWordsLeg` (200 calls):** requires either a ranking change or a stored `tsvector` column + GIN index on `hts_rag_ruling_products` that cannot be lock/write-cost proven on an empty preview database and does not accelerate the main shape.

Closing the HTS portion of #7709 as **"no proven fix"**.
