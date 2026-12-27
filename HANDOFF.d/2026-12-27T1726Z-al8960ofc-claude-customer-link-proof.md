---
issue: 2299
status: OPEN
owner: claude/handoff-customer-link-proof
---
# HANDOFF: last proof of automatic customer links (2026-12-27T1726Z, al8960ofc/claude)

## 0. Business decisions only the owner can make
- BLOCKING: none for the proof.
- RECOVERABLE: none.
- NOT PART OF THIS WORK, AND NOBODY IS ON IT: 2,254 older files have a customer link that differs from what their folder resolves to now. Nearly all belong to one retailer that was once grouped under its parent and now has its own record. Recommendation: first check the split read-only against the business rules, then ask the owner to approve one exact correction. Nothing needs an answer before that check.

Already settled, do not ask again: the owner approved filling the missing links on December 24, 2026, and that is done. Two folder labels were ruled not to be customers, so their 97 style groups stay unlinked.

## 1. What this application is
PopDAM is POP Creations' library of design files, used by staff at https://dam.designflow.app. Code: https://github.com/u2giants/popdam3. Its data is in the company's shared Supabase database (project `qsllyeztdwjgirsysgai`). Changes to that database's structure are made in https://github.com/popcre/shared-db. A "style group" is one product's set of files. Each file and group sits in a folder, and the folder name says which customer it is for.

## 2. What we set out to do, and why
In the Library, choosing any customer showed 0 style groups and an empty Program list. The goal was to find the cause, restore the filter, and stop it from happening again. Record: https://github.com/u2giants/popdam3/issues/2299 (application) and https://github.com/popcre/shared-db/issues/8331 (database).

## 3. Current state
Done and live:
- Missing links filled on December 24, 2026. On December 25: 2,534 groups and 72,311 files linked, 0 that could be linked missing. The live filter was checked on December 24 and showed groups and programs.
- Automatic linking, applied in production by 3:26 AM EST on December 25: https://github.com/popcre/shared-db/pull/8333 (version `20261226165502`) and https://github.com/popcre/shared-db/pull/8358 (version `20261226165602`), both merged.
- The guide: https://github.com/u2giants/popdam3/blob/main/docs/PATH_ATTRIBUTES.md (https://github.com/u2giants/popdam3/pull/2314 and https://github.com/u2giants/popdam3/pull/2424, both merged).
- The new triggers linked 2 groups and 2 files when those rows were re-saved.

Not done: nobody has seen a newly added file or group get its link in production. By December 27, about 12:25 PM EST, only 2 files had arrived, neither in a known customer's folder. No code is unmerged.

