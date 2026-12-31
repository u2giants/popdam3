---
summary: Path-derived stage/customer/program columns on assets and style_groups: derivation rules, triggers and facets; the SQL is authoritative.
kind: living
status: current
read-when: changing path-derived attributes or their filters
---

# Path-Derived Attributes: stage / customer / program

Three columns — `stage`, `customer`, `program` — on **both** `assets` and `style_groups` are inferred from the NAS folder a file sits in. They power the Stage / Customer / Program filters and make a search like `Ross Wall 2026` surface every file and group in that program.

Added in migration `20260608110025_add_path_attrs_customer_program_stage.sql` (commit `8c0508d`). This is the single source of truth for the derivation rules; the SQL is authoritative, this doc explains it.

> **Scope (v1):** customer/program are only derived inside the **In Development → Customer Adopted** branch. Assigning customer/program from the subfolders under **Concept Approved Designs** is intentionally deferred — those files get a `stage` but `customer`/`program` stay null.

---

## 1. Where the values come from

The anchor folder is **`____New Structure`** (four leading underscores), which lives under `Decor/Character Licensed/...`. All derivation is positional relative to that segment.

Source field per table:
- `assets.stage/customer/program` ← derived from `assets.relative_path`
- `style_groups.stage/customer/program` ← derived from `style_groups.folder_path`

Both call the same IMMUTABLE SQL function `public.infer_path_attrs(p_path text) RETURNS jsonb`.

### Derivation rules

Let `idx` = position of `____New Structure` in the path segments. If the path has no `____New Structure` segment, all three are NULL.

