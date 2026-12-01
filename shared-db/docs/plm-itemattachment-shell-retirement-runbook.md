---
summary: "Production-only retirement of the empty plm.itemAttachment shell (#7334, designflow-data-syncing#126): preconditions, guarded SQL, verification, rollback."
kind: ops
status: current
read-when: executing or reviewing the production plm.itemAttachment empty-shell retirement; authoring any migration that touches plm."itemAttachment"
---

# Production-only retirement of the stale empty `plm."itemAttachment"` shell (issue #7334)

## Why this is a runbook, not a migration

`plm."itemAttachment"` in production (`qsllyeztdwjgirsysgai`) is an empty, unused legacy camelCase table (20,574 stale rows deleted on 2026-11-12 under `popcre/designflow-data-syncing#126`; 0 rows remaining; 21 columns, identity PK `item_attachment_id`, constraint `"itemPackage_pkey"`, owned sequence `plm."itemPackage_item_package_id_seq"`). Production DesignFlow runs single-schema `dflow_prod`, where the live item-image table is `dflow_prod."itemAttachment"`. No production view, function, trigger, policy, foreign key, cron job, or application role reads or has grants on production `plm."itemAttachment"`.

A forward migration under `supabase/migrations/` cannot drop `plm."itemAttachment"` because migrations replay onto every target:

- On the DesignFlow non-production project (`xupnyeifmpsacrqahwwm`), `plm."itemAttachment"` is the **live** non-production item-image table (~140,709 rows; mapped to `plm` by `config/table-schema-map.js` across the DesignFlow services).
- No migration under `supabase/migrations/` or test under `supabase/tests/` creates or references `plm."itemAttachment"`; it exists in CI replay only via `supabase/ci-bootstrap/010_pre_adoption_baseline.sql` (lines 1135 and 2314).

This runbook follows the narrow `AGENTS.md` exception established by `#6325` (`docs/dflow-snapshot-demolition-runbook.md`): a **production-only environment retirement** executed per a merged runbook inside an open claim-scoped work issue (`#7334`), with a verified pre-captured backup and evidence posted to that issue and `popcre/designflow-data-syncing#126`. Nothing in `supabase/migrations/` changes.

## Scope guard — hard requirements

- Target database: **production shared project `qsllyeztdwjgirsysgai` only**
  (pooler `aws-1-us-east-1.pooler.supabase.com:6543`, user
  `postgres.qsllyeztdwjgirsysgai`). Because every Supabase database is named
  `postgres`, SQL alone cannot distinguish project ref — **visually confirm
  the pooler host and `postgres.qsllyeztdwjgirsysgai` user before executing,
  and abort on any mismatch**, then verify the `pg_namespace` shape below.
- **Never** run this against the preview project (`PREVIEW_PROJECT_REF`) or the DesignFlow non-production project (`xupnyeifmpsacrqahwwm`), where `plm."itemAttachment"` is the live image table.
- Work issue open (`#7334`) with claim on `table plm.itemattachment`; owner authorization already on record (`popcre/designflow-data-syncing#126` / `plan_stale-itemattachment-shells.md` §8 L4: Albert Hazan 2026-11-12 `"approved"` / `"do it"`, 2026-11-13 `"drop the empty shelf"`, 2026-11-14 `"moot"`).
- Table-level backup already captured and verified:
  `gs://designflow-storage/backups/dflow-stale-cleanup-2026-11-12/prod_plm_itemAttachment.dump` (445 KB, `pg_restore --list` verified). Re-verify it exists before executing.

## Preconditions (re-check all on the day of execution, read-only)

