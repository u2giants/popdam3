---
summary: "Read-only audit of the whole shared production database on December 24, 2026: 21 findings, a score, a phased roadmap, and one planned issue per finding."
kind: proof
status: done
read-when: Choosing database performance, storage, indexing, integrity or capacity work, or checking whether a database problem is already known.
---

# Full database audit, December 24, 2026

This audit read the live production database, its error log and this repository. It changed nothing in the database.
Each finding has its own issue with a full implementation plan. Open work is registered in [the audit handoff](../../../../HANDOFF.d/2026-12-24T1755Z-edge-dev-claude-full-database-audit.md).

**Period covered.** The server restarted on December 14, 2026 at 5:42 PM EST, so counters cover about 10 days. Error-log figures cover 24 hours. A "never used" index means not used in those 10 days.

## 1. Executive summary

**Overall health: 7 out of 10.** The base is sound: no deadlocks, no broken indexes, 99.17% of reads served from memory, healthy transaction-age and replication figures, and tightly controlled structure changes. Points are lost because one live page is broken by a permission change, avoidable background work uses a large share of a small server, and several failures happen every day without anyone being told.

### Five highest-impact issues

1. **PopCRM's Overview page is refused by the database** for every user since a permission clean-up (finding 1, [popcre/shared-db#8152](https://github.com/popcre/shared-db/issues/8152)).
2. **Oracle opens unlimited connections** to record AI health; about 20,000 a day are refused and the records are lost (finding 2, [popcre/shared-db#8153](https://github.com/popcre/shared-db/issues/8153)).
3. **Statistics monitoring writes about 310 GB of temporary files a day**, after a temporary test setting was left in place (finding 3, [popcre/shared-db#8154](https://github.com/popcre/shared-db/issues/8154)).
4. **DesignFlow lookups read whole tables** because four tables lack the right index: about 7.8 billion row reads in 10 days (finding 6, [popcre/shared-db#8157](https://github.com/popcre/shared-db/issues/8157)).
5. **The nightly ColdLion load rewrites every row**, changed or not: about 3.7 million rewrites in 10 days (finding 7, [popcre/shared-db#8158](https://github.com/popcre/shared-db/issues/8158)).

### Quick wins and longer-term work

- **Quick wins:** findings 1, 2, 3, 4, 5, 6, 11, 21. Each is small and low risk. The statistics setting also needs one short planned restart.
- **Longer term:** findings 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20. These need measurement, data repair or design choices first.

### What is healthy

- No invalid indexes, no deadlocks, no disabled triggers, and replication lag of a few kilobytes.
- Row security, function permissions and view access were reviewed in the November programme (#2326). Finding 1 is the one regression found from it.
- Tables without a primary key are nearly all archives or backups.
- Structure is changed only by reviewed migrations that are rehearsed on a preview database first.

### What was covered

| Area | Result |
|---|---|
| Schema and data model | Findings 14, 17, 18. Naming mixes quoted camelCase and snake_case, and 142 date-time columns carry no time zone; renaming working tables is not worth the risk. |
| Indexing | Findings 6, 10, 11, 12. |
| Query performance | Findings 4, 5, 19, 21. The 12 to 24 second customs-ruling search is already issue #7528. |
| Storage | Findings 7, 8, 15, 16. Bloat in the raw ERP records is already issue #8016. |
| Growth and partitioning | No application table is partitioned. At 43 GB, and with the largest table at 9.1 million rows, no measured query needs it. Reconsider for log tables that are deleted by date. |
| Multi-tenancy | One company uses the database, so tenant separation does not apply. Schemas separate the applications. |
| Caching and materialised views | In use. Their scheduled refresh cost was already cut in the November programme. The style-guide library refresh still takes about 55 seconds; it was seen twice in 24 hours and is not a separate finding. |
| Pooling and concurrency | Findings 2 and 13. The server allows 120 connections; 15 login roles have no limit of their own. |
| Operations | Findings 3, 13, 14. |
| Security that affects design | Findings 1, 9, 20. |

### Limits of this audit

- **Backups were not evaluated.** Backup retention, point-in-time recovery and the date of the last restore test were not visible to this read-only access. This is a gap in evidence, not a finding of fault.
- **Response-time percentiles have never been captured**, so averages and logged slow queries were used.
- **Ten days is short** for judging unused indexes. The repository rule is at least 14 days, so finding 10 removes nothing yet.
- About 9% of transactions rolled back (1.62 million of 18.1 million). Known errors explain only part; finding the rest needs per-login error counts.
- The read-only login cannot see the scheduler, file-storage or extension schemas.
- Suggested SQL is a starting point. None of it was run.

## 2. Detailed findings

Findings are grouped by category. Numbers match the issues.

### Security and access as it affects design

#### 1. PopCRM Overview panels are refused by the database since a permission clean-up

- **Severity:** Critical
- **Plan:** [popcre/shared-db#8152](https://github.com/popcre/shared-db/issues/8152)

Seven `api.crm_overview_*` functions that feed the PopCRM Overview page can no longer be executed by signed-in users. A clean-up migration revoked the permission because a caller scan found no direct `.rpc()` call; the app calls them through a wrapper the scan did not recognise.

**Evidence**

- `supabase/migrations/20261225010205_revoke_6457_revoke_candidate_execute_grants_reissue.sql` lines 49-55 and 105-111 revoke EXECUTE from `anon` and `authenticated` on the seven functions (commit b0ef93c75).
- Live privileges on all seven are now the owner only.
- Production log, 24 hours to Dec 24, 2026: about 255 `permission denied for function crm_overview_*` errors (44/44/34/34/33/33/33 across the seven); an earlier 24-hour window had 304.
- Caller: `u2giants/popcrm-web` `src/features/crm/api.ts` about line 1591, `overviewRows(fn, args)` runs `anyDb.schema('api').rpc(fn, args ?? {})`, used at lines 1597, 1609, 1624, 1629, 1638, 1648, 1658.
- The clean-up evidence itself (`docs/verification/database-efficiency/20261116T050000Z-step6-6416-sd-rpc-matrix/sd-rpc-matrix.md` lines 101-107) records that the HTTP check was "not obtained".

**Why it matters.** A live page loses its counts, email volume, pipeline, approvals, meetings and unrouted panels for every user, and each page view produces seven failed calls.

**Recommendation.** Re-grant EXECUTE to `authenticated` only, on the seven exact signatures, by a forward migration. Then make the caller scan recognise wrapped or variable function names so the same mistake cannot recur.

**Expected benefit.** The Overview page works again; about 250 failed calls a day stop.

**Complexity and risk.** Low complexity, low risk. The functions were granted to `authenticated` from August until the clean-up and check CRM access internally.

**Suggested change** (starting point, not a tested migration)

```sql
grant execute on function
  api.crm_overview_counts(), api.crm_overview_email_counts(),
  api.crm_overview_email_volume(integer), api.crm_overview_pending_approvals(integer),
  api.crm_overview_pipeline_stages(), api.crm_overview_recent_meetings(integer),
  api.crm_overview_recent_unrouted(integer)
to authenticated;
```

#### 9. 410 access rules re-check the user's role for every row instead of once per query

- **Severity:** Medium
- **Plan:** [popcre/shared-db#8160](https://github.com/popcre/shared-db/issues/8160)

Row-level rules call helper functions such as `app.has_role(...)` directly. Postgres may run them for each row. Wrapping the call in a sub-select lets it run once.

**Evidence**

- Unwrapped policies by schema (unwrapped / total): plm 300/516, core 33/118, crm 28/28, dam 27/34, app 8/19, pim 8/56, ingest 3/3, archive 2/2, public 1/109. Total 410.
- Largest tables reachable through the API: `crm.email_message` about 26,000-29,000 rows, `core.taxonomy_source_ref` 22,900, `core.contact_source_ref` 9,400, `core.contact` 8,900, `core.style_guide` 8,400.
- Helpers in `supabase/migrations/20260621150815_app_core.sql` lines 351, 365 and 397 are stable but marked parallel-unsafe, which also prevents parallel plans.
- The repository already works around this cost: `20261027182138_crm_email_routing_stage_rpcs.sql` line 7 and `20261223010105_crm_emails_for_rpcs.sql` line 9.

**Why it matters.** A list over 26,000 emails can trigger tens of thousands of hidden lookups. The exact time per screen was not measured in this audit; step 1 does that.

**Recommendation.** Repeat the proven #4427 repair on the exposed schemas first, in small batches, with before-and-after access tests.

**Expected benefit.** In #4427 this technique removed the per-row cost on 72 policies. Expect scans of the larger tables to drop from thousands of helper calls to one or two.

**Complexity and risk.** Medium: access rules are security-critical, though the logic does not change.

**Suggested change** (starting point, not a tested migration)

```sql
alter policy crm_read on crm.email_message
  using ( (select app.has_app_access('crm')) or (select app.has_role('administrator')) );
```

#### 20. Nine access rules have no effect because row security is off on their tables

- **Severity:** Low
- **Plan:** [popcre/shared-db#8171](https://github.com/popcre/shared-db/issues/8171)

Each of nine DesignFlow tables carries one rule for the Oracle read-only login. The tables do not have row security enabled, so the rule is ignored and access depends only on ordinary permissions.

**Evidence**

- The rule on all nine is `oracle_directory_reader_read`.
- Created by migrations `20261225172446`, `20261225172447`, `20261225193804` and `20261226163600`.
- The Supabase advisor reports the same nine. The schemas are not exposed through the API.

**Why it matters.** No exposure was found. The risk is misunderstanding: a reader sees a rule and assumes it protects the table, and enabling row security later would suddenly block the DesignFlow services, which have no rule.

**Recommendation.** Remove the nine ineffective rules and keep the explicit read permission, with a check that it is limited to what Oracle needs.

**Expected benefit.** The access design says what it does. No speed change.

**Complexity and risk.** Low: the rules have no effect today.

**Suggested change** (starting point, not a tested migration)

```sql
drop policy if exists oracle_directory_reader_read on dflow_prod."itemHeader";
-- repeat for the other eight; the SELECT grant is unchanged
```

### Query performance

#### 4. DesignFlow item page asks for a column that does not exist, silently disabling a cutover check

- **Severity:** Medium
- **Plan:** [popcre/shared-db#8155](https://github.com/popcre/shared-db/issues/8155)

The item detail service looks up licensing milestones by `item_id_fk`. The real column is `itemheader_id_fk`. The error is swallowed, so the page works but the comparison meant to prove the move to the new tables never runs.

**Evidence**

- Production log: 413 and later 393 "column does not exist" errors in 24-hour windows for `licensingMilestone`.
- `popcre/designflow-item-master` `services/item_detail.service.js` lines 1739-1740: `licensingMilestone.findAll({ where: { item_id_fk: ... } }).catch(() => null)`, inside `if (plmRead.isEnabled())`.
- The same function uses the correct `itemheader_id_fk` for `licensingStatus` a few lines earlier.

**Why it matters.** The cutover evidence for licensing data is missing without anyone being told, and every item page view logs a database error.

**Recommendation.** Use the correct column and log a failure instead of discarding it.

**Expected benefit.** About 400 errors a day stop, and the cutover comparison starts producing evidence.

**Complexity and risk.** Low complexity, low risk.

**Suggested change** (starting point, not a tested migration)

```sql
select id from dflow_prod."licensingMilestone" where itemheader_id_fk = $1;
```

#### 5. DesignFlow HTS preparation queries name tables without their schema and fail

- **Severity:** Medium
- **Plan:** [popcre/shared-db#8156](https://github.com/popcre/shared-db/issues/8156)

Three raw queries that collect item descriptions for customs classification use bare table names. The production login has no search path for `dflow_prod`, so the tables are not found.

**Evidence**

- `popcre/designflow-backend` `services/hts-item-prep.service.js` line 287 (`from "itemHeader"`), about line 301 (`from art_piece`) and line 314 (`from style_review`).
- Production log, 24 hours: 84 failures on `itemHeader` and 81 on `style_review`. The `art_piece` query has the same fault, but no failure was logged in the window.
- The production backend login has no `search_path` setting; the tables are in `dflow_prod`.

**Why it matters.** Classification runs without the item name, art and style-review text it was designed to use, which can weaken the suggested customs code.

**Recommendation.** Qualify the three tables through the application's existing schema configuration.

**Expected benefit.** About 165 failures a day stop and HTS preparation receives its full input.

**Complexity and risk.** Low complexity, low risk.

**Suggested change** (starting point, not a tested migration)

```sql
select item_descr_name, item_displ_descr_name
from dflow_prod."itemHeader" where item_id_pk = $1 limit 1;
```

#### 19. DesignFlow "find or create" saves are slow and have already allowed duplicates

- **Severity:** Low
- **Plan:** [popcre/shared-db#8170](https://github.com/popcre/shared-db/issues/8170)

The services use a library call that searches, then creates a temporary database function to insert. No unique rule backs it, so two requests at once can both insert.

**Evidence**

- Production log, 24 hours: 56 temporary functions created for `itemAttachment`, 29 for `RFQVendor`, and 1 each for four other tables.
- Existing repeats of the search key: 326 groups in `RFQVendor` (quote item and vendor) and 141 in `itemAttachment` (item, division, company, display name and resource).
- Callers: item-master `services/item_library.service.js:1140` (a loop, one attachment at a time) and `services/art_piece.service.js:487`; backend `models/lib.model.shared.js:272` and `models/lib.model.layouts.js` lines 387, 683, 750; tracking `models/lic.model.js:825`.

**Why it matters.** Speed impact is small at this volume. The larger concern is repeated rows, although some repeats may be legitimate and this audit did not prove how each arose.

**Recommendation.** Decide which repeats are errors, clean them recoverably, add unique rules, then use one insert that ignores existing rows.

**Expected benefit.** No new duplicates, and one round trip instead of several per attachment.

**Complexity and risk.** Medium: a unique rule would reject saves that are valid today if the key is wrong.

**Suggested change** (starting point, not a tested migration)

```sql
insert into dflow_prod."RFQVendor" ("RFQitem_id_fk", vendor_id_fk)
values ($1, $2)
on conflict ("RFQitem_id_fk", vendor_id_fk) do nothing
returning *;   -- requires the unique index from step 4
```

#### 21. An idle PopDAM worker asks for style-guide work every second and never finds any

- **Severity:** Medium
- **Plan:** [popcre/shared-db#8172](https://github.com/popcre/shared-db/issues/8172)

The image worker polls for style-guide pictures to process once a second. The 2,190 waiting rows all lack a thumbnail, so none can ever be claimed, yet each poll examines them all.

**Evidence**

- 2,190 rows match the waiting condition; all have an empty file `thumbnail_url`; none is claimable.
- One empty poll: 56.9 ms and 10,016 page reads.
- 603,311 scans and 1.32 billion index entries read on `idx_sg_search_documents_embedding_pending` in about 10 days. At the measured cost this is an estimated 9.5 hours of database time.
- `u2giants/popdam3` `apps/image-embed-worker/image_embed_poller.py` lines 528-541 and 817; `config.py` line 70 sets `SG_SEARCH_POLL_S = 1.0`. The text lane already backs off to 30 seconds (`config.py` line 84, poller line 828).
- About 128 MB of other indexes on this table had no use in the window, many from an earlier way of tracking work.

**Why it matters.** Constant pointless work, and 2,190 style-guide pictures that will never become searchable by image unless their missing thumbnails are dealt with.

**Recommendation.** Back off when idle, exclude rows without a thumbnail from the waiting set, and report those rows as needing a thumbnail.

**Expected benefit.** Polling cost falls by over 95%, and the 2,190 stuck pictures become visible.

**Complexity and risk.** Low.

**Suggested change** (starting point, not a tested migration)

```sql
-- read-only: size of the stuck set (join column confirmed in step 1)
select count(*) from public.style_guide_search_documents d
join public.style_guide_files f on f.id = d.style_guide_file_id
where d.embedding is null and f.thumbnail_url is null;

-- likely fix: the document already carries its own thumbnail_url, so no flag or trigger is needed
create index concurrently if not exists sg_search_documents_image_claim_idx
  on public.style_guide_search_documents (document_updated_at, style_guide_file_id)
  where is_active and embedding is null and thumbnail_url is not null;
-- and add `d.thumbnail_url is not null` to the claim function's own predicate,
-- keeping its service_role check, lease rules and signature exactly as they are.
```

### Indexing

#### 6. DesignFlow notification, attachment, licensing and product-code lookups scan whole tables

- **Severity:** Medium
- **Plan:** [popcre/shared-db#8157](https://github.com/popcre/shared-db/issues/8157)

Four frequently used DesignFlow tables have no index matching the way the application looks rows up, so each lookup reads the entire table.

**Evidence**

- Counters since Dec 14, 2026 (scans / rows read / table rows): `merchGroup` 1,044,419 / 4.62 billion / 4,441; `user_notification` 27,456 / 3.06 billion / 111,000; `itemAttachment` 4,123 / 86 million / about 21,000; `licensingStatus` 3,992 / 69 million.
- Live EXPLAIN ANALYZE, Dec 24, 2026: a user's unread notifications 23.7 ms; one item's attachments 25.9 ms; one product code 1.5 ms, each by full scan.
- `itemAttachment`, `licensingStatus` and `merchGroup` have only a primary key.
- Callers: backend `services/notification.service.js` lines 37-53; item-master `helpers/coldlionItemImages.js` line 414, `helpers/licensingTimeline.js` lines 399-402, `helpers/merchGroupLookup.js` lines 25-30.
- `itemHeader` (291,233 scans / 2.98 billion rows) and `plm.production_order_line_source_ref` (29,502 / 1.22 billion) are also scanned heavily; the query responsible is not yet proven.

**Why it matters.** These run on ordinary page loads. The cost grows with every notification and attachment, and the wasted reads compete for a 1 GB cache.

**Recommendation.** Add four small indexes built without blocking writes, each proven with a hypothetical index first. Investigate the two unproven tables before proposing anything.

**Expected benefit.** Lookups should fall from 24-26 ms to under 1 ms, removing roughly 7.8 billion row reads per 10 days.

**Complexity and risk.** Low: small tables. Slight extra write cost.

**Suggested change** (starting point, not a tested migration)

```sql
create index concurrently if not exists user_notification_user_unread_idx
  on dflow_prod.user_notification (user_id_fk, created_date desc, id desc) where unread;
create index concurrently if not exists "itemAttachment_item_num_id_fk_idx"
  on dflow_prod."itemAttachment" (item_num_id_fk);
create index concurrently if not exists "licensingStatus_itemheader_id_fk_idx"
  on dflow_prod."licensingStatus" (itemheader_id_fk);
create index concurrently if not exists "merchGroup_type_code_idx"
  on dflow_prod."merchGroup" ("mgTypeCode", mg_code, "divisionCode_fk");
```

#### 10. About 5 GB of indexes were never used in 10 days, including 2.6 GB behind AI search

- **Severity:** Medium
- **Plan:** [popcre/shared-db#8161](https://github.com/popcre/shared-db/issues/8161)

A tenth or more of the database is indexes with no recorded use since Dec 14, 2026. Some serve semantic search features that should be using them, so the first question is whether those features work as designed, not whether to delete.

**Evidence**

- Unused index size by schema: public 103 indexes / 2,632 MB; dam 34 / 1,176 MB; hts_rag 22 / 1,049 MB; plm 483 / 358 MB. Database size: 43 GB.
- AI search indexes with no use: `idx_sg_search_documents_embedding_hnsw` 845 MB (401 uses at the November review), `idx_dam_search_documents_embedding` 651 MB, `dam.search_text_vectors_embedding` 568 MB, two image-similarity indexes about 304 MB each.
- Other large ones: `hts_rag_ruling_sentences_hash_idx` 404 MB, `hts_rag_ruling_products_phrase` 380 MB, `asset_effective_tags_tag_asset_idx` 213 MB, `idx_sgf_relative_path_trgm` 140 MB.
- The code still refers to the AI indexes through `search_dam_documents`, `search_style_guide_library_v2` and `search_dam_image_similarity`.

**Why it matters.** Every insert maintains every index, and backups and cache carry them. More important, an unused 845 MB search index may mean that semantic search is silently falling back to something slower or weaker.

**Recommendation.** First prove whether each AI search path reaches its index. Then take a full 14-day window and propose removal only for indexes with no use, no constraint and no code path.

**Expected benefit.** Either a repaired search feature or up to several GB returned. No figure is promised until step 3.

**Complexity and risk.** Low for the review. Each later removal is a separate, reversible change.

**Suggested change** (starting point, not a tested migration)

```sql
select s.schemaname, s.indexrelname, s.idx_scan, s.last_idx_scan,
       pg_size_pretty(pg_relation_size(s.indexrelid)) as size
from pg_stat_user_indexes s join pg_index i using (indexrelid)
where s.idx_scan = 0 and not i.indisunique and not i.indisprimary
order by pg_relation_size(s.indexrelid) desc;
```

#### 11. Twelve exact-duplicate indexes and about sixty overlapping ones add write cost for no benefit

- **Severity:** Low
- **Plan:** [popcre/shared-db#8162](https://github.com/popcre/shared-db/issues/8162)

Twelve indexes are exact copies of another index on the same table. About sixty more cover only the first columns of a wider index that can serve the same lookups.

**Evidence**

- The twelve duplicates total about 12.5 MB. Largest: `plm.idx_sega_catalog_path` 3.5 MB, `public.idx_pdf_text_samples_asset_id` 3.1 MB, `plm.idx_style_tracker_item_bridge_row` 2.1 MB.
- Overlaps total about 125 MB. Largest: `idx_asset_tags_asset_id` 42 MB (2,263 uses, covered by `asset_tags_asset_id_tag_key`), `plm.idx_pmt_amv_asset` 20 MB, `idx_dcp_asset_term_obs_run` 14 MB.
- Some overlapping ColdLion line indexes are used heavily because they are smaller than the wide one.

**Why it matters.** Each duplicate is maintained on every write and brings no read benefit. The saving is small; the value is tidiness and less write work.

**Recommendation.** Drop the twelve plain twins now. Review overlaps one at a time and only where the wider index performs as well.

**Expected benefit.** About 12.5 MB immediately and up to about 125 MB after review.

**Complexity and risk.** Low: an identical index remains in every case.

**Suggested change** (starting point, not a tested migration)

```sql
drop index concurrently if exists plm.idx_sega_catalog_path;
drop index concurrently if exists public.idx_pdf_text_samples_asset_id;
-- and the other ten named in the scope block; the constraint-backed twin always stays
```

#### 12. A few customer and factory links have no index, so changes to a customer scan large tables

- **Severity:** Low
- **Plan:** [popcre/shared-db#8163](https://github.com/popcre/shared-db/issues/8163)

Deleting or re-keying a parent record makes Postgres search each linked table. Most of the 433 unindexed links never see that. A handful point at parents that are deleted in practice.

**Evidence**

- Deletes since Dec 14, 2026: `core.customer` 7, `core.factory` 3, `public.style_groups` 2. Style-guide files, assets and ColdLion runs: none.
- Unindexed links to those parents on larger tables: `public.assets.customer_id` (192,000 rows), `plm.item.company_id`, `pim.product.company_id`, `plm.style_tracker_item_bridge.factory_id` and `.style_group_id`.
- Counts by schema: plm 258, dflow_prod 51, pim 43, public 36, crm 34, dam 27, core 23, coldlion 17, hts_rag 14, app 8.

**Why it matters.** Each parent delete scans every such table while holding locks. The volume is tiny today, so this is a precaution, not an active problem.

**Recommendation.** Index only the proven links, and only if a measured parent delete is slow or an application filter also benefits.

**Expected benefit.** Customer merges and removals finish without scanning 192,000 asset rows.

**Complexity and risk.** Low, but every index adds write cost; `public.assets` already has 48.

**Suggested change** (starting point, not a tested migration)

```sql
create index concurrently if not exists assets_customer_id_idx
  on public.assets (customer_id) where customer_id is not null;
```

### Architecture and scalability

#### 2. Oracle AI health reports open unlimited database connections; about 20,000 a day are refused

- **Severity:** High
- **Plan:** [popcre/shared-db#8153](https://github.com/popcre/shared-db/issues/8153)

Each time Oracle records how an AI provider behaved, it starts a new background thread that opens its own database connection. The database role allows five connections, so bursts are refused and the observation is thrown away.

**Evidence**

- Production log: 25,016 `too many connections for role` errors in one 24-hour window and 19,796 in a later one, all for the Oracle AI routing login, in bursts.
- Role limit: `connection limit 5` in `supabase/migrations/20261225153008_oracle_ai_routing_runtime.sql` lines 9-13.
- `u2giants/theoracle` `apps/brain/brain/provider_registry.py` lines 454-482: `report_observation` starts one daemon thread per scope per observation (line 474).
- `apps/brain/brain/shared_ai_store.py`: `append_provider_observation` calls `_connect()`, which opens a new TLS connection every time. No queue, pool or batch exists.
- `core.ai_provider_observation` still received 21,445 inserts in about 10 days, so part of the data arrives and part is lost.

**Why it matters.** Provider-health decisions rest on an unknown fraction of the data, the refusals hide real faults in the log, and each attempt costs a full connection handshake on a database limited to 120 connections.

**Recommendation.** Replace the thread-per-observation design with one bounded in-memory queue drained by one worker holding one connection, sending batches, with a visible count of anything dropped.

**Expected benefit.** Refused connections fall from about 20,000 a day to near zero, and no observations are lost silently.

**Complexity and risk.** Medium complexity, low risk: the path is already fire-and-forget, so answers to users do not depend on it.

**Suggested change** (starting point, not a tested migration)

```sql
-- no database change required; the existing reporting function is reused over one held connection
select core.report_oracle_ai_provider_observation($1,$2,$3,$4,$5);
```

### Operational

#### 3. Statement statistics grew eightfold for a finished test and now write about 310 GB of temporary files a day

- **Severity:** High
- **Plan:** [popcre/shared-db#8154](https://github.com/popcre/shared-db/issues/8154)

The monitor that reads query statistics must load every stored query text. The store was enlarged from 5,000 to 40,000 entries on Nov 22, 2026 for one acceptance test that passed on Nov 23. It was never reduced, and each read now spills to disk.

**Evidence**

- Production log, 24 hours: 962 plans over 10 seconds from the platform metrics exporter reading `pg_stat_statements`, average 12.9 s, maximum 19.9 s. That is about 3.4 hours of database work a day.
- Database counters since Dec 14, 2026: 31,981 temporary files, 3,077 GB, or about 310 GB a day.
- The spill was sampled as bursts of three files totalling 438 MB per read; `work_mem` is 7 MB and the text store about 375 MB. All five sampled reads matched.
- `docs/pgss-capacity-restart.md` and `config/pgss-capacity-restart.json` record the increase and say the route retires once issue 5609 is accepted; `docs/verification/issue-5609-trigger-acceptance/20261123-live-proof-passed.md` records acceptance.
- `log_min_duration_statement=-1`, `log_temp_files=-1` and `track_io_timing=off`, so slow queries and spills are mostly invisible today.

**Why it matters.** This is the largest single background load found. It uses disk bandwidth, processor time and memory on a 4 GB server that every POP application shares.

**Recommendation.** Return the store to 10,000 entries through the existing governed restart route, and turn on spill and I/O timing visibility at the same time.

**Expected benefit.** Expected to remove most of the 310 GB a day and about 3 hours of daily database work. The exact saving must be measured afterwards.

**Complexity and risk.** Medium: needs one short database restart in the approved weekend window.

**Suggested change** (starting point, not a tested migration)

```sql
-- target settings, applied by the governed workflow, never by hand
pg_stat_statements.max = 10000      -- needs restart
track_io_timing = on
log_temp_files = '64MB'
log_min_duration_statement = '5s'
```

#### 13. Most application logins have no query time limit, and some have no connection limit

- **Severity:** Medium
- **Plan:** [popcre/shared-db#8164](https://github.com/popcre/shared-db/issues/8164)

Thirteen login roles, including all DesignFlow production services, can run a query for ever. Five of them also have no connection limit.

**Evidence**

- Verified live Dec 24, 2026: no `statement_timeout` on the four DesignFlow production services (limits 20, 10, 10, 10), the image-embedding worker (10), two provider monitors (5 each), five customs-search logins, and one tooling login.
- No connection limit on four customs-search logins and the tooling login.
- The server allows 120 connections in total and has 4 GB of memory.
- DesignFlow's `config/database-pool.js` lines 36-61 sets no timeout either.
- Other logins are protected: signed-in users 8 seconds, anonymous 3, reporting 30, Oracle routing 7. The server ends transactions idle for more than 60 seconds.

**Why it matters.** One bad query or a stuck job can hold memory, locks and a connection without end, affecting every application on the shared server. No outage from this was seen in the audit window.

**Recommendation.** Set generous per-login limits from measured longest normal queries, then tighten. Add connection limits where missing.

**Expected benefit.** A runaway query ends by itself, and one service cannot exhaust the server.

**Complexity and risk.** Medium: too low a limit would cancel legitimate long jobs, such as imports of 24-55 seconds.

**Suggested change** (starting point, not a tested migration)

```sql
alter role designflow_prod_backend_runtime   set statement_timeout = '60s';
alter role designflow_prod_tracking_runtime  set statement_timeout = '60s';
alter role designflow_prod_data_sync_runtime set statement_timeout = '10min';
alter role designflow_prod_backend_runtime   set lock_timeout = '10s';
-- final values come from step 1
```

### Storage

#### 7. The nightly ColdLion load rewrites every row even when nothing changed

- **Severity:** Medium
- **Plan:** [popcre/shared-db#8158](https://github.com/popcre/shared-db/issues/8158)

The ColdLion loader updates every fetched row, changed or not, to refresh its run number and dates. For merchandise groups that is 255,000 rows a night for almost no real change.

**Evidence**

- Counters since Dec 14, 2026: `coldlion.item_merch_group` had 3,025,684 updates and 842 inserts on 254,822 rows, over 12 nightly runs: a full rewrite each night. Only 6.8% were cheap in-place updates.
- `item_detail` 320,978 updates / 35 inserts; `item_header` 237,261 / 91; `prepack_detail` 125,069 / 5.
- `tools/coldlion-landing/lib/load-masters.mjs` lines 28-62 and 108-112: the `on conflict ... do update` has no "only if different" condition. `lib/prepack-detail.mjs` and `lib/prod-details.mjs` use the same pattern.
- The weekly health report lists `item_merch_group` at 2.21 times its live size, and one statement ran 33.9 seconds.

**Why it matters.** It creates constant dead rows, vacuum work, backup and replication volume, and bloat, all without new information.

**Recommendation.** Update content only when it changed. Record "seen in this run" compactly, keeping the row-level date only where a database rule reads it.

**Expected benefit.** About 3.7 million row rewrites per 10 days fall to the true changes, probably a few thousand.

**Complexity and risk.** Medium: other logic relies on `last_seen_at` to retire items, so it must stay correct.

**Suggested change** (starting point, not a tested migration)

```sql
on conflict on constraint item_merch_group_slot_identity do update set
  mg_code = excluded.mg_code,
  mg_desc = coalesce(excluded.mg_desc, coldlion.item_merch_group.mg_desc),
  run_id = excluded.run_id, fetched_at = excluded.fetched_at,
  source_hash = excluded.source_hash, last_seen_at = excluded.last_seen_at
where (item_merch_group.mg_code, item_merch_group.mg_desc)
  is distinct from (excluded.mg_code, coalesce(excluded.mg_desc, item_merch_group.mg_desc));
```

#### 8. PopDAM heartbeat and crawl-tracking rows are rewritten constantly

- **Severity:** Low
- **Plan:** [popcre/shared-db#8159](https://github.com/popcre/shared-db/issues/8159)

Three small PopDAM tables carry status that is overwritten all day. Indexes on the changing columns prevent cheap in-place updates, and two of the tables are also broadcast to browsers on every change.

**Evidence**

- `public.style_guide_file_crawl_seen`: 225,142 rows, 2,248,124 updates in about 10 days, only 668 in place. Index `idx_sg_file_crawl_seen_root_run` (48 MB) includes the changing run column and had no recorded scan in the window.
- `public.agent_registrations`: 2 rows, 54,343 updates, none in place, 1,023 vacuums. Index `idx_agent_registrations_last_heartbeat` covers a two-row table.
- `public.admin_config`: 121 rows, 124,916 updates (98% in place), 109,403 full scans. Known writers explain only part of this; the main one is unproven.
- Both small tables are in the `supabase_realtime` publication.

**Why it matters.** The load is modest, but it is pure waste: vacuum effort, write-ahead log and a message to every subscribed browser for a timestamp.

**Recommendation.** Drop the index on the two-row table, make crawl tracking cheap to update, find the main `admin_config` writer, and write heartbeats only when they are useful.

**Expected benefit.** Roughly 2.2 million index-maintaining updates per 10 days become in-place updates, and vacuums on the two-row table fall by over 90%.

**Complexity and risk.** Low.

**Suggested change** (starting point, not a tested migration)

```sql
drop index concurrently if exists public.idx_agent_registrations_last_heartbeat;
-- after step 2 proves no reader needs it:
drop index concurrently if exists public.idx_sg_file_crawl_seen_root_run;
alter table public.style_guide_file_crawl_seen set (fillfactor = 80);
```

#### 15. The audit history has no lifecycle, and an old frozen copy takes another 407 MB

- **Severity:** Medium
- **Plan:** [popcre/shared-db#8166](https://github.com/popcre/shared-db/issues/8166)

DesignFlow's audit log grows for ever in one table. A second table, `app."AuditLog"`, stopped receiving entries on Jul 11, 2026 but appears to hold the same older history.

**Evidence**

- `dflow_prod."AuditLog"`: 709,922 rows, 713 MB, Nov 15, 2022 to today, 13,689 new rows in about 10 days; 322,246 rows are over a year old.
- `app."AuditLog"`: 585,965 rows, 407 MB, Nov 15, 2022 to Jul 11, 2026, no inserts in the window, and the same 322,246 rows over a year old.
- Both had 36,000-41,000 updates in the window. The services only insert, so the source of those updates is unproven.
- The date column is `timestamp without time zone`. No table in the application schemas is partitioned.

**Why it matters.** An audit record should not change after it is written; unexplained updates weaken it as evidence. The duplicate costs backup time and could be read by mistake.

**Recommendation.** Explain the updates first. Prove whether the frozen copy is fully contained in the live one, then retire it recoverably. Delete no live history without an owner decision on how long to keep it.

**Expected benefit.** About 407 MB returned and an audit trail that can be trusted.

**Complexity and risk.** Medium: audit history is evidence, so every step must be recoverable.

**Suggested change** (starting point, not a tested migration)

```sql
-- containment proof, by content rather than by id alone
select count(*) from app."AuditLog" a
where not exists (select 1 from dflow_prod."AuditLog" d
  where d.id = a.id and d."actionDate" is not distinct from a."actionDate"
    and d."newValue" is not distinct from a."newValue"
    and d."oldValue" is not distinct from a."oldValue");
```

#### 16. Temporary backup tables and an overdue watch schema are still in production

- **Severity:** Low
- **Plan:** [popcre/shared-db#8167](https://github.com/popcre/shared-db/issues/8167)

One-off backups and a temporary monitoring schema outlived their purpose. They take under 2 MB, but two sit in the schema that the public API exposes.

**Evidence**

- `ep001_backup_20261124`: 6 tables, largest 612 rows.
- `temp_status_watch`: 777 change rows and 282 snapshot rows. Its review date was Nov 3, 2026.
- `public._bak_subq_fix_20261203` (516 rows, 520 kB) and `public._bak_functional_wall_20261204` (56 kB).
- `dflow_archive."AuditLog"`: no rows.
- `docs/status-snapshot-and-change-log.md` says the watch schema exists on preview only; it is on production.

**Why it matters.** Clutter confuses later work and widens what must be protected. Storage is not the reason.

**Recommendation.** Archive and remove the backups after confirming the repair they protected is accepted. Remove the watch schema only when its three written conditions are met.

**Expected benefit.** A cleaner schema and a correct document; no measurable speed gain.

**Complexity and risk.** Low, if each is exported first.

**Suggested change** (starting point, not a tested migration)

```sql
-- only after export and the checks in the steps
alter table public._bak_subq_fix_20261203 set schema archive;
alter table public._bak_functional_wall_20261204 set schema archive;
```

### Schema and data model

#### 14. Ten data rules were added but never verified; three of them are already broken

- **Severity:** Medium
- **Plan:** [popcre/shared-db#8165](https://github.com/popcre/shared-db/issues/8165)

Ten constraints are marked "not valid": they apply to new rows, but existing rows were never checked. This audit checked them and found bad rows behind three.

**Evidence**

- `core.taxonomy_source_ref`: 532 rows have no first-seen date and no last-seen date, breaking two rules. By source: 501 from DesignFlow (Jun 25, 2026), 15 Disney, 10 ColdLion, 6 Warner.
- `plm.art_piece_attachment`: 2 rows point to an art piece that no longer exists.
- No bad rows for the other seven: two on `dam.asset`, two more on `core.taxonomy_source_ref`, and one each on `plm.wb_capture` (78 of its 103 rows have no target, which the rule allows), `app.user_notification` and `dflow_prod.sample_box`.
- Definitions: `20260906222338_core_character_alias_and_source_provenance.sql` lines 134-178 and `20260911152203_character_alias_provenance_forward_repair.sql` lines 60-66.

**Why it matters.** People and code trust a rule that appears to exist. Rows without dates cannot be placed in history, and updating one of them would fail unexpectedly.

**Recommendation.** Validate the clean rules now. Repair the 532 and the 2 from source evidence with a saved copy, then validate the rest.

**Expected benefit.** Every rule in the database is true for every row.

**Complexity and risk.** Low. Validation does not block reads or writes. The data repair needs care.

**Suggested change** (starting point, not a tested migration)

```sql
alter table dam.asset validate constraint dam_asset_seen_order;
alter table dam.asset validate constraint dam_asset_missing_after_first_seen;
alter table core.taxonomy_source_ref validate constraint taxonomy_source_ref_seen_order;
-- exact names are confirmed in step 1
```

#### 17. DesignFlow stores some prices as approximate numbers and many dates as text

- **Severity:** Low
- **Plan:** [popcre/shared-db#8168](https://github.com/popcre/shared-db/issues/8168)

Quote prices use a floating-point type, which cannot represent every cent exactly. Production order dates are stored as free text, so the database cannot check or compare them as dates.

**Evidence**

- Floating-point money: 28 columns on `RFQItem`, plus the price columns on `RFQWhse`, `RFQContainer` and `StandardizedVendor`, in both `dflow_prod` and `plm`.
- In `StandardizedVendor`, 2,712 of 11,488 rows have a price and none differs from a whole cent. No loss has been shown.
- `ProdOrderHeader` has 33 text date columns. Others are in `ContainerHeader`, `SeasonCode`, `itemHeader` and `licensingStatus`.
- 142 further date-time columns carry no time zone, mainly in `dflow_prod` and `plm`.

**Why it matters.** Totals built from approximate numbers can drift by a cent. Text dates allow impossible values, sort wrongly and cannot use date indexes. This is a design risk, not a current failure.

**Recommendation.** Measure first. Convert money to an exact type where values prove clean. For dates, add checked date columns beside the text and move readers over gradually, after the DesignFlow cutover.

**Expected benefit.** Exact totals and reliable date filtering. No speed gain is claimed.

**Complexity and risk.** High if done as one change, because every service reads these columns; low in the staged form.

**Suggested change** (starting point, not a tested migration)

```sql
-- shape only; the scale comes from step 1
alter table dflow_prod."StandardizedVendor"
  alter column price type numeric(14,4) using round(price::numeric, 4);
```

#### 18. The main PopDAM assets table does too many jobs, making every update expensive

- **Severity:** Medium
- **Plan:** [popcre/shared-db#8169](https://github.com/popcre/shared-db/issues/8169)

`public.assets` holds 74 columns, 48 indexes and 26 triggers for 193,000 images. Stable facts and constantly changing processing status share one row.

**Evidence**

- Live figures, Dec 24, 2026: 390 MB of rows and 817 MB of indexes.
- Since Dec 14, 2026: 263,051 updates, 81% in place, 17,159 dead rows.
- 23 of the 48 indexes (371 MB) had no use in the 10-day window; 3 more had 50 or fewer.
- `style_groups` shows the same pattern: 11,700 rows, 55 columns, 18 indexes, 6 triggers, and 112,035 updates of which 28% were in place.

**Why it matters.** About one update in five must maintain up to 48 indexes. This pattern caused the earlier bloat programme (#5747). It is stable now, but will grow with the library.

**Recommendation.** Do not add to this table. Measure which columns cause the expensive updates, then move that processing status to a narrow companion table, one lane at a time.

**Expected benefit.** Fewer index writes and smaller vacuums. The target is at least 90% in-place updates.

**Complexity and risk.** High for a full redesign; medium when one processing lane moves at a time.

**Suggested change** (starting point, not a tested migration)

```sql
-- direction, not a final design: one narrow row per asset and lane
create table public.asset_processing_state (
  asset_id uuid not null references public.assets(id) on delete cascade,
  lane text not null, status text not null, attempts int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (asset_id, lane)) with (fillfactor = 80);
```

## 3. Prioritised remediation roadmap

### Phase 1: immediate, low risk, high impact

- [ ] **1.** PopCRM Overview panels are refused by the database since a permission clean-up (Critical; [popcre/shared-db#8152](https://github.com/popcre/shared-db/issues/8152))
- [ ] **2.** Oracle AI health reports open unlimited database connections; about 20,000 a day are refused (High; [popcre/shared-db#8153](https://github.com/popcre/shared-db/issues/8153))
- [ ] **4.** DesignFlow item page asks for a column that does not exist, silently disabling a cutover check (Medium; [popcre/shared-db#8155](https://github.com/popcre/shared-db/issues/8155))
- [ ] **5.** DesignFlow HTS preparation queries name tables without their schema and fail (Medium; [popcre/shared-db#8156](https://github.com/popcre/shared-db/issues/8156))
- [ ] **6.** DesignFlow notification, attachment, licensing and product-code lookups scan whole tables (Medium; [popcre/shared-db#8157](https://github.com/popcre/shared-db/issues/8157))
- [ ] **21.** An idle PopDAM worker asks for style-guide work every second and never finds any (Medium; [popcre/shared-db#8172](https://github.com/popcre/shared-db/issues/8172))
- [ ] **3.** Statement statistics grew eightfold for a finished test and now write about 310 GB of temporary files a day (High; [popcre/shared-db#8154](https://github.com/popcre/shared-db/issues/8154))
- [ ] **11.** Twelve exact-duplicate indexes and about sixty overlapping ones add write cost for no benefit (Low; [popcre/shared-db#8162](https://github.com/popcre/shared-db/issues/8162))

### Phase 2: medium term

- [ ] **13.** Most application logins have no query time limit, and some have no connection limit (Medium; [popcre/shared-db#8164](https://github.com/popcre/shared-db/issues/8164))
- [ ] **9.** 410 access rules re-check the user's role for every row instead of once per query (Medium; [popcre/shared-db#8160](https://github.com/popcre/shared-db/issues/8160))
- [ ] **7.** The nightly ColdLion load rewrites every row even when nothing changed (Medium; [popcre/shared-db#8158](https://github.com/popcre/shared-db/issues/8158))
- [ ] **14.** Ten data rules were added but never verified; three of them are already broken (Medium; [popcre/shared-db#8165](https://github.com/popcre/shared-db/issues/8165))
- [ ] **10.** About 5 GB of indexes were never used in 10 days, including 2.6 GB behind AI search (Medium; [popcre/shared-db#8161](https://github.com/popcre/shared-db/issues/8161))
- [ ] **8.** PopDAM heartbeat and crawl-tracking rows are rewritten constantly (Low; [popcre/shared-db#8159](https://github.com/popcre/shared-db/issues/8159))
- [ ] **12.** A few customer and factory links have no index, so changes to a customer scan large tables (Low; [popcre/shared-db#8163](https://github.com/popcre/shared-db/issues/8163))
- [ ] **19.** DesignFlow "find or create" saves are slow and have already allowed duplicates (Low; [popcre/shared-db#8170](https://github.com/popcre/shared-db/issues/8170))
- [ ] **20.** Nine access rules have no effect because row security is off on their tables (Low; [popcre/shared-db#8171](https://github.com/popcre/shared-db/issues/8171))

### Phase 3: strategic

- [ ] **15.** The audit history has no lifecycle, and an old frozen copy takes another 407 MB (Medium; [popcre/shared-db#8166](https://github.com/popcre/shared-db/issues/8166))
- [ ] **17.** DesignFlow stores some prices as approximate numbers and many dates as text (Low; [popcre/shared-db#8168](https://github.com/popcre/shared-db/issues/8168))
- [ ] **18.** The main PopDAM assets table does too many jobs, making every update expensive (Medium; [popcre/shared-db#8169](https://github.com/popcre/shared-db/issues/8169))
- [ ] **16.** Temporary backup tables and an overdue watch schema are still in production (Low; [popcre/shared-db#8167](https://github.com/popcre/shared-db/issues/8167))

Two ordering rules matter. Save the index-use counters before the restart in finding 3, because a restart clears evidence that findings 10 and 11 use. Do finding 18 after 10, because fewer indexes change its case.

## 4. Additional recommendations

### Monitoring and observability

- **Alert on repeated errors.** The largest repeating error groups in this audit had no open issue. A daily count by login and error text, added to the weekly health check (#5886), would have shown each one early.
- **Log slow and spilling queries.** Both logs are off, and input/output timing is off. Finding 3 turns them on in the same restart.
- **Record response-time percentiles** for each application's ten busiest queries, so later work has a real before and after.
- **Confirm backups:** write down retention, and restore into a scratch project on a schedule with a row-count check.

### Testing

- After any permission removal, open each affected page as a signed-in user. A search of the code is not proof that nothing calls a function.
- Test raw application SQL against the real schema using the production login's own search path. That would have caught findings 4 and 5.
- Add a query-plan check for the busiest lookups, so a missing index fails a test.
- Give temporary settings an end date and an owner issue when they are introduced.

### Alternative design approaches

- **Separate changing status from stable facts.** Findings 8 and 18 have the same cause. New tables should keep status in its own narrow table.
- **Write only what changed.** Loaders should compare before updating, as finding 7 proposes.
- **Finish the DesignFlow move before restructuring it.** Two copies of its older tables exist until the cutover issues (#4248, #4251, #4253) close.
- **A larger server is not the first answer.** Fix the wasted work, measure for two weeks, then judge capacity.

Posted by Claude chat "Database audit with Supabase MCP" (9a40a5e7) on edge-dev