| Slot | Rule |
|---|---|
| `stage` | the segment **directly after** `____New Structure` (`segs[idx+1]`). Set for **all** files under the anchor. Short folders `In Dev` and `Concept Approved` / `Concept_Approved` are stored as `In Development` and `Concept Approved Designs` (stored values stay canonical; #963). |
| `customer` / `program` | only when `stage = 'In Development'` **and** `segs[idx+2]` is `Customer Adopted` or `Cust Adopted`. Otherwise NULL. |

Inside the `In Development / Customer Adopted` branch, the segment at `idx+3` decides the layout:

| `segs[idx+3]` | customer | program |
|---|---|---|
| a real customer name (e.g. `Ross`) | `segs[idx+3]` | `segs[idx+4]` |
| `_FINISHED` (wrapper bucket) | `segs[idx+4]` with trailing `_finished` stripped (case-insensitive) | `segs[idx+5]` |
| any other `_`-prefixed bucket (`_NOT APPROVED`, `_REJECTED`, `_No Customer`, `_NOT SUBMITTED`, …) | NULL | NULL |
| empty | NULL | NULL |

**Year folder** — if the program slot is a year (`^20\d\d$`, e.g. `Ross/2026/Ross Wall 2026/…`), the program is the next folder instead, with the year appended when that folder name does not already contain it (`Dollar General/2027/Dollar General Harvest Coir` → `Dollar General Harvest Coir 2027`), so searching "customer + year" still finds every file (#963; before 2026-11-11 such files got program `2026`).

**Program guard** — the program slot is nulled if it doesn't look like a real program folder:
- matches `\.[A-Za-z0-9]+$` → looks like a filename
- no whitespace **and** matches `^[A-Za-z]{1,6}[0-9][A-Za-z0-9]*$` with length ≥ 8 → looks like a SKU code (i.e. there was no program folder, the SKU folder is sitting directly under the customer)

### Worked example

`…/____New Structure/In Development/Customer Adopted/Ross/Ross Wall 2026/CAC62DCJK01/CAC62DCJK01.psd`

→ `stage = "In Development"`, `customer = "Ross"`, `program = "Ross Wall 2026"`.

`_FINISHED` variant: `…/Customer Adopted/_FINISHED/Ross_finished/Ross Wall 2026/CAC62DCJK01/…`
→ same result (`customer = "Ross"`).

---

## 2. Stage vs `workflow_status` — they are NOT the same

This is the most common point of confusion. Both come from the folder path, but they answer different questions and are computed differently.

| | **`stage`** | **`workflow_status`** |
|---|---|---|
| Written by | DB trigger on path insert/update | edge-function ingest code (`_shared/metadata-derivation.ts`) |
| Method | **positional** — the folder directly under `____New Structure` | **scan** — deepest-to-shallowest match against a configurable folder map (`admin_config.WORKFLOW_FOLDER_MAP`) |
| Values | the 5 top-level lifecycle buckets: `In Development`, `Concept Approved Designs`, `Product Ideas`, `Freelancer art`, `Discontinued` | slugs incl. **adoption/approval** states: `customer_adopted`, `licensor_approved`, `in_development`, `concept_approved`, `other`, … |
| Scope | the `____New Structure` tree only | the whole library (old + new structure) |

For the worked example above, `stage = "In Development"` but `workflow_status = "customer_adopted"` — because the deepest-first scan hits `Customer Adopted` before `In Development`. **Stage reports the lifecycle bucket; workflow_status reports the adoption/approval state.** Stage was added precisely because `workflow_status` is ambiguous under the new tree (it conflates lifecycle with approval, and intentionally drops the `Concept Approved Designs` signal under `____New Structure`).

---

## 3. They follow the folder automatically (triggers)

Two `BEFORE` triggers keep the columns in sync — there is no batch step for ongoing maintenance:

- `assets.trg_set_path_attrs` — `BEFORE INSERT OR UPDATE OF relative_path` → `trg_set_asset_path_attrs()`
- `style_groups.trg_set_path_attrs` — `BEFORE INSERT OR UPDATE OF folder_path` → `trg_set_sg_path_attrs()`

When a designer moves a file between folders:
1. The scanner re-ingests; `agent-api` detects the move by `quick_hash` (same content, new path) and runs `UPDATE assets SET relative_path = <new path>` (`supabase/functions/_shared/agent-handlers/ingest.ts`, move-detection branch). That fires the asset trigger → stage/customer/program recompute.
2. The same ingest calls `assignToStyleGroup`, which upserts the `style_group` with `folder_path` recomputed from the new path (`onConflict: sku`) → fires the group trigger → the group's attributes recompute.

Caveats:
- Recompute relies on **move-detection by content hash**. If the file's content also changed (new `quick_hash`) at the same time as the move, it's treated as a new insert (still correct attributes via the INSERT trigger), and the old row lingers until reconciled/deleted.
- **Group attributes are last-writer-wins.** `style_groups` is keyed by SKU; `folder_path` is overwritten by whichever member file was ingested most recently. If a SKU's files straddle stages mid-transition, the group shows wherever the last-ingested file landed — not a majority.

**Customer link.** `customer_id` points at the shared customer record and is what the Library Customer filter reads. Since December 25, 2026 (popcre/shared-db#8331, #8334) both triggers also resolve the folder name with `public.dam_resolve_customer`; groups then show the shared customer name. A rewrite inside the same customer folder keeps the existing link, even if the name no longer matches. Links were filled once in July 2026; the nightly rebuild, which recreated every group until October 2, 2026, erased the group links, and they were filled again on December 24, 2026 (#2299). Names the owner ruled are not customers stay unlinked. A customer or alias added later does not link rows that already exist: fill those again.

The existing ~100k rows were backfilled once via batched `UPDATE`s after the DDL (see [project memory on backfill batching]; large single-statement backfills on `assets` time out and can crash the compute).

---

## 4. Filters, search, and facets

- **Filters:** `src/types/assets.ts` (`STAGE_OPTIONS`, `AssetFilters.stage/customer/program`); applied in `src/hooks/useAssets.ts` and `src/hooks/useStyleGroups.ts` (`.in("stage", …)`, `.eq("customer_id", …)`, `.eq("program", …)`).
- **Search:** the library search `.or()` matches `filename`, `program`, and `customer` (PostgREST reserved chars `(),` are stripped from the term first), so `Ross Wall 2026` returns its files and groups.
- **Filter combos (customer/program dropdowns):** customers come from `get_dam_customer_facets()` (shared customers linked from at least one group **or file**, so it can look healthy while groups have no links); programs come from `get_path_facets(p_customer_id uuid DEFAULT NULL)`, scoped by `style_groups.customer_id`. Consumed by `useDamCustomerFacets()` in `useDamCustomers.ts` and `usePathFacets()` in `useAssets.ts`.
- **Facet counts:** `get_filter_counts(jsonb)` (migration `20260608110908`) parses `stage`/`customer`/`program`, applies them to every facet subquery, and emits a `stage` facet for the checkbox group.

---

## 5. Indexes

btree on `stage`, `customer`, `program` for both `assets` and `style_groups`; plus GIN trigram (`gin_trgm_ops`) on `assets.program` and `assets.customer` to back the `ILIKE` search.

---

## 6. Generated TypeScript types

`src/integrations/supabase/types.ts` (auto-generated, and `.claudeignore`d) now includes these columns on `assets` and `style_groups`, plus the `get_path_facets` and `infer_path_attrs` function signatures — regenerated by the deploy-supabase types job in commit `bf3ae86`. The feature initially shipped before that regen ran, so the frontend still uses a few `as any` casts (e.g. `(asset as any).stage`, `(supabase.rpc as any)("get_path_facets", …)`). Those casts are now redundant and can be tightened to the generated types when next touching those files — they are correct as-is, not a bug.

---

## 7. Verify against the live DB

```sql
-- columns exist on both tables
SELECT table_name, column_name FROM information_schema.columns
WHERE table_schema='public' AND table_name IN ('assets','style_groups')
  AND column_name IN ('stage','customer','program') ORDER BY 1,2;

-- population (prod, 2026-06-08): with_stage≈95k, with_customer≈35k, with_program≈34k
SELECT count(*) FILTER (WHERE stage IS NOT NULL)    AS with_stage,
       count(*) FILTER (WHERE customer IS NOT NULL) AS with_customer,
       count(*) FILTER (WHERE program IS NOT NULL)  AS with_program
FROM public.assets WHERE is_deleted = false;

-- spot-check the derivation on any path
SELECT public.infer_path_attrs('Decor/Character Licensed/____New Structure/In Development/Customer Adopted/Ross/Ross Wall 2026/CAC62DCJK01/CAC62DCJK01.psd');
```

---

## 8. Folder rename record and "path as of" (#963)

When NAS folders are renamed (plan `plan_folder_shortening_snapshot_restore.md`), every rename is written to
`dam.folder_rename_log` (`share`, `old_path`, `new_path`, `renamed_at`, `batch_id`, `rule`, `reverted_at`).
It is folder-level (thousands of rows, not millions) and is **never purged**: NAS snapshots and backups keep
old folder names for a year or more, and this log is the only exact way back to them.

- `dam.path_as_of(share, path, at)` — takes a *current* path and undoes every non-reverted rename after `at`,
  newest first, on whole segments only (`Ross` never matches `Ross Stores`; `_`/`%` are literal). Returns the
  path as it was at `at`.
- `dam.path_candidates(share, asset_id)` — every path the asset has had: its current path, every old/new path
  in `public.asset_path_history`, and each of those passed back through every rename. Exposed to edge
  functions (service role only) as `public.dam_asset_path_candidates(asset_id)` because `dam` is not in
  PostgREST's schemas.
- Per-file move history (`public.asset_path_history`) is now kept 400 days so ordinary designer moves can also
  be traced back across the snapshot horizon.

The admin-only "Older copies" section in the asset panel uses these candidates to look the file up in
`/volume1/mac/#snapshot/<snapshot>/<candidate>` through the NAS helper and restore a chosen version beside the
current file (never over it). The scanner's `#snapshot` exclusion is unchanged.