1. `gcloud storage ls gs://designflow-storage/backups/dflow-stale-cleanup-2026-11-12/prod_plm_itemAttachment.dump` succeeds.
2. Read-only audit (`BEGIN READ ONLY; ... ROLLBACK;`) on `qsllyeztdwjgirsysgai` confirms all expectations:

   ```sql
   select current_database(), current_user, inet_server_addr();
   select nspname from pg_namespace where nspname in ('dflow','dflow_prod','dflow_prod_old','plm') order by 1;
   -- expected: exactly dflow_prod, plm

   select count(*) from plm."itemAttachment";
   -- expected: 0

   select classid::regclass, objid, deptype from pg_depend
    where refclassid = 'pg_class'::regclass and refobjid = 'plm."itemAttachment"'::regclass;
   -- expected: only internal/auto dependents belonging to plm."itemAttachment" itself
   -- (its pg_type, pg_toast table, owned sequence plm."itemPackage_item_package_id_seq",
   --  PK constraint "itemPackage_pkey", and column default pg_attrdef)

   select conrelid::regclass, conname from pg_constraint where confrelid = 'plm."itemAttachment"'::regclass;
   -- expected: 0 rows

   select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prosrc ilike '%plm."itemAttachment"%'
       or p.prosrc ilike '%plm.itemattachment%'
       or p.prosrc ilike '%"itemAttachment"%';
   -- expected: 0 rows (review any unqualified hit to confirm it targets dflow_prod, not plm)

   select schemaname, viewname from pg_views
    where definition ilike '%itemattachment%' and schemaname not in ('pg_catalog','information_schema');
   -- expected: 0 rows

   select schemaname, matviewname from pg_matviews
    where definition ilike '%itemattachment%';
   -- expected: 0 rows

   select pubname, schemaname, tablename from pg_publication_tables
    where schemaname = 'plm' and tablename = 'itemAttachment';
   -- expected: 0 rows

   select inhrelid::regclass from pg_inherits
    where inhparent = 'plm."itemAttachment"'::regclass
       or inhrelid = 'plm."itemAttachment"'::regclass;
   -- expected: 0 rows

   select tgname from pg_trigger where tgrelid = 'plm."itemAttachment"'::regclass and not tgisinternal;
   -- expected: 0 rows

   select polname from pg_policy where polrelid = 'plm."itemAttachment"'::regclass;
   -- expected: 0 rows

   select s.oid::regclass from pg_class s join pg_depend d on d.objid = s.oid
    where s.relkind = 'S' and d.refobjid = 'plm."itemAttachment"'::regclass;
   -- expected: plm."itemPackage_item_package_id_seq"

   select d.classid::regclass, d.objid, d.deptype from pg_depend d
    where d.refclassid = 'pg_class'::regclass and d.refobjid = 'plm."itemPackage_item_package_id_seq"'::regclass;
   -- expected: 0 rows

   select adrelid::regclass, pg_get_expr(adbin, adrelid) from pg_attrdef
    where pg_get_expr(adbin, adrelid) ilike '%itemAttachment%'
       or pg_get_expr(adbin, adrelid) ilike '%itemPackage_item_package_id_seq%';
   -- expected: 0 rows

   select grantee, privilege_type from information_schema.role_table_grants
    where table_schema = 'plm' and table_name = 'itemAttachment'
    order by grantee, privilege_type;
   select grantee, column_name, privilege_type from information_schema.role_column_grants
    where table_schema = 'plm' and table_name = 'itemAttachment'
    order by grantee, column_name, privilege_type;
   select relname, relacl from pg_class
    where oid in ('plm."itemAttachment"'::regclass, 'plm."itemPackage_item_package_id_seq"'::regclass);
   -- expected: no application runtime role grants (only postgres / ai_readonly_reader)

   select jobid, command from cron.job where command ilike '%itemattachment%';
   -- expected: 0 rows

   select count(*) from dflow_prod."itemAttachment";
   -- live table; record baseline count before execution
   ```

3. `https://alsand.designflow.app/api/health` returns `200`.
4. No production migration dispatch is mid-flight (Actions lane quiet).

## Execution (single `psql` session; one transaction, all-or-nothing)

### Step 0 — prove target and capture baseline count

