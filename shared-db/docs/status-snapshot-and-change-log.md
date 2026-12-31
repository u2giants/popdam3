---
summary: Permanent history of every licensor and property status change (plm.licensing_status_history); what it records, who can read it, how to query it.
kind: ops
status: current
read-when: asking when, from what or by what a licensor or property status changed
---

# Status history for licensors and properties

`plm.licensing_status_history` holds one row for every status change on `core.licensor` and
`core.property`: the record, old value, new value, time and source (popcre/shared-db#8412).
It changes no status. Who sets a status is decided in
[`licensing-master-data.md`](business-rules/licensing-master-data.md).

- **Migrations:** `20261226180100` (the table, its recording and the copied rows) and
  `20261226200000` (removal of the temporary schema it replaced)
- **Tests:** `supabase/tests/licensing_status_history_contracts.sql` (behaviour, on a real
  database) and `tools/temp-status-watch.test.mjs` (no later migration undoes it)

## What is recorded

Triggers on the two tables write the rows, so every path is covered: the daily ColdLion syncs, DB
Data Admin, the licensing merge and support functions, a migration, or a direct update.

| `change_kind` | Meaning |
|---|---|
| `update` | The status changed from `old_status` to `new_status` |
| `insert`, `delete` | The record was created or removed |
| `truncate` | The whole table was emptied; there is no `entity_id` |
| `snapshot` | The status when recording began in August 2026. Not a change |

A save that does not change the status records nothing and calls nothing.

`source` is worked out by the database, never supplied by the caller. `source_app` and
`source_statement` narrow it down, for example to the scheduled ColdLion sync. `source_app` is
caller-controlled and is never identity. `source_user_id` is reliable only when `source` is
`signed_in_user`.

Rows from before December 2026 were copied from the temporary schema with their old label. That
label called every signed-in change `claimed_jwt_on_admin_connection`, because it checked the
owner of the recording function instead of the login.

## Rules

- **How long rows are kept:** permanently. There is no purge. Rows cannot be edited, deleted or
  truncated, even by the owner; a correction is a new row.
- **Who can read it:** no application role. `ai_readonly_reader` reads everything except sign-in
  ids, statements, caller-supplied text and the snapshot detail. Do not widen that.
- **It never stops a save.** If a row cannot be written, the save succeeds and the database log
  gets a warning.
- **Cost:** about 0.04 ms for each status that changes (local test, 256 rows).

## Questions it answers

Latest changes, in New York time:

```sql
select changed_at at time zone 'America/New_York' as changed_at_new_york,
       entity_kind, entity_name, entity_code, change_kind, old_status, new_status, source
from plm.licensing_status_history
where change_kind <> 'snapshot'
order by id desc
limit 50;
```

Is the record out of step? This lists each record whose last recorded status is not its real one,
and should return nothing. It cannot see a missed change that a later recorded one has covered, or
a missed deletion; for those, search the database log for `did not record`.

```sql
select r.kind, r.id, r.status as status_now, h.new_status as last_recorded
from (select 'licensor' as kind, id, status::text from core.licensor
      union all select 'property', id, status::text from core.property) r
left join lateral (select new_status from plm.licensing_status_history h
                   where h.entity_kind = r.kind and h.entity_id = r.id order by h.id desc limit 1) h on true
where h.new_status is distinct from r.status;
```

Only a deliberate act on the triggers themselves (disabling or dropping one) escapes the record.

## Where it came from

On August 3, 2026, Albert Hazan asked for "the snapshot of all 256 statuses" and "a running record
of changes", marked temporary, because an import then in use could silently set every status back
to active. That schema, `temp_status_watch`, was to be removed when three conditions held. The
import was retired in September 2026. The third condition, a permanent record of the same facts,
was missing until this table was built, so the schema outlived its review date of November 3, 2026.
The full review and the original design notes are in this file's Git history and in
[#8167](https://github.com/popcre/shared-db/issues/8167#issuecomment-8067312850).
