---
summary: Style groups: rebuild, reconcile, primary selection and tag propagation; the scoped-AI-metadata plan pointer replaces tag copying.
kind: living
status: current
read-when: changing style-group rebuild or counts
---

# Style Groups

> **Active implementation plan:** [`../plan_style_group_scoped_ai_metadata.md`](../plan_style_group_scoped_ai_metadata.md) replaces primary-asset tag copying with explicit Style Group versus file ownership. Read its STATUS table first; do not implement or document the planned behavior as live until its evidence-backed rollout steps are complete.

Style groups are the central organizational unit in PopDAM. A style group represents a single product SKU — all the design files (PSD, AI) and associated images that belong to the same product line item.

---

## What Is a Style Group?

An asset belongs to a style group when its path contains a SKU folder; other assets stay ungrouped. The group has one key and one descriptive path:

- **SKU** — a short alphanumeric code (e.g. `MQK8ASESC01`) taken from a folder name in the asset's path (`style_group_key_for_sku()`), unique per group. This is the canonical identifier used in ERP systems, licensor communication, and licensor submissions.
- **Folder Path** — the NAS relative path to the folder containing the assets (e.g. `Decor/Projects/MQK8ASESC01`).

A style group is created (or updated) during the `rebuild-style-groups` bulk operation. It is also created during file ingestion, when the first file for a new SKU arrives. It aggregates metadata from its member assets so the library can be filtered, searched, and browsed by group rather than by individual file.

---

## How Groups Are Built

The Railway worker runs `rebuild-style-groups` (`handleRebuildStyleGroups` in `apps/worker/src/handlers/style-groups.ts`). The nightly run is queued at 06:00 UTC (1:00 AM EST) by the database function `queue_nightly_rebuild_style_groups()`. On most nights it checks only files and groups that changed, plus ungrouped files; at least weekly it checks everything.

The rebuild updates groups in place. It does not unassign every file or delete every group: each group keeps its id and the details stored only on the group. (Before commit `67685c550`, October 2, 2026, it cleared and deleted everything first.)

A run goes through these steps, in this order. The key in brackets is the stage saved in `admin_config.REBUILD_STYLE_GROUPS_STATE`.

