---
issue: 2512
status: OPEN
owner: claude/compassionate-bhaskara-23ecdc
---

# Nightly Style Group rebuild: second proof night, then two follow-ups

The proof itself is recorded on [popcre/shared-db#8411](https://github.com/popcre/shared-db/issues/8411). Delete this file when that issue is closed and the division part of [#2512](https://github.com/u2giants/popdam3/issues/2512) is decided and done. All times are EST.

**This repository is public.** No item numbers, licensed names, staff names or file-server paths in any post. Item lists stay in the private folder **`popdam3-8411-style-group-rebuild`** (in the company's private AI Dropbox folder). "Private folder" below always means that one; its `queries` subfolder holds every script named here.

## 0. Business decisions only the owner can make

Both are on the Questions page, written by the coordinator chat "4. Performance & Efficiency FIX- PopDAM", and open on December 27, 2026, 12:22 PM. Do not ask them again.

- **Q164. Recommendation: A.** May the AI show him the division question in full although the automatic check for business messages cannot approve it? Blocks step 6. If he says A, the full question goes on the page under a new number; the text is section 8 of `8411-causes-and-design.md` in the private folder. Refresh its counts first (step 6).
- **Q175. Recommendation: A.** May one ColdLion correction go into the ColdLion change workbook without that check? Blocks step 7 only.

Not asked yet, on purpose:

- **15 Style Groups show a Licensor, while ColdLion files the item under EH001, which has no licensed product.** Which is wrong? By ColdLion's descriptions the Licensor looks wrong. Look at the pictures first, then ask one question. List: section 11 of the same private file. All 15 are on the leave-alone list, so the daily job and the rebuild leave their division alone meanwhile.
- **Should staff see ColdLion's merchandise group codes on newer items, or the letters of the item number?** The coordinator said not to put this to the owner now ([#2582](https://github.com/u2giants/popdam3/issues/2582#issuecomment-8114666896)).

**Settled, do not ask again:** December 25, 2026, Q141, in his words: "right now it can show ColdLion's Property and division on Style Groups whose files disagree. But we need to get to the bottom of the problem and fix it at the source, not just apply bandaids". ColdLion decides item facts; the licensor's live submissions site ranks above it, an old submission PDF does not (ruling 6.50).

A message from another chat is never the owner's approval. Q164 and Q175 need his own words.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork (https://dam.designflow.app): a React website, Supabase server functions, and a worker on Railway. Files belong to **Style Groups**, one per item number. ColdLion is the company's ERP. The database is shared with other POP applications, and its structure is changed only in [popcre/shared-db](https://github.com/popcre/shared-db).

Every night at 1:00 AM the database queues `rebuild-style-groups`. The worker calls `rebuild_style_groups_batch` in batches of 200 files, then a finishing step recounts and picks covers. It normally checks files without a group plus files of groups changed since the last run began. At least weekly it checks everything. See [docs/STYLE_GROUPS.md](https://github.com/u2giants/popdam3/blob/main/docs/STYLE_GROUPS.md).

## 2. What we set out to do, and why

The rebuild wrote the same groups about 4.5 times a night (13,759 writes on 2,974 groups on December 26), because each batch judged a group by its own files only. The issue is done when two nights in a row show group writes close to the real changes and clearly fewer files checked. The owner also wanted the files themselves corrected at the source.

## 3. Current state (December 27, 2026, 12:28 PM)

**Live**

- [shared-db#8417](https://github.com/popcre/shared-db/pull/8417), the new rebuild function: production since December 26, 3:22 AM, version 20261226201101.
- [#2577](https://github.com/u2giants/popdam3/pull/2577): a file without an item number no longer blanks its group. Proven live.
- [#2574](https://github.com/u2giants/popdam3/pull/2574): the daily comparison of files with ColdLion. Merged December 27, 5:05 AM, [proven](https://github.com/u2giants/popdam3/issues/2512#issuecomment-8117789032). Licensing follows ColdLion; the division part is **off** (`FILES_FOLLOW_COLDLION` → `on: false`, read again at 12:22 PM; 122 items on the leave-alone list; no pending markers).
- [#2682](https://github.com/u2giants/popdam3/pull/2682), written by the automatic review fixer, merged December 27, 12:16 PM. It changes how #2574 treats old-style leave-alone entries, files without an item number, and items that ColdLion lists only as not current. **Not checked live** (step 3).

**First proof night, December 27: good on values and writes, not on files checked**

| | December 26 (old) | December 27 | Expected for December 28, read at 12:27 PM |
|---|---|---|---|
| Group writes | 13,759 on 2,974 groups | 351 on 351 | 11, plus late changes |
| Files checked | 103,983 | 100,505 | 66,346, plus files of groups changed later |

All 368 predicted groups got the predicted values, none moved away from ColdLion, and a second run would have changed 0. [Figures](https://github.com/popcre/shared-db/issues/8411#issuecomment-8114594483).

**The 66,346 files** (script `expect.sql`): 59,886 without a group, 2,903 of groups the last rebuild wrote itself, 3,441 of groups changed during the day, and 116 of the groups #2574 changed.

**What moved on December 27 between 5:14 AM and 12:22 PM.** File intake, by ordinary scans, changed the division on 1,077 files, every one to a division ColdLion has for that item, and on 136 groups, all to ColdLion's. That is not the switched-off daily job. 169 groups changed something; the list is `groups-moved-day27-0514-to-1222.csv`.

**Not seen live yet:** a blank division for an item ColdLion does not have, and the refusal of a file when the ColdLion look-up fails. No new file had arrived by 12:22 PM.

**Database:** no claim, lock or stage is held; `ai-shared-db-closeout-check` returned success on December 27, about 12:26 PM. No structural change is in progress, this work has written nothing to preview outside #8417's normal rehearsal, and no pull request is parked or held for promotion.

**Code:** nothing unmerged except this file and one paragraph in `docs/STYLE_GROUPS.md`, in the same pull request.

## 4. What did not work

- **Following ColdLion's merchandise group codes in the rebuild.** The first version did. ColdLion rebuilt those codes in May 2025, so new codes would have landed beside old names on older items. Left out, and also the size code, which is a placeholder in ColdLion.
- **Treating submission PDFs as higher than ColdLion.** Wrong reading of ruling 6.50. A differing PDF is a reason to look. The private list of 339 such items is **not** a correction list; some of the submissions look wrong themselves.
- **Using `updated_at` to separate night from day.** The cover step saves every group each night at about 1:06 to 1:09 AM, so that time says nothing. A copy of the values just before the run is needed.
- **Matching files to ERP rows by item number and division.** A wrong division then protects itself. Match by item number.
- **Expecting fewer files on the first night.** The old function's own writes on December 26 had most likely marked about 40,600 files as changed.
- **Predicting #2574's first run without the contradictory-codes rule.** 42 files of 5 items kept their values, correctly, because ColdLion's own Licensor and Property codes for them contradict each other.
- **Sending the Q164 text or the correction another way.** The delivery check answers `trusted-delivery-authority-unavailable`. It withholds; do not go round it.

## 5. Root causes and key findings

- **Wrong divisions:** intake used to guess the division from the first letter of the item number (48,026 of 90,640 files that ColdLion knows were wrong or blank). Stopped by [#2444](https://github.com/u2giants/popdam3/pull/2444).
- **Wrong Property:** ColdLion corrected the item after the file was read, and nothing looked again. Repaired by [#2583](https://github.com/u2giants/popdam3/pull/2583), [#2586](https://github.com/u2giants/popdam3/pull/2586) and #2574.
- **Files read again move to ColdLion's division by themselves**, also for items on the leave-alone list: 11 did before the first night. The coordinator decided that intake stays as it is; do not add the list to intake.
- **Two steps write merchandise group codes in two forms:** intake writes the letters of the item number, "Apply ERP enrichment" copies ColdLion's codes. Do not start that enrichment in apply mode until the code question in section 0 is decided.

**From the private design file, not on GitHub before**

- Moving a division does not change what the first merchandise group means: that list is the same in the three divisions. Older items keep their own older codes.
- The Library filters use neither division nor merchandise group. Staff see the division on the group page. A wrong division also hides ColdLion's description and date there (read from the code, not opened).
- Switching the division part on was measured on a copy on December 25: 46,377 files, a second run wrote 0. About 6,600 groups get their search entry rewritten in the database, no picture index is lost, and no tagging starts. Scheduled jobs inside the database were not traced.
- 184 items break the division table in ColdLion itself (for example storage in CW001). They are to be reported for ColdLion, not corrected in PopDAM. 107 of the 122 leave-alone entries come from this, the other 15 from the EH001 question. One entry also holds licensing, because our own artwork does not decide between two Properties.
- 129 items in 348 files are unknown to ColdLion and keep a guessed division. Blanking them is a separate correction on #2582.
- 1,191 groups had only blank divisions, mostly because no item number was saved. Reading those files again is #2582.
- One canvas has the wrong Property and description in ColdLion, proven by its artwork. That is the row of Q175.
- A blank division has one real cost: the category job matches on item number and division, so it skips such a file until the division is filled.

## 6. Exact next steps

**Database reads.** Use the read-only login in section 8. The Supabase connector points at production and can write, so do not use it for this. Each script opens its own `BEGIN READ ONLY`.

1. **December 28, 2026, between 12:35 and 12:55 AM: save the values.**
   - Run [`preview3.sql`](#preview3sql) to `before28.csv` and [`expect.sql`](#small-queries) on the screen. Copy both results to the private folder.
   - Run the setting check under [Small queries](#small-queries). If `on` is no longer `false`, stop and ask the coordinator who changed it.
   - *It worked when* the file has about 11,731 rows and its `read_at` is before 1:00 AM.
   - *If this moment was missed:* `all-groups-20261227T1222EST.csv` in the private folder is the fallback. Changes made after 12:22 PM can then not be told apart from the night's. Say so, or use the next night.
2. **December 28, after 2:20 AM: the second proof night.** The quiet window for the measurement of [#2209](https://github.com/u2giants/popdam3/issues/2209) is 1:00 to 2:20 AM.
   - Run the run query under [Small queries](#small-queries). `group_writes` and `files_checked` are the two figures. The status must be `completed`.
   - Run `preview3.sql` to `night28.csv` in the private folder. Then, inside `queries`: `python night.py ../before28.csv ../night28.csv`. On the first night's two files it gives back that night's published figures: 368 predicted, 6 folders differing, 596 outside, 528 of those by division, 0 away, 11 listed, 0 on a second run.
   - **The 47 groups #2574 changed are counted apart.** They are in `groups-touched-by-2574.csv` (group id, item, and whether the rebuild will still change it: 1 of 47). `night.py` prints how many of them are among the predicted changes and how many among the others. `expect.sql` prints their files in its own column, 116 on December 27. Report them on a line of their own and subtract them from the night's writes and files checked.
   - Groups that intake moved during the day appear in `expect.sql` as `changed_during_day`. They are real changes, not repeats.
   - **Good night:** writes about equal to the prediction in `before28.csv`; 0 moved away from ColdLion; a second run would change 0; files checked about the `expect.sql` total of 12:41 AM and clearly under 100,505.
   - **If files checked stays near 100,000**, first find out whether it was the weekly full run, due December 29 or 30. A full run checks everything and cannot serve as a proof night. If it was not one, the explanation in section 4 is wrong; find out which groups were marked as changed.
   - **If a group moved away from ColdLion, stop and tell the coordinator.**
   - The PopSG run of [#2206](https://github.com/u2giants/popdam3/issues/2206) continues after 2:25 AM that night; start nothing heavy.
   - *It worked when* the figures are posted on shared-db#8411, with the 47 groups and the day's changes kept apart. If the night is not clean, use the next night that is not a full run.
3. **Same morning: #2574 and #2682 after a day of use.** Run the new-file queries under [Small queries](#small-queries). They show whether a new file of an unknown item got a blank division. Check that the worker runs a version with #2682, that the daily job wrote no division, and that no leave-alone item changed licensing. *It worked when* the result is on #2512. If no such file arrived, write that and look again later; do not make one up.
4. **After two good nights: one follow-up in shared-db, in two parts, claim-first.** Load the skill `shared-db-change`, claim both functions on shared-db#8411, and start in an own worktree there.
   - **Part 1, `rebuild_style_groups_batch`:** ColdLion items that are not current decide nothing. `coldlion_items` in the function reads `api.plm_item_list` without testing `is_current`. A group whose only ColdLion item is not current keeps its values. An item listed twice, once current and once not, has one answer: the current row. On December 26, 149 groups had an item listed twice, and 137 of them had another division than the current row, so expect about that many one-time changes. [Written request](https://github.com/popcre/shared-db/issues/8411#issuecomment-8088755263).
   - **Part 2, `refresh_style_group_primaries`:** skip a group whose cover does not change, as `refresh_style_group_counts_batch` already does. Today it saves all 11,753 groups every night. **First check that nothing relies on every group's `updated_at` moving each night:** search refresh, website caches, reports, other applications. If something does, change that first or report it.
   - Tests: both cases of each rule, and a second run that writes 0. Before release, save the values again and list the groups that will change. Release only by the normal pull request and automatic promotion.
   - *It worked when* the version is on production, the predicted groups changed once, and the next night saves only groups that really changed.
5. **Then close shared-db#8411** with both nights' figures and the result of step 4, delete this file under the successor rule, and tell the coordinator. *It worked when* the issue is closed and its four checklist items are ticked.
6. **Q164, only after the owner's A in his own words.** Refresh the counts in section 8 of the private file: groups with exactly one ColdLion division that differs from the group's, leave-alone items left out. It was 5,200 on December 25, and about 4,500 differing plus 1,050 blank on December 27, 2:10 AM; the method was the same for the two dates except that the second is split. It falls as intake moves groups. Give the text to the coordinator, who posts it.
   - **If the division question itself is then answered yes:** save all file and group values and count what will change, then set `on` to `true` through PopDAM's own settings route, not between midnight and 5 AM, and not during a scan or a paid job. Let it finish, then prove that a second full run writes 0. The night after it cannot be a proof night.
   - *It worked when* no file of a current ColdLion item differs on division except leave-alone items.
7. **Q175, only after his A in his own words.** Load the skill `coldlion-mg-changes`, run its check again, and add the one row to the existing workbook. The draft is in section 9 of the private file. Note there: another item already has exactly the corrected description, so the two will read the same. *It worked when* the row is in the workbook and the check says OK.
8. **[#2583](https://github.com/u2giants/popdam3/pull/2583): waiting for an answer.** On December 25, 4:25 PM, its chat was asked for any objection to #2574 taking over, and whether about 1,280 files saved at 4:00 PM were its own repair. No answer by December 27, 12:20 PM; its issue #2581 is closed as done. An objection or a missed case: stop and tell the coordinator. *Done when* it is answered, or the daily comparison has shown a week without unexplained differences.

## 7. Constraints and gotchas

- No live value is changed or put back by hand. A bulk change needs counts, a saved copy and the owner's yes.
- No worker restart while a job runs. Leave the start button for PopSG file tagging alone.
- The scripts read times in Eastern time because they set the time zone. On the Windows computer used here, `TZ=America/New_York date` prints a time five hours wrong; use PowerShell's `Get-Date`.
- popdam3 has no merge queue; shared-db has one. Database changes never go to production by hand.
- `preview3.sql` repeats the live function's rule. After step 4, part 1, it must get the same `is_current` test, or its prediction will be wrong.
- Reminders set in the old chat ended with it. Nothing runs by itself on December 28.

## 8. Access and environment

- Database: host `aws-1-us-east-1.pooler.supabase.com`, port 6543, database `postgres`, user `ai_readonly_reader.<production ref>` (`ai-private-config value supabase_shared_prod_ref`). Password: 1Password vault `vibe_coding`, item `tfjjww3u5vmaawzl5uf4d7vsfm`, field `password`, passed as `PGPASSWORD` by the 1Password tool `op_run`. Set `PGSSLMODE=require` and `PGCLIENTENCODING=UTF8`. Never pass `PGOPTIONS` or a session-level `SET` on this port.
- Call: `psql -X -q -A -t … -f preview3.sql -o before28.csv`. It takes about 17 seconds.
- `gh` is signed in. Railway and Supabase connectors were available for reading.

## 9. Open questions and risks

- **It is unproven that files checked will fall** until December 28. The 12:27 PM count supports it.
- 40 groups lost ColdLion's second merchandise group code on the first day, by intake; 181 more can. In 38 of them no name changed. Not to be fixed now (coordinator, December 27, 2026).
- Typed search was down on December 27 from about 4:25 AM and answered again by 5:19 AM. [#2190](https://github.com/u2giants/popdam3/issues/2190) owns it. It started before #2574 was released.
- Decided December 27, 2026, by the coordinator: intake does not read the leave-alone list; the first proof night counts; the cover step goes with the not-current rule.

## Small queries

```sql
-- the run: group writes and files checked
BEGIN READ ONLY; SET LOCAL statement_timeout='60s'; SET LOCAL TimeZone='America/New_York';
SELECT started_at, ended_at, status, progress->>'groups' AS group_writes, progress->>'rows_examined' AS files_checked, progress
FROM public.bulk_operation_runs WHERE operation='rebuild-style-groups' ORDER BY ended_at DESC LIMIT 3;
COMMIT;
```

```sql
-- setting check: `on`, pending markers, running scan and jobs
\set ON_ERROR_STOP 1
BEGIN READ ONLY; SET LOCAL statement_timeout='120s'; SET LOCAL TimeZone='America/New_York';
SELECT 'now', now();
SELECT key, value->>'on', (SELECT count(*) FROM jsonb_object_keys(value->'leave_alone')), updated_at FROM admin_config WHERE key='FILES_FOLLOW_COLDLION';
SELECT 'pending', count(*) FROM admin_config WHERE key LIKE 'FILES\_FOLLOW\_COLDLION\_PENDING\_%';
SELECT 'scan', value->>'status', updated_at FROM admin_config WHERE key='SCAN_PROGRESS';
SELECT 'ops', k, v->>'status' FROM admin_config, jsonb_each(CASE WHEN jsonb_typeof(value)='object' THEN value ELSE '{}' END) e(k,v) WHERE key='BULK_OPERATIONS' AND jsonb_typeof(v)='object' AND v->>'status' IN ('running','queued','interrupted','pending');
COMMIT;
```

```sql
-- new and touched files since the release of #2574
BEGIN READ ONLY; SET LOCAL statement_timeout='120s'; SET LOCAL TimeZone='America/New_York';
SELECT 'scan', value->>'status', value->>'started_at', updated_at FROM admin_config WHERE key='SCAN_PROGRESS';
SELECT 'touched since release', count(*), count(*) FILTER (WHERE sku IS NOT NULL AND division_code IS NULL), max(updated_at) FROM assets WHERE updated_at>'2026-12-27 05:07:00-05';
SELECT 'new since release', count(*), count(*) FILTER (WHERE sku IS NOT NULL), count(*) FILTER (WHERE sku IS NOT NULL AND division_code IS NULL) FROM assets WHERE created_at>'2026-12-27 05:07:00-05';
SELECT 'new, item missing in ColdLion but division set', count(*) FROM assets a WHERE created_at>'2026-12-27 05:07:00-05' AND division_code IS NOT NULL AND NOT EXISTS (SELECT 1 FROM api.plm_item_list i WHERE i.style_number=a.sku AND i.is_current);
SELECT 'new, ColdLion has it but division differs', count(*) FROM assets a WHERE created_at>'2026-12-27 05:07:00-05' AND a.sku IS NOT NULL AND EXISTS (SELECT 1 FROM api.plm_item_list i WHERE i.style_number=a.sku AND i.is_current) AND NOT EXISTS (SELECT 1 FROM api.plm_item_list i WHERE i.style_number=a.sku AND i.is_current AND i.division_code=a.division_code);
SELECT 'typical day new items without ColdLion', date_trunc('day',created_at)::date, count(*) FILTER (WHERE sku IS NOT NULL), count(*) FILTER (WHERE sku IS NOT NULL AND NOT EXISTS (SELECT 1 FROM api.plm_item_list i WHERE i.style_number=a.sku)) FROM assets a WHERE created_at>now()-interval '5 days' GROUP BY 2 ORDER BY 2;
COMMIT;
```

```sql
-- expect.sql: what the next run will check. The private copy has the 47 group ids filled in.
BEGIN READ ONLY; SET LOCAL statement_timeout='90s'; SET LOCAL TimeZone='America/New_York';
WITH since AS (SELECT started_at t, ended_at e FROM public.bulk_operation_runs WHERE operation='rebuild-style-groups' AND status='completed' ORDER BY ended_at DESC LIMIT 1),
listed(id) AS (SELECT unnest('{<ids from groups-touched-by-2574.csv>}'::uuid[])),
c AS (SELECT a.id, a.style_group_id g, a.style_group_changed_at fc, g.style_group_changed_at gc, l.id IS NOT NULL listed, s.e
 FROM public.assets a CROSS JOIN since s LEFT JOIN public.style_groups g ON g.id=a.style_group_id LEFT JOIN listed l ON l.id=a.style_group_id
 WHERE NOT a.is_deleted AND (a.style_group_id IS NULL OR a.style_group_changed_at>s.t OR g.style_group_changed_at>s.t))
SELECT 'read '||now()||' since '||(SELECT t FROM since), count(*) AS files_to_check, count(*) FILTER (WHERE g IS NULL) AS no_group,
 count(*) FILTER (WHERE listed) AS in_2574_list, count(*) FILTER (WHERE g IS NOT NULL AND NOT listed AND greatest(fc,gc)<=e) AS written_by_last_rebuild,
 count(*) FILTER (WHERE g IS NOT NULL AND NOT listed AND greatest(fc,gc)>e) AS changed_during_day, count(DISTINCT g) AS groups FROM c;
COMMIT;
```

## preview3.sql

One row per Style Group with files of its own: `old_` is what it shows now, `new_` what the rebuild would write.

```sql
\set ON_ERROR_STOP 1
BEGIN READ ONLY; SET LOCAL statement_timeout='180s'; SET LOCAL TimeZone='America/New_York';
COPY (WITH grouped_assets AS (SELECT a.id, sg.sku FROM public.assets a JOIN public.style_groups sg ON sg.id=a.style_group_id WHERE NOT a.is_deleted),
  group_file_ids AS (
    SELECT ga.sku, ga.id FROM grouped_assets ga
    UNION
    SELECT sg.sku, a.id
    FROM (SELECT DISTINCT sku FROM grouped_assets) t
    JOIN public.style_groups sg ON sg.sku = t.sku
    JOIN public.assets a ON a.style_group_id = sg.id AND a.is_deleted = false
    
  ),
  group_files AS (
    SELECT gf.sku, gf.id, a.relative_path,
           a.is_licensed, a.licensor_id, a.licensor_code, a.licensor_name,
           a.property_id, a.property_code, a.property_name,
           a.product_category, a.division_code, a.division_name,
           a.mg01_code, a.mg01_name, a.mg02_code, a.mg02_name,
           a.mg03_code, a.mg03_name, a.size_code, a.size_name,
      coalesce(NOT starts_with(upper(nullif(a.sku, '')), upper(gf.sku))
           AND NOT starts_with(upper(gf.sku), upper(nullif(a.sku, ''))), false) AS is_stray
    FROM group_file_ids gf
    JOIN public.assets a ON a.id = gf.id
  ),
  -- A stray file counts only for a new group that has no file of its own.
  deciding_files AS (
    SELECT gf.* FROM group_files gf
    WHERE NOT gf.is_stray
       OR (NOT EXISTS (SELECT 1 FROM public.style_groups sg WHERE sg.sku = gf.sku)
           AND NOT EXISTS (SELECT 1 FROM group_files own WHERE own.sku = gf.sku AND NOT own.is_stray))
  ),
  -- Division, merchandise group and size codes are judged one by one: a file can be
  -- right about one and wrong about another. A code always brings its own name.
  file_details AS (
    SELECT df.sku, df.id, d.kind, d.code, d.name
    FROM deciding_files df
    CROSS JOIN LATERAL (VALUES
      ('division', df.division_code, df.division_name),
      ('mg01', df.mg01_code, df.mg01_name),
      ('mg02', df.mg02_code, df.mg02_name),
      ('mg03', df.mg03_code, df.mg03_name),
      ('size', df.size_code, df.size_name)
    ) d(kind, code, name)
    WHERE d.code IS NOT NULL
  ),
  group_details AS (
    SELECT sg.sku, d.kind, d.code, d.name
    FROM public.style_groups sg
    CROSS JOIN LATERAL (VALUES
      ('division', sg.division_code, sg.division_name),
      ('mg01', sg.mg01_code, sg.mg01_name),
      ('mg02', sg.mg02_code, sg.mg02_name),
      ('mg03', sg.mg03_code, sg.mg03_name),
      ('size', sg.size_code, sg.size_name)
    ) d(kind, code, name)
    WHERE sg.sku IN (SELECT df.sku FROM deciding_files df) AND d.code IS NOT NULL
  ),
  -- ColdLion decides item facts, so it is asked only where the files disagree
  -- with each other or with the group. Its merchandise group codes are left out: they
  -- were rebuilt in May 2025 and mean something else on older items. So is its size
  -- code, the placeholder NS (docs/coldlion-issue3-verification-20260828.md).
  -- PopDAM's leave-alone list (setting FILES_FOLLOW_COLDLION, item number to
  -- {division, licensing}) names the parts of an item that ColdLion does not decide.
  coldlion_items AS MATERIALIZED (
    SELECT i.style_number, i.licensor_code, i.property_code, i.mg05_code,
           i.division_code,
           coalesce((SELECT a.value -> 'leave_alone' -> i.style_number FROM public.admin_config a
                     WHERE a.key = 'FILES_FOLLOW_COLDLION'), '{}'::jsonb) AS held
    FROM api.plm_item_list i
    WHERE i.style_number = ANY (ARRAY(
        SELECT df.sku FROM deciding_files df GROUP BY df.sku
        HAVING count(DISTINCT df.licensor_id) > 1 OR count(DISTINCT df.property_id) > 1
        UNION
        SELECT v.sku FROM (
          SELECT fd.sku, fd.code FROM file_details fd WHERE fd.kind = 'division'
          UNION
          SELECT gd.sku, gd.code FROM group_details gd WHERE gd.kind = 'division'
        ) v GROUP BY v.sku HAVING count(*) > 1))
  ),
  -- Items whose own Licensor and Property codes contradict each other are left out:
  -- either code can be the wrong one (u2giants/popdam3#2175). So are items whose latest
  -- submissions all name one other Property that ColdLion has a code for: licensing decides
  -- those first; the submission does not prove ColdLion wrong (owner ruling 6.50).
  coldlion_answers AS (
    SELECT DISTINCT i.style_number AS sku, l.id AS licensor_id, p.id AS property_id
    FROM coldlion_items i
    JOIN core.licensor l ON l.code = i.licensor_code
    JOIN core.property p ON p.licensor_id = l.id AND p.code = i.property_code
    WHERE (i.mg05_code IS NULL OR i.mg05_code = i.licensor_code)
      AND NOT i.held ? 'licensing'
      AND NOT EXISTS (
        SELECT 1
        FROM (
          SELECT min(latest.properties[1]) AS property_name
          FROM (
            SELECT s.properties, rank() OVER (ORDER BY s.submission_year DESC) AS age
            FROM plm.licensor_submission_pdf s
            JOIN plm.licensor_submission_pdf_capture c ON c.id = s.capture_id AND c.status = 'complete'
            WHERE s.style_code = i.style_number AND s.submission_year IS NOT NULL AND cardinality(s.properties) > 0
          ) latest
          WHERE latest.age = 1
          HAVING count(DISTINCT lower(latest.properties[1])) = 1 AND max(cardinality(latest.properties)) = 1
        ) submitted
        JOIN core.property sp ON sp.licensor_id = l.id AND lower(sp.name) = lower(submitted.property_name)
        WHERE sp.code IS NOT NULL AND sp.status <> 'inactive' AND lower(sp.name) <> lower(p.name))
  ),
  coldlion_details AS (
    SELECT i.style_number AS sku, 'division'::text AS kind, array_agg(DISTINCT i.division_code) AS codes
    FROM coldlion_items i
    WHERE i.division_code IS NOT NULL AND NOT i.held ? 'division'
    GROUP BY i.style_number
  ),
  -- 1. The division ColdLion has, when it has exactly one. 2. The code the group shows
  -- now. 3. The first file with a code; batches walk upwards by id, so a new group
  -- gets the same answer however its files are split. A group's own code counts only
  -- while a file has it or ColdLion confirms it.
  detail_codes AS (
    SELECT DISTINCT ON (c.sku, c.kind) c.sku, c.kind, c.code
    FROM (
      SELECT fd.sku, fd.kind, fd.code, fd.id FROM file_details fd
      UNION ALL
      SELECT gd.sku, gd.kind, gd.code, NULL::uuid
      FROM group_details gd
      JOIN coldlion_details cd ON cd.sku = gd.sku AND cd.kind = gd.kind AND gd.code = ANY (cd.codes)
    ) c
    LEFT JOIN coldlion_details cd ON cd.sku = c.sku AND cd.kind = c.kind
    LEFT JOIN group_details gd ON gd.sku = c.sku AND gd.kind = c.kind
    ORDER BY c.sku, c.kind,
      COALESCE(cardinality(cd.codes) = 1 AND c.code = cd.codes[1], false) DESC,
      COALESCE(c.code = gd.code, false) DESC,
      c.id
  ),
  -- The name comes from a file with the chosen code: the one the group shows now, else
  -- the first. For a merchandise group a name that is only a code ("F", or "DD" for DD)
  -- comes last, and never replaces the name the group shows for the same code.
  detail_pairs AS (
    SELECT DISTINCT ON (dc.sku, dc.kind) dc.sku, dc.kind, dc.code,
      CASE WHEN gd.code = dc.code AND gd.name IS NOT NULL AND (fd.name IS NULL OR b.is_bare)
           THEN gd.name ELSE fd.name END AS name
    FROM detail_codes dc
    LEFT JOIN file_details fd
      ON fd.sku = dc.sku AND fd.kind = dc.kind AND fd.code = dc.code AND fd.name IS NOT NULL
    LEFT JOIN group_details gd ON gd.sku = dc.sku AND gd.kind = dc.kind
    CROSS JOIN LATERAL (SELECT COALESCE(starts_with(dc.kind, 'mg')
      AND (length(btrim(fd.name)) <= 1 OR (length(fd.name) = 2 AND fd.name = dc.code)), false) AS is_bare) b
    ORDER BY dc.sku, dc.kind, COALESCE(gd.code = dc.code AND fd.name = gd.name, false) DESC, b.is_bare, fd.id
  ),
  sku_details AS (
    SELECT sku,
      max(code) FILTER (WHERE kind = 'division') AS division_code, max(name) FILTER (WHERE kind = 'division') AS division_name,
      max(code) FILTER (WHERE kind = 'mg01') AS mg01_code, max(name) FILTER (WHERE kind = 'mg01') AS mg01_name,
      max(code) FILTER (WHERE kind = 'mg02') AS mg02_code, max(name) FILTER (WHERE kind = 'mg02') AS mg02_name,
      max(code) FILTER (WHERE kind = 'mg03') AS mg03_code, max(name) FILTER (WHERE kind = 'mg03') AS mg03_name,
      max(code) FILTER (WHERE kind = 'size') AS size_code, max(name) FILTER (WHERE kind = 'size') AS size_name
    FROM detail_pairs
    GROUP BY sku
  ),
  ranked_files AS (
    SELECT df.*, sg.folder_path AS group_folder_path, sg.product_category AS group_product_category,
      ca.sku IS NOT NULL AS agrees_with_coldlion,
      array_to_string((string_to_array(df.relative_path, '/'))[
        1:array_position(string_to_array(df.relative_path, '/'), df.sku)], '/') AS file_folder_path
    FROM deciding_files df
    LEFT JOIN public.style_groups sg ON sg.sku = df.sku
    LEFT JOIN coldlion_answers ca
      ON ca.sku = df.sku AND ca.licensor_id = df.licensor_id AND ca.property_id = df.property_id
  ),
  -- Licensor and Property: the file that agrees with ColdLion, else the last file.
  -- Folder and product category: what the group shows now while a file still has it,
  -- else the first file. No answer depends on how the batches fall.
  sku_representatives AS (
    SELECT sku,
      (array_agg(file_folder_path ORDER BY COALESCE(file_folder_path = group_folder_path, false) DESC, id)
        FILTER (WHERE file_folder_path IS NOT NULL))[1] AS folder_path,
      (array_agg(is_licensed ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE is_licensed IS NOT NULL))[1] AS is_licensed,
      (array_agg(licensor_id ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE licensor_id IS NOT NULL))[1] AS licensor_id,
      (array_agg(licensor_code ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE licensor_code IS NOT NULL))[1] AS licensor_code,
      (array_agg(licensor_name ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE licensor_name IS NOT NULL))[1] AS licensor_name,
      (array_agg(property_id ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE property_id IS NOT NULL))[1] AS property_id,
      (array_agg(property_code ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE property_code IS NOT NULL))[1] AS property_code,
      (array_agg(property_name ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE property_name IS NOT NULL))[1] AS property_name,
      (array_agg(product_category ORDER BY COALESCE(product_category = group_product_category, false) DESC, id)
        FILTER (WHERE product_category IS NOT NULL))[1] AS product_category
    FROM ranked_files
    GROUP BY sku
  ),
  sku_with_folder AS (
    SELECT sr.*,
      sd.division_code, sd.division_name,
      sd.mg01_code, sd.mg01_name,
      sd.mg02_code, sd.mg02_name,
      sd.mg03_code, sd.mg03_name,
      sd.size_code, sd.size_name
    FROM sku_representatives sr
    LEFT JOIN sku_details sd ON sd.sku = sr.sku
  )
SELECT g.id, g.sku, g.folder_path AS old_folder_path, COALESCE(n.folder_path, g.folder_path) AS new_folder_path, g.is_licensed AS old_is_licensed, COALESCE(n.is_licensed, g.is_licensed) AS new_is_licensed, g.licensor_id AS old_licensor_id, COALESCE(n.licensor_id, g.licensor_id) AS new_licensor_id, g.licensor_code AS old_licensor_code, CASE WHEN l.id IS NOT NULL THEN l.code ELSE COALESCE(n.licensor_code, g.licensor_code) END AS new_licensor_code, g.licensor_name AS old_licensor_name, CASE WHEN l.id IS NOT NULL THEN l.name ELSE COALESCE(n.licensor_name, g.licensor_name) END AS new_licensor_name, g.property_id AS old_property_id, COALESCE(n.property_id, g.property_id) AS new_property_id, g.property_code AS old_property_code, CASE WHEN p.id IS NOT NULL THEN p.code ELSE COALESCE(n.property_code, g.property_code) END AS new_property_code, g.property_name AS old_property_name, CASE WHEN p.id IS NOT NULL THEN p.name ELSE COALESCE(n.property_name, g.property_name) END AS new_property_name, g.product_category AS old_product_category, COALESCE(n.product_category, g.product_category) AS new_product_category, g.division_code AS old_division_code, COALESCE(n.division_code, g.division_code) AS new_division_code, g.division_name AS old_division_name, CASE WHEN n.division_code IS NULL THEN g.division_name ELSE n.division_name END AS new_division_name, g.mg01_code AS old_mg01_code, COALESCE(n.mg01_code, g.mg01_code) AS new_mg01_code, g.mg01_name AS old_mg01_name, CASE WHEN n.mg01_code IS NULL THEN g.mg01_name ELSE n.mg01_name END AS new_mg01_name, g.mg02_code AS old_mg02_code, COALESCE(n.mg02_code, g.mg02_code) AS new_mg02_code, g.mg02_name AS old_mg02_name, CASE WHEN n.mg02_code IS NULL THEN g.mg02_name ELSE n.mg02_name END AS new_mg02_name, g.mg03_code AS old_mg03_code, COALESCE(n.mg03_code, g.mg03_code) AS new_mg03_code, g.mg03_name AS old_mg03_name, CASE WHEN n.mg03_code IS NULL THEN g.mg03_name ELSE n.mg03_name END AS new_mg03_name, g.size_code AS old_size_code, COALESCE(n.size_code, g.size_code) AS new_size_code, g.size_name AS old_size_name, CASE WHEN n.size_code IS NULL THEN g.size_name ELSE n.size_name END AS new_size_name, array_to_string(cl.d,'|') cl_division, array_to_string(cl.m1,'|') cl_mg01, array_to_string(cl.m2,'|') cl_mg02, array_to_string(cl.m3,'|') cl_mg03, array_to_string(cl.s,'|') cl_size, array_to_string(cl.p,'|') cl_property, now() AS read_at
FROM sku_with_folder n JOIN public.style_groups g ON g.sku=n.sku
LEFT JOIN (SELECT i.style_number, array_agg(DISTINCT i.division_code) FILTER (WHERE i.division_code IS NOT NULL) d, array_agg(DISTINCT i.mg01_code) FILTER (WHERE i.mg01_code IS NOT NULL) m1, array_agg(DISTINCT i.mg02_code) FILTER (WHERE i.mg02_code IS NOT NULL) m2, array_agg(DISTINCT i.mg03_code) FILTER (WHERE i.mg03_code IS NOT NULL) m3, array_agg(DISTINCT i.size_code) FILTER (WHERE i.size_code IS NOT NULL) s, array_agg(DISTINCT cp.id::text) FILTER (WHERE cp.id IS NOT NULL) p
 FROM api.plm_item_list i LEFT JOIN core.licensor cll ON cll.code=i.licensor_code LEFT JOIN core.property cp ON cp.licensor_id=cll.id AND cp.code=i.property_code GROUP BY 1) cl ON cl.style_number=g.sku
LEFT JOIN core.licensor l ON l.id=COALESCE(n.licensor_id,g.licensor_id) LEFT JOIN core.property p ON p.id=COALESCE(n.property_id,g.property_id)
ORDER BY g.sku) TO STDOUT WITH (FORMAT csv, HEADER);
COMMIT;
```

## night.py

Compares two results of `preview3.sql`. `leave.json` and the list of 47 are in the private folder.

```python
# usage: python night.py <before.csv> <after.csv>   (both made by preview3.sql; run in the private folder's queries directory)
import csv,json,sys,collections
csv.field_size_limit(10**9)
def rd(p): return {r['id']:r for r in csv.DictReader(open(p,encoding='utf8'))}
b,a=rd(sys.argv[1]),rd(sys.argv[2])
la=json.load(open('leave.json',encoding='utf8')); la=la.get('leave_alone',la)
t={r['group_id'] for r in csv.DictReader(open('../groups-touched-by-2574.csv',encoding='utf8'))}
K=[k[4:] for k in next(iter(a.values())) if k.startswith('old_')]
C=collections.Counter
pred={i for i,r in b.items() if any(r['new_'+k]!=r['old_'+k] for k in K)}
moved={i for i,r in a.items() if i in b and any(r['old_'+k]!=b[i]['old_'+k] for k in K)}
bad=C(k for i in pred if i in a for k in K if a[i]['old_'+k]!=b[i]['new_'+k])
extra=moved-pred
def away(i):
    x,y=b[i],a[i]; cl=set(y['cl_division'].split('|'))-{''}; cp=set(y['cl_property'].split('|'))-{''}
    return (x['old_division_code'] in cl and y['old_division_code'] not in cl) or (x['old_property_id'] in cp and y['old_property_id'] not in cp)
P=('division_code','property_id','licensor_id')
print('predicted to change',len(pred),'| of these in the #2574 list',len(pred&t))
print('predicted value not reached, by detail',dict(bad))
print('changed outside the prediction',len(extra),'| in the #2574 list',len(extra&t),'| division moved',sum(b[i]['old_division_code']!=a[i]['old_division_code'] for i in extra))
print('moved away from ColdLion',sum(map(away,moved)),'| lost division',sum(bool(b[i]['old_division_code']) and not a[i]['old_division_code'] for i in moved))
print('leave-alone items changed on division, Licensor or Property',sum(a[i]['sku'] in la and any(a[i]['old_'+k]!=b[i]['old_'+k] for k in P) for i in moved))
print('a second run would change',sum(any(r['new_'+k]!=r['old_'+k] for k in K) for r in a.values()))
print('new groups',len(set(a)-set(b)),'gone',len(set(b)-set(a)))
```
