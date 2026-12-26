-- derived-from: 20261226190000, 20261226163905, 20261225131300, 20261226165710, 20261225120000, 20261225141301, 20261218101500, 20261008025618, 20260824011750
-- #4253, popcre/designflow-data-syncing#356 phase 3b.3 (step 3B): Shared preview
-- and production half. Replaces dflow_prod."externalVendor" table with a
-- 30-column non-updatable security_barrier view over coldlion.vendor (plus
-- archive-only historical rows from archive.external_vendor_dflow_prod_356),
-- preserving exact reader table and column grants and narrowing
-- designflow_prod_data_sync_grants to SELECT only.
--
-- Owner approval, Albert Hazan, 2026-12-25: "the retirement is approved"
-- (staged retirement of DesignFlow's old factory list).
-- Owner ruling, Albert Hazan, 2026-12-24 (withdrawn §6.19, #8192): QC pages
-- keep showing factory emails and phone numbers; only email and phoneNo move
-- from declined to wanted on /vendors. The other 17 declined fields return null
-- for ColdLion rows.
--
-- No real factory contact values appear in this migration.
-- Rollback (forward fix): recreate dflow_prod."externalVendor" as a table from
-- archive.external_vendor_dflow_prod_356 (re-syncing ColdLion rows if needed),
-- restore the oracle_directory_reader_read policy and original grants before
-- dropping the archive table.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

do $preflight$
declare
  v_ev oid;
  v_ev_kind char;
  v_ev_rls boolean;
  v_diffs bigint;
begin
  v_ev := to_regclass('dflow_prod."externalVendor"');
  if v_ev is null then
    raise exception '#4253/3B preflight: dflow_prod."externalVendor" is missing';
  end if;

  select relkind, relrowsecurity into v_ev_kind, v_ev_rls
  from pg_class where oid = v_ev;
  if v_ev_kind <> 'r' then
    raise exception '#4253/3B preflight: dflow_prod."externalVendor" relkind is %, expected r', v_ev_kind;
  end if;
  if v_ev_rls then
    raise exception '#4253/3B preflight: dflow_prod."externalVendor" has row level security enabled';
  end if;

  if exists (select 1 from dflow_prod."externalVendor" where id <= 0) then
    raise exception '#4253/3B preflight: legacy id <= 0 collides with negative ColdLion identity range';
  end if;

  if exists (
    select 1 from pg_depend
    where refclassid = 'pg_class'::regclass
      and refobjid = v_ev
      and deptype = 'n'
  ) then
    raise exception '#4253/3B preflight: a dependent object would remain bound to archived dflow_prod."externalVendor"';
  end if;

  -- CI ephemeral and empty preview targets have zero rows in both tables;
  -- only require ColdLion rows when the legacy table itself is populated.
  if exists (select 1 from dflow_prod."externalVendor")
     and not exists (select 1 from coldlion.vendor where company_code = 'EDGEHOME') then
    raise exception '#4253/3B preflight: dflow_prod."externalVendor" is populated but coldlion.vendor has zero EDGEHOME rows';
  end if;

  select count(*) into v_diffs
  from dflow_prod."externalVendor" e
  join coldlion.vendor v
    on v.company_code = 'EDGEHOME' and v.vendor_code = e."vendorCode"
  where e."companyCode" is distinct from v.company_code
     or e."vendorDesc" is distinct from coalesce(v.vendor_desc, '')
     or e.city is distinct from coalesce(v.city, '')
     or e."countryCode" is distinct from coalesce(v.country_code, '')
     or e.active is distinct from coalesce(v.active, '')
     or e.email is distinct from coalesce(v.email, '')
     or e."phoneNo" is distinct from coalesce(v.phone_no, '')
     or e."femaExpDate" is distinct from coalesce(to_char(v.fema_exp_date, 'YYYY-MM-DD'), '1900-01-01')
     or e."nbcExpDate" is distinct from coalesce(to_char(v.nbc_exp_date, 'YYYY-MM-DD'), '1900-01-01')
     or e."modTime" is distinct from coalesce(to_char(v.mod_time at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS'), '')
     or e."createdTime" is distinct from coalesce(to_char(v.created_time at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS'), '');
  if v_diffs > 0 then
    raise exception '#4253/3B preflight: % overlapping vendor row(s) differ between coldlion.vendor and dflow_prod."externalVendor"', v_diffs;
  end if;
end $preflight$;

-- Negative IDs cannot collide with archived positive IDs in external_vendor_dflow_prod_356.
alter table coldlion.vendor add column if not exists designflow_vendor_id integer
  generated always as identity (start with -1 increment by -1);

-- Drop table-only RLS policy before archiving (PostgreSQL forbids policies on views).
drop policy if exists oracle_directory_reader_read on dflow_prod."externalVendor";

alter table dflow_prod."externalVendor" rename constraint "externalVendor_pkey" to external_vendor_dflow_prod_356_pkey;
alter sequence dflow_prod."externalVendor_id_seq" rename to external_vendor_dflow_prod_356_id_seq;
alter table dflow_prod."externalVendor" rename to external_vendor_dflow_prod_356;
alter table dflow_prod.external_vendor_dflow_prod_356 set schema archive;

-- Read-only 30-column compatibility view over coldlion.vendor plus archive-only
-- rows. The 17 declined ColdLion /vendors fields return null for ColdLion rows;
-- email and phoneNo are wanted per owner ruling 2026-12-24 (#8192). UNION ALL
-- guarantees the view is non-updatable.
create view dflow_prod."externalVendor" with (security_barrier = true) as
select
  coalesce(a.id, v.designflow_vendor_id) as id,
  v.company_code::varchar as "companyCode",
  v.vendor_code::varchar as "vendorCode",
  coalesce(v.vendor_desc, '')::varchar as "vendorDesc",
  null::varchar as address1,
  null::varchar as address2,
  coalesce(v.city, '')::varchar as city,
  null::varchar as state,
  null::varchar as "zipCode",
  coalesce(v.phone_no, '')::varchar as "phoneNo",
  null::varchar as "faxNo",
  coalesce(v.email, '')::varchar as email,
  null::varchar as udf01,
  null::varchar as udf02,
  null::varchar as udf03,
  null::varchar as udf04,
  null::varchar as "udfDate01",
  null::varchar as "udfDate02",
  coalesce(v.country_code, '')::varchar as "countryCode",
  coalesce(v.active, '')::varchar as active,
  null::varchar as address3,
  null::varchar as "payTermCode",
  null::varchar as "glCode",
  null::varchar as "separateCheck",
  coalesce(to_char(v.fema_exp_date, 'YYYY-MM-DD'), '1900-01-01')::varchar as "femaExpDate",
  coalesce(to_char(v.nbc_exp_date, 'YYYY-MM-DD'), '1900-01-01')::varchar as "nbcExpDate",
  null::varchar as "modUser",
  coalesce(to_char(v.mod_time at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS'), '')::varchar as "modTime",
  null::varchar as "createdUser",
  coalesce(to_char(v.created_time at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS'), '')::varchar as "createdTime"
from coldlion.vendor v
left join archive.external_vendor_dflow_prod_356 a
  on a."vendorCode" = v.vendor_code
where v.company_code = 'EDGEHOME'
union all
select
  a.id,
  a."companyCode",
  a."vendorCode",
  a."vendorDesc",
  a.address1,
  a.address2,
  a.city,
  a.state,
  a."zipCode",
  a."phoneNo",
  a."faxNo",
  a.email,
  a.udf01,
  a.udf02,
  a.udf03,
  a.udf04,
  a."udfDate01",
  a."udfDate02",
  a."countryCode",
  a.active,
  a.address3,
  a."payTermCode",
  a."glCode",
  a."separateCheck",
  a."femaExpDate",
  a."nbcExpDate",
  a."modUser",
  a."modTime",
  a."createdUser",
  a."createdTime"
from archive.external_vendor_dflow_prod_356 a
where not exists (
  select 1
  from coldlion.vendor v
  where v.company_code = 'EDGEHOME'
    and v.vendor_code = a."vendorCode"
);

-- Preserve exact reader table and column grants; narrow data_sync to SELECT only.
revoke all on dflow_prod."externalVendor" from public, anon, authenticated, service_role;
grant select on dflow_prod."externalVendor" to
  designflow_prod_tracking_grants,
  designflow_prod_item_master_grants,
  designflow_prod_data_sync_grants,
  tracking_query_reader,
  ai_readonly_reader;
grant select (email, "vendorCode") on dflow_prod."externalVendor" to designflow_prod_backend_grants;
grant select ("companyCode", "vendorCode", "vendorDesc") on dflow_prod."externalVendor" to oracle_directory_reader;

-- Close the frozen archive table to app and scoped roles; ai_readonly_reader
-- keeps SELECT only (matching archive.external_customer_prod_6998).
revoke all on archive.external_vendor_dflow_prod_356 from
  public, anon, authenticated, service_role,
  designflow_prod_tracking_grants,
  designflow_prod_item_master_grants,
  designflow_prod_data_sync_grants,
  designflow_prod_backend_grants,
  oracle_directory_reader,
  tracking_query_reader;
grant select on archive.external_vendor_dflow_prod_356 to ai_readonly_reader;
revoke all on sequence archive.external_vendor_dflow_prod_356_id_seq from
  public, anon, authenticated, service_role,
  designflow_prod_data_sync_grants;

comment on view dflow_prod."externalVendor" is
  'Production DesignFlow read-only ERP vendor compatibility view over coldlion.vendor plus archive-only historical rows from archive.external_vendor_dflow_prod_356 (#4253, designflow-data-syncing#356 step 3B).';
comment on table archive.external_vendor_dflow_prod_356 is
  'Frozen pre-retirement snapshot of production dflow_prod."externalVendor" (#4253, designflow-data-syncing#356 step 3B). Retained read-only for archive-only vendor codes.';

do $verify$
declare
  v_view oid := 'dflow_prod."externalVendor"'::regclass;
  v_arch oid := 'archive.external_vendor_dflow_prod_356'::regclass;
  v_arch_seq oid := 'archive.external_vendor_dflow_prod_356_id_seq'::regclass;
  v_arch_cnt bigint;
  v_view_cnt bigint;
  v_diffs bigint;
  v_table_grants text[];
  v_col_grants text[];
begin
  if exists (
    select 1
    from (
      select attnum, attname, format_type(atttypid, atttypmod) as typ
      from pg_attribute where attrelid = v_arch and attnum > 0 and not attisdropped
    ) a
    full join (
      select attnum, attname, format_type(atttypid, atttypmod) as typ
      from pg_attribute where attrelid = v_view and attnum > 0 and not attisdropped
    ) v using (attnum)
    where a.attname is distinct from v.attname
       or a.typ is distinct from v.typ
  ) then
    raise exception '#4253/3B verify: dflow_prod."externalVendor" column layout does not match archive.external_vendor_dflow_prod_356';
  end if;

  if pg_relation_is_updatable(v_view, false) <> 0 then
    raise exception '#4253/3B verify: dflow_prod."externalVendor" view must not be updatable';
  end if;

  select count(*) into v_arch_cnt from archive.external_vendor_dflow_prod_356;
  select count(*) into v_view_cnt from dflow_prod."externalVendor";
  if v_view_cnt < v_arch_cnt then
    raise exception '#4253/3B verify: view row count (%) is less than archive row count (%)', v_view_cnt, v_arch_cnt;
  end if;

  select count(*) into v_diffs
  from archive.external_vendor_dflow_prod_356 a
  join dflow_prod."externalVendor" v on v."vendorCode" = a."vendorCode"
  where v.id is distinct from a.id
     or v."companyCode" is distinct from a."companyCode"
     or v."vendorDesc" is distinct from a."vendorDesc"
     or v.city is distinct from a.city
     or v."countryCode" is distinct from a."countryCode"
     or v.active is distinct from a.active
     or v.email is distinct from a.email
     or v."phoneNo" is distinct from a."phoneNo"
     or v."femaExpDate" is distinct from a."femaExpDate"
     or v."nbcExpDate" is distinct from a."nbcExpDate"
     or v."modTime" is distinct from a."modTime"
     or v."createdTime" is distinct from a."createdTime";
  if v_diffs > 0 then
    raise exception '#4253/3B verify: % archived vendor row(s) differ on active columns in dflow_prod."externalVendor" view', v_diffs;
  end if;

  select array_agg(
    format('%s:%s', case when a.grantee = 0 then 'public' else r.rolname end, a.privilege_type)
    order by format('%s:%s', case when a.grantee = 0 then 'public' else r.rolname end, a.privilege_type) collate "C"
  )
  into v_table_grants
  from pg_class c
  cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
  left join pg_roles r on r.oid = a.grantee
  where c.oid = v_view and a.grantee <> c.relowner;

  if v_table_grants is distinct from array[
    'ai_readonly_reader:SELECT',
    'designflow_prod_data_sync_grants:SELECT',
    'designflow_prod_item_master_grants:SELECT',
    'designflow_prod_tracking_grants:SELECT',
    'tracking_query_reader:SELECT'
  ] then
    raise exception '#4253/3B verify: unexpected table grants on dflow_prod."externalVendor": %', v_table_grants;
  end if;

  select array_agg(
    format('%s:%s:%s', case when a.grantee = 0 then 'public' else r.rolname end, att.attname, a.privilege_type)
    order by format('%s:%s:%s', case when a.grantee = 0 then 'public' else r.rolname end, att.attname, a.privilege_type) collate "C"
  )
  into v_col_grants
  from pg_attribute att
  cross join lateral aclexplode(att.attacl) a
  left join pg_roles r on r.oid = a.grantee
  where att.attrelid = v_view and att.attnum > 0 and att.attacl is not null;

  if v_col_grants is distinct from array[
    'designflow_prod_backend_grants:email:SELECT',
    'designflow_prod_backend_grants:vendorCode:SELECT',
    'oracle_directory_reader:companyCode:SELECT',
    'oracle_directory_reader:vendorCode:SELECT',
    'oracle_directory_reader:vendorDesc:SELECT'
  ] then
    raise exception '#4253/3B verify: unexpected column grants on dflow_prod."externalVendor": %', v_col_grants;
  end if;

  if exists (
    select 1
    from pg_class c
    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    left join pg_roles r on r.oid = a.grantee
    where c.oid = v_arch and a.grantee <> c.relowner
      and not (r.rolname = 'ai_readonly_reader' and a.privilege_type = 'SELECT')
  ) or exists (
    select 1 from pg_attribute
    where attrelid = v_arch and attnum > 0 and attacl is not null
  ) then
    raise exception '#4253/3B verify: unexpected grant on archive.external_vendor_dflow_prod_356';
  end if;

  if exists (
    select 1
    from pg_class c
    cross join lateral aclexplode(coalesce(c.relacl, acldefault('s'::"char", c.relowner))) a
    where c.oid = v_arch_seq and a.grantee <> c.relowner
  ) then
    raise exception '#4253/3B verify: unexpected grant on archive.external_vendor_dflow_prod_356_id_seq';
  end if;

  if exists (select 1 from pg_policy where polrelid in (v_view, v_arch)) then
    raise exception '#4253/3B verify: unexpected policy on view or archive table';
  end if;

  if to_regclass('dflow_prod.factory_vendor_code') is not null then
    perform count(*) from dflow_prod.factory_vendor_code;
  end if;
end $verify$;
commit;