### Step 1: Assign to groups (`rebuild_assets`)
Calls the `rebuild_style_groups_batch` PostgreSQL function in batches (default 100 files). It:
- Finds the SKU in each file's `relative_path` with `style_group_key_for_sku()`: the first folder that is purely alphanumeric, at least 7 characters long, and has at least one letter and one digit.
- Inserts a `style_groups` row for a new SKU, or updates the existing row for that SKU (`ON CONFLICT (sku) DO UPDATE`). A value that is blank on the file never clears one on the group. Both rebuilds exclude copied mockups named for another style when choosing metadata for an existing group (shared-db #8214). For a new group, a rebuild prefers a matching file but can use a copied mockup if there are only copies for that SKU. During ingestion, a copied mockup arriving first creates the group with only the folder SKU and path (`isStrayFile`, #680).
- Judges each group from all of its live files, not only those in the batch, so every batch size gives the same answer (popcre/shared-db#8411). When the files disagree, ColdLion decides Licensor with Property, and division. Every other detail, and a division ColdLion does not decide, stays what the group shows now while a file still has it, else comes from the first file; Licensor and Property come from the last file. MG01, MG02 and MG03 do not follow ColdLion, because its codes were rebuilt in May 2025 and older items keep their old meaning; for the same code, a name never gives way to a blank or a bare code. ColdLion's size code is a placeholder and is not used. For an item in the setting `FILES_FOLLOW_COLDLION` → `leave_alone`, ColdLion does not decide the part named there (`division`, `licensing`). It also does not decide licensing while the newest submissions all name one other Property.
- Sets `assets.style_group_id` where it differs, and clears it for a file whose path no longer contains a SKU.

### Step 2: Compute counts (`finalize_stats`, sub-stage `counts`)
Calls `reconcile_style_group_stats_batch` for 100 groups at a time. Updates `asset_count` and `latest_file_date`.

### Step 3: Select covers (`finalize_stats`, sub-stage `primaries`)
Calls the same function for 25 groups at a time. Chooses each group's `primary_asset_id` (see Primary Asset Selection below). A cover a user picked by hand (`set_style_group_cover`) is stored in the same column with no marker, so this step replaces it.

Steps 2 and 3 also run on their own as the `reconcile-style-group-stats` operation. Both jobs report how many groups each step has handled; a page repeated after an interruption is counted once. The rebuild's closing message separates created from refreshed groups: `rebuild_style_groups_batch` returns them as one number (`groups_created`), so the worker counts the new ones by `created_at`. Each call has `SET statement_timeout = '120s'`.

### Step 4: Remove empty groups (`delete_groups`)
Deletes only groups whose `asset_count` is 0 and that a second check of the live files (`findEmptyGroupIds`) confirms are empty.

Before the run ends, it adds character links to files that were tagged before they joined a licensed product (`late-join-characters.ts`, #2347). It looks up the names tagging saved (tags with the evidence `named character` and `position N`) with the same rules as tagging, and makes no AI call. It skips a file that already has a link. It also skips tags saved before December 25, 2026: they have no position and often leave out the main character, so filling in those files is a separate step that needs the owner's yes. A failure here is logged and never fails the rebuild; the weekly full run looks back eight days.

The stage `clear_assets` ("clear every assignment") is still in the code so that a run saved by an older version can finish. A new run never enters it: `normalizeRebuildState` starts at `rebuild_assets`.

### When a group's id can change

A group's id never changes while the group has at least one live file. No code or database function gives an existing group a new id. A **SKU** gets a new id only when its group is deleted and then created again:

1. **The group is deleted because it has no live files.** Three places do this, and all check for live files first: step 4 above, the two purge actions in `supabase/functions/_shared/admin-handlers/purge-handlers.ts`, and the `.ai`/`.pdf` duplicate cleanup in `ai-duplicate-handlers.ts`.
2. **A file for that SKU appears later.** Ingestion (`assignStyleGroup` in `supabase/functions/_shared/style-group-assignment.ts`) or step 1 inserts a new row, with a new id and none of the old group-only details.

Renaming a SKU folder does not change an id. The files move to the group for the new name, which has its own id, and the old group is removed once it is empty. The name is matched exactly, so a change of capital letters counts as a new name.

Checked on the live database on December 24, 2026: 10,893 of 11,753 groups were created before the October 2 change and still have the same id.

A list of groups that must last (a pilot cohort, a bug repro, saved `params.group_ids`) should still be kept by `sku`, because an emptied group can come back with a new id.

---

## Primary Asset Selection

Each style group has one designated primary asset (`primary_asset_id`). It supplies the group's cover image.

**A cover a person chose comes first** ([owner ruling 2026-12-25](decisions/2026-12-25-a-chosen-cover-stays.md)). "Set as cover" calls `set_style_group_cover`, which stores the file in `style_groups.chosen_cover_asset_id`. That file stays the cover while it is in the group and not deleted. After that, or when nobody chose, the automatic order below decides.

Every automatic path uses one database function, `refresh_style_group_primaries`: the nightly rebuild, Reconcile Stats, a finished render and a deleted file. Never pick a cover in application code.

The automatic order uses `primary_sort_tier`, a computed column maintained by the `trg_compute_primary_sort_tier` database trigger. The tier is assigned automatically whenever an asset is inserted or updated:

Cover order ([company rule](https://github.com/popcre/shared-db/blob/main/docs/business-rules/digital-assets-and-file-integrity.md#comp-files-imported-automatically-and-their-place-in-the-cover-order), owner ruling 2026-11-10): **3-4 view first, then mockup, then COMP**, then art, tech pack, generic artwork, packaging. "Has thumbnail" means a thumbnail exists without a thumbnail error. Matching is on the lowercase filename.

| Tier | Condition |
|------|-----------|
| 1 | Filename (without extension) contains `3-4` (thumbnail not required) |
| 2 | Has thumbnail AND filename contains `mockup` / `mock up` |
| 3 | Has thumbnail AND filename has a standalone `comp` (or `comp view`, `comp-view`, `comp_view`) |
| 4 | Has thumbnail AND filename contains `art` |
| 5 | Has thumbnail AND filename contains `tech pack` / `techpack` / `tech_pack` |
| 6 | Has thumbnail, none of the above or packaging, and not a PDF |
| 7 | Has thumbnail AND filename contains `packaging` |
| 8 | Has thumbnail, none of the above or packaging (PDFs) |
| 9 | No thumbnail, mockup |
| 10 | No thumbnail, COMP |
| 11 | No thumbnail, art |
| 12 | No thumbnail, tech pack |
| 13 | No thumbnail, none of the above or packaging |
| 14 | All others (no-thumbnail packaging) |

Within the same tier, the file added to PopDAM first (`created_at ASC`) is preferred.

For each group, `refresh_style_group_primaries` picks:
```sql
SELECT id FROM assets
WHERE style_group_id = <group_id>
  AND is_deleted = false
ORDER BY (id IS NOT DISTINCT FROM <chosen_cover_asset_id>) DESC,
         primary_sort_tier ASC, created_at ASC
LIMIT 1
```

---

## Tag Propagation (retired)

Tags, characters and metadata are no longer copied from one file to the others in its group. `refresh-group-metadata` replaced it: it refreshes the group's own facts and its search document and never writes to an asset (`apps/worker/src/handlers/group-metadata-refresh.ts`). The old names `propagate-group-tags`, `bulk-propagate-group-tags` and `sync-group-tags` still work and run that refresh.

---

## Designer Rollup

Three designer fields on `assets` are extracted by AI from Tech Pack thumbnails:
- `designer_name`
- `technical_designer_name`
- `freelancer_name`

The `trg_sync_designer_to_style_group` database trigger fires whenever any of these fields change on an asset. It:
1. Collects the distinct values of each designer field across all non-deleted members of the group.
2. If all members agree (one distinct value), writes that value to the `style_groups` row.
3. If members disagree (multiple distinct values), sets `designer_conflict = true` on the group and leaves the group-level fields as the most common value.
4. If all members have NULL, clears the group-level fields.

`designer_conflict = true` is surfaced in the UI as a warning badge on the style group card.

---

## Cover Description Rollup

The `trg_sync_cover_description_to_style_group` trigger fires when `assets.cover_description` changes. It propagates the non-null cover description from the primary asset to the `style_groups.cover_description` column.

---

## Style Group Columns Reference

| Column | Type | Notes |
|--------|------|-------|
| `id` | `uuid PK` | |
| `sku` | `text UNIQUE NOT NULL` | Product SKU code |
| `folder_path` | `text NOT NULL` | NAS relative folder path |
| `primary_asset_id` | `uuid FK NULL` | References `assets(id)`, SET NULL on delete |
| `chosen_cover_asset_id` | `uuid FK NULL` | File a person chose with "Set as cover"; references `assets(id)`, SET NULL on delete |
| `asset_count` | `int DEFAULT 0` | Count of non-deleted member assets |
| `latest_file_date` | `timestamptz NULL` | Most recent `modified_at` among members |
| `workflow_status` | `workflow_status DEFAULT 'other'` | Mirrors primary asset's status |
| `is_licensed` | `boolean DEFAULT false` | True if any member is licensed |
| `licensor_code` | `text NULL` | Licensor short code (from ERP or metadata) |
| `licensor_name` | `text NULL` | Licensor display name |
| `property_code` | `text NULL` | Property short code |
| `property_name` | `text NULL` | Property display name |
| `product_category` | `text NULL` | Top-level product category |
| `division_code` | `text NULL` | Division code (from ERP). Blank when ColdLion does not have the item; never guessed |
| `division_name` | `text NULL` | Division display name |
| `mg01_code` through `mg06_code` | `text NULL` | Merchandise group codes (6 tiers) |
| `mg01_name` through `mg06_name` | `text NULL` | Merchandise group names (6 tiers) |
| `size_code` | `text NULL` | Size code |
| `size_name` | `text NULL` | Size display name |
| `cover_description` | `text NULL` | AI-generated product description |
| `designer_name` | `text NULL` | Rolled up from member assets |
| `technical_designer_name` | `text NULL` | Rolled up from member assets |
| `freelancer_name` | `text NULL` | Rolled up from member assets |
| `designer_conflict` | `boolean NOT NULL DEFAULT false` | True when members disagree on designer |
| `primary_asset_type` | `text NULL` | Mirrors `asset_type` of primary asset |
| `created_at` | `timestamptz DEFAULT now()` | |
| `updated_at` | `timestamptz DEFAULT now()` | |

---

## Zombie Groups

A zombie group is a style group whose `primary_asset_id` points to an asset that has moved to a different group, or whose `asset_count` is stale (non-zero in the DB but zero actual members). Zombies occur when:

1. A rebuild stops after moving files between groups but before computing counts.
2. An asset is manually reassigned via SQL without updating group counts.
3. A group's only asset is deleted but `reconcile-style-group-stats` hasn't run yet.

**Symptom:** The style group detail panel shows no metadata, no primary image, and no asset list.

**Fix:** Run `reconcile-style-group-stats` (or the full `rebuild-style-groups` for a thorough cleanup). This resets `asset_count` to the true count and clears stale `primary_asset_id` references.

---

## Conflict: rebuild-style-groups ↔ ai-tag-*

The rebuild can move a file to another group, or remove its group, while tagging is reading `style_group_id`. Tagging could then use the wrong group's details for that file.

These operations are listed as cross-lane conflicts in `OP_CONFLICTS` (`operation-policy.js`). The system will refuse to promote one if the other is running, and the admin-api returns HTTP 409 if the UI tries to force it. See `docs/BULK_JOBS.md` for full conflict map details.

---

## Reconcile vs Rebuild

| | `reconcile-style-group-stats` | `rebuild-style-groups` |
|---|---|---|
| Moves files to the group for their SKU | No | Yes (step 1) |
| Recalculates asset_count | Yes | Yes (step 2) |
| Recalculates primary_asset_id | Yes | Yes (step 3) |
| Clears style_group_id on assets | No | Only where the path no longer has a SKU |
| Deletes groups | No | Only empty ones (step 4) |
| Safe to run on live system | Yes | Caution — see conflicts |
| Duration | Minutes | Minutes to hours |
| Use when | Counts are stale or primary is wrong | SKU assignments are wrong or groups are wrong |

## Ingestion freshness contract

During file ingestion, PopDAM assigns the asset to its SKU's style group before
returning success to the Bridge Agent.  It does not run an exact group-member
count per file: the statement-level asset-membership trigger updates the cached
`asset_count`, and the bounded `reconcile-style-group-stats` worker operation
plus the nightly reconciliation repair any historical drift.  Repeated scans
do not rewrite unchanged group metadata or an already-correct membership.