## 4. What did not work
- The first database test run failed because the empty-database baseline put the old function bodies back after the migration. The two functions were removed from that baseline in https://github.com/popcre/shared-db/pull/8333.
- An automated review found that a group could lose its link if its customer was renamed and its folder was then rewritten. The open finding (https://github.com/popcre/shared-db/issues/8334) held the first change out of production until https://github.com/popcre/shared-db/pull/8358 merged.
- That second change first failed a required check because a migration that replaces an existing function must carry a `-- derived-from: <version>` line.
- Checking for new files over the holiday and weekend found almost nothing. Few files are added on those days.

## 5. Root causes and key findings
- The Library filter reads `customer_id`. It was filled once, in July 2026, and nothing filled it for new rows.
- Until October 2, 2026 (https://github.com/u2giants/popdam3/commit/67685c550) the nightly rebuild deleted and recreated every group, which erased the group links.
- The customer list looked healthy because it also counts files, and older files had kept their links.
- Links are now set by `public.trg_set_sg_path_attrs` and `public.trg_set_asset_path_attrs`, which call `public.dam_resolve_customer`: https://github.com/popcre/shared-db/blob/main/supabase/migrations/20261226165602_dam_group_customer_link_keep.sql and https://github.com/popcre/shared-db/blob/main/supabase/migrations/20261226165502_dam_path_customer_link.sql. Tests: https://github.com/popcre/shared-db/blob/main/supabase/tests/dam_path_customer_link_contracts.sql

## 6. Exact next steps
Step 1 is the check below. You will know it worked when both issues are closed with the counts posted. The same text is at https://github.com/u2giants/popdam3/issues/2299#issuecomment-8126185700.

**When:** Monday, December 28, 2026, about 1:36 PM EST, then once each weekday until it passes. New files rarely arrive on weekends.

**Query** (read-only, Supabase project `qsllyeztdwjgirsysgai`):

```sql
select 'file' as kind, count(*) as added,
       count(*) filter (where r.cid is not null) as in_known_customer_folder,
       count(*) filter (where r.cid is not null and t.customer_id is not null) as linked,
       count(*) filter (where r.cid is not null and t.customer_id is null) as missed
from public.assets t
cross join lateral (select public.dam_resolve_customer(t.customer) as cid) r
where t.created_at > '2026-12-25 03:26:56-05'
union all
select 'group', count(*),
       count(*) filter (where r.cid is not null),
       count(*) filter (where r.cid is not null and t.customer_id is not null),
       count(*) filter (where r.cid is not null and t.customer_id is null)
from public.style_groups t
cross join lateral (select public.dam_resolve_customer(t.customer) as cid) r
where t.created_at > '2026-12-25 03:26:56-05';
```

**Starting values** (December 27, 2026, about 12:25 PM EST): files 2 added, 0 in a known customer's folder, 0 linked, 0 missed. Groups 0, 0, 0, 0. The cut-off is when the second change finished applying.

**Pass:**
1. `linked` is at least 1 and `missed` is 0. A file row or a group row is enough for popcre/shared-db#8331. The box in u2giants/popdam3#2299 that names a newly added group needs a group row.
2. In the live Library (https://dam.designflow.app), All files, choosing that customer shows the recent files. This covers the last box in #2299.

**Not a pass, not a failure:** `in_known_customer_folder` is 0. Check again the next weekday.

**Failure:** `missed` is above 0. Read the two trigger functions in production and find out why before filling anything.

**After it passes:** tick the boxes and comment the counts on both issues. In shared-db, record completion for #8331 with `node scripts/manage-migration-coordination.mjs --complete-work --issue 8331 --report-file report.json`, using:

```json
{"schema_version":1,"work_issue":8331,"outcome":"merged","pr":8333,"merge_sha":"9d6e4984809714f654882fc617e5d204a8bf89be","migration_versions":["20261226165502"]}
```

Then close both issues. Post no customer names, SKUs or file paths.

Step 2, separate and not started: the 2,254 files in section 0. Read "Not included" in https://github.com/u2giants/popdam3/issues/2299. You will know it worked when the split is confirmed or rejected with evidence and an exact correction is ready for the owner's OK.

Step 3: delete this file once step 1 is closed and step 2 has its own issue. You will know it worked when the file is gone from `main`.

## 7. Constraints and gotchas
- Production is read-only for this check. A data correction needs the owner's OK. Structure changes go through https://github.com/popcre/shared-db only.
- Both repositories are public: no customer names, SKUs, staff names or file paths in posts.
- The completion record for #8331 cannot be changed once written. Write it only after the check passes.
- A customer or alias added later does not link rows that already exist. They must be filled again.

## 8. Access and environment
The query runs through the Supabase connector, or with the token in the 1Password vault `vibe_coding`, item "Supabase CLI Personal Access Token". The Library check needs a browser signed in to PopDAM. The values from before the fill are in the owner's private Dropbox AI folder, under `popdam3-customer-link-fill-20261224`. They contain private data and must not be posted.

## 9. Open questions and risks
- If `missed` is above 0, adding a row behaves differently from re-saving one. Start with the insert branch of the two functions.
- New groups are rarer than new files, so the group box in #2299 may take longer.
