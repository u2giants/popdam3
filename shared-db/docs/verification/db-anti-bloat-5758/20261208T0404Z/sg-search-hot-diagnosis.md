---
summary: "Why public.style_guide_search_documents shows 0% HOT updates: every writer changes an indexed column by design, no-op guards already exist, and the write rate is ~0.0008 updates/row/day. The 70% HOT gate is unreachable without un-indexing search columns; no migration is warranted."
kind: proof
status: done
read-when: deciding whether the #5758 Step 4 HOT gate on PopSG search documents needs more work
---

# PopSG search documents — 0% HOT diagnosis (read-only production survey)

Read 2026-12-07 10:31 PM – 11:04 PM EST (2026-12-08T03:31Z – 04:04Z) through
the Supabase MCP read-only user, pointed at `https://qsllyeztdwjgirsysgai.supabase.co`
(production). SELECT-only; nothing was written. Follows
[../20261208T0313Z/after-30d.md](../20261208T0313Z/after-30d.md) section C
(312,643 updates, 0 HOT; gate ≥ 70%).

## Verdict

**≥ 70% HOT is impossible on this table without a design change, and that
change is not worth making.** Every write path changes at least one indexed
column, so PostgreSQL can never take the HOT path for it. None of the updates
are no-op rewrites. The write rate is far below the level where HOT matters.

## Counters

| reading (EST) | n_tup_upd | n_tup_hot_upd | n_tup_newpage_upd | n_dead_tup |
|---|---|---|---|---|
| 2026-12-07 10:31 PM | 312,643 | 0 | 151,201 | 529 |
| 2026-12-07 10:34 PM (window start) | 312,643 | 0 | — | — |
| 2026-12-07 11:04 PM (window end) | 312,643 | 0 | 151,201 | — |

Fresh 30-minute window: **0 updates**. Last autovacuum 2026-11-27 7:06 PM EST;
only 529 dead tuples since (the table's own vacuum threshold is 2,000).
Rows changed in the last 24 h: 106 `document_updated_at` and 105
`embedding_updated_at`, all between 9:00 and 10:07 PM EST on 2026-12-07 (one
crawl-sync burst; each changed document was then re-embedded). Since
2026-11-28: 440 document changes and 385 embedding changes. Rate ≈ 0.0008
updates per row per day (249,345 live rows). The weekly health check (#5886)
only flags HOT < 50% above 0.2 updates per row per day — 250× this rate.

The 312,643 cumulative updates are history: the 2026-11-27 bulk rebuild
(59,430 document changes) and the re-embedding that followed
(`upsert_sg_search_embedding`: 104,157 calls since the 2026-11-22
`pg_stat_statements` reset).

## Every writer, and the indexed column it changes

The app (popdam `apps/image-embed-worker`) writes only through the RPCs below;
no app code updates the table directly.

| writer | columns changed | indexed column hit | no-op guard |
|---|---|---|---|
| `refresh_style_guide_matviews` (hourly cron, upsert) | all document fields, `content_sha256`, `search_vector`, `document_updated_at`, embedding reset on content change | `search_vector` (GIN), `document_updated_at` (6 btree), `is_active`/`content_sha256`/`embedding` (partial-index predicates) | candidates pre-filtered to rows whose `source_identity`, `is_active` or `thumbnail_url` differ |
| `upsert_sg_search_embedding` (embed worker) | `embedding`, `embedding_model`, `embedding_updated_at` | `embedding` (HNSW; also predicate of 6 partial indexes) | writes only when vector or model differ (#5758 D2) |
| `popsg_rebuild_vision_tag_cache_batch`, `popsg_stale_tag_rebuild_job` | `tag_names`, `search_vector`, `content_sha256`, `document_updated_at` | `search_vector`, `document_updated_at` | `d.tag_names is distinct from f.tag_names` |
| `complete_style_guide_pdf_text(_v2)` | `pdf_text_*`, `search_vector`, `document_updated_at` | `search_vector`, `document_updated_at` | runs only after a real claim completes (new text) |
| `reconcile_stale_sg_files_batch` | `is_active`, `document_updated_at` | `is_active` (predicate), `document_updated_at` | only files that just went inactive |

Queue/lease state already lives in `style_guide_search_embedding_jobs`
(Step 4 done; that table's 2 updates were both HOT).

## What would be needed for ≥ 70%, and why it is not recommended

Fillfactor alone cannot help: HOT also requires that no indexed column
changes. Dropping unused indexes cannot help either: `search_vector` (GIN,
2,056 scans) and `embedding` (HNSW, the semantic search) are what search is
for, and they change on every write.

The design change that would raise the ratio is splitting the table in two:
move `embedding`, `embedding_model`, `embedding_updated_at` and the HNSW
index to a narrow `public.style_guide_search_embeddings` keyed by
`style_guide_file_id`. Even then, the remaining document updates still change
`search_vector`, so each table would still be near 0% HOT — the split only
avoids rewriting the 768-dim vector when text changes. At ~200 updates a day
it saves nothing measurable, and it would rewrite every PopSG search function.
By the plan's own Step 4 criterion (split only where updates/day > 10% of
rows/day on a table with ≥ 6 indexes) this table is at 0.08% — **the split
is not warranted.**

Recommendation for #5758: retire the ≥ 70% HOT gate for this table and keep
the weekly rate-qualified HOT rule (#5886) as its monitor.

Side note, no action here: five indexes show 0 scans
(`idx_sg_search_documents_claim_pending` 58 MB, `_meter_pending` 13 MB,
`_meter_unidentified`, `_meter_exhausted`, `_meter_errored`). They index the
frozen legacy queue columns and are already scheduled to go with those columns
in the Step 4 legacy-column release
([index-usage-snapshot-2](../20261120T1409Z/index-usage-snapshot-2.md)).
Dropping them would not change the HOT ratio.