```sql
select current_database(), current_user, inet_server_addr();
select count(*) as live_dflow_prod_itemattachment_before from dflow_prod."itemAttachment";
```

### Step 1 — guarded drop (`RESTRICT` by default)

```sql
begin;
set local lock_timeout = '5s';
set local statement_timeout = '1min';

do $$
begin
  if exists (select 1 from pg_namespace where nspname in ('dflow', 'dflow_prod_old'))
     or not exists (select 1 from pg_namespace where nspname = 'dflow_prod') then
    raise exception 'wrong database shape - stop';
  end if;

  if (select count(*) from plm."itemAttachment") <> 0 then
    raise exception 'plm."itemAttachment" is not empty - stop';
  end if;

  if exists (select 1 from pg_constraint where confrelid = 'plm."itemAttachment"'::regclass)
     or exists (select 1 from pg_depend d
                 where d.refclassid = 'pg_class'::regclass
                   and d.refobjid = 'plm."itemAttachment"'::regclass
                   and d.classid = 'pg_rewrite'::regclass)
     or exists (select 1 from pg_depend d
                 where d.refclassid = 'pg_class'::regclass
                   and d.refobjid = 'plm."itemPackage_item_package_id_seq"'::regclass)
     or exists (select 1 from pg_trigger where tgrelid = 'plm."itemAttachment"'::regclass and not tgisinternal)
     or exists (select 1 from pg_policy where polrelid = 'plm."itemAttachment"'::regclass)
     or exists (select 1 from information_schema.role_table_grants
                 where table_schema = 'plm' and table_name = 'itemAttachment'
                   and grantee not in ('postgres', 'ai_readonly_reader')) then
    raise exception 'plm."itemAttachment" has outside dependents - stop';
  end if;
end
$$;

drop table plm."itemAttachment";   -- RESTRICT by default; drops owned sequence + PK + grants
commit;
```

On `lock_timeout` or any error: `ROLLBACK` and abort; do not retry blindly — inspect the lock holder or failing invariant first.

## Verification (all must hold before closing `#7334` and `#126`)

```sql
select to_regclass('plm."itemAttachment"') is null as table_dropped;                  -- true
select to_regclass('plm."itemPackage_item_package_id_seq"') is null as seq_dropped;  -- true
select count(*) as live_dflow_prod_itemattachment_after from dflow_prod."itemAttachment"; -- unchanged
```

Plus `https://alsand.designflow.app/api/health` → `200`, and an image-sync verification check recorded on `popcre/designflow-data-syncing#126`.

## Rollback

Restore the empty shell definition (schema-only; never the 20,574 stale rows) from the pre-captured backup:

1. `gcloud storage cp gs://designflow-storage/backups/dflow-stale-cleanup-2026-11-12/prod_plm_itemAttachment.dump <local>`
2. `pg_restore --schema-only --schema=plm --table=itemAttachment -d <prod conn> prod_plm_itemAttachment.dump`

This restores the table shell, PK constraint `"itemPackage_pkey"`, and owned sequence `plm."itemPackage_item_package_id_seq"` (the 2026-11-12 dump predates `ai_readonly_reader` and holds no app-role grants; re-grant `SELECT` to `ai_readonly_reader` only if needed).

## Standing rules after execution (also mirrored in `docs/development.md`)

Production intentionally has **no** `plm."itemAttachment"` once this runbook executes. Everywhere else (CI bootstrap, preview, and the DesignFlow non-production project `xupnyeifmpsacrqahwwm`, where it is the live image table) keeps it. Therefore:

- Any migration touching `plm."itemAttachment"` must tolerate its absence on production by guarding with `if to_regclass('plm."itemAttachment"') is not null then ... end if;`.
- Never "fix" this divergence by recreating `plm."itemAttachment"` on production, and never drop `plm."itemAttachment"` via a forward migration (which would drop the live non-production image table on `xupnyeifmpsacrqahwwm`).
