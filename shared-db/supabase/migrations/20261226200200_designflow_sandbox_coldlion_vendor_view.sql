-- derived-from: 20261226190000, 20261226163803
-- #4253, popcre/designflow-data-syncing#356 phase 3b.3 (step 3A-2): DesignFlow
-- NON-PRODUCTION sandbox half. Replaces core."externalVendor" table with a
-- 30-column read-only security_barrier view over coldlion.vendor (plus
-- archive-only historical rows from archive.external_vendor_core_356), after
-- repointing dflow.factory_vendor_code.is_active to coldlion.vendor.
--
-- Owner approval, Albert Hazan, 2026-12-25: "the retirement is approved"
-- (staged retirement of DesignFlow's old factory list).
-- Owner ruling, Albert Hazan, 2026-12-24 (withdrawn §6.19, #8192): QC pages
-- keep showing factory emails and phone numbers; only email and phoneNo move
-- from declined to wanted on /vendors. The other 17 declined fields stay null
-- for ColdLion rows.
--
-- No real factory contact values appear in this migration.
-- Rollback (forward fix): recreate core."externalVendor" as a table from
-- archive.external_vendor_core_356 (re-syncing ColdLion rows if needed) and
-- repoint dflow.factory_vendor_code back before dropping the archive table.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

-- Its own statement: the sandbox lane refuses one that names dflow_prod beside a live schema.
do $target$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#4253 self-check: schema dflow_prod exists here; DesignFlow non-production only'
      using errcode = 'feature_not_supported';
  end if;
end $target$;

do $preflight$
declare
  v_ev oid;
  v_ev_kind char;
  v_ev_rls boolean;
  v_cv_rows bigint;
  v_diffs bigint;
begin
  v_ev := to_regclass('core."externalVendor"');
  if v_ev is null then
    raise exception '#4253/3A-2 preflight: core."externalVendor" is missing';
  end if;

  select relkind, relrowsecurity into v_ev_kind, v_ev_rls
  from pg_class where oid = v_ev;
  if v_ev_kind <> 'r' then
    raise exception '#4253/3A-2 preflight: core."externalVendor" relkind is %, expected r', v_ev_kind;
  end if;
  if v_ev_rls then
    raise exception '#4253/3A-2 preflight: core."externalVendor" has row level security enabled';
  end if;

  if exists (select 1 from core."externalVendor" where id <= 0) then
    raise exception '#4253/3A-2 preflight: legacy id <= 0 collides with negative ColdLion identity range';
  end if;

  if exists (
    select 1
    from pg_class c
    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    where c.oid = v_ev and a.grantee <> c.relowner
  ) then
    raise exception '#4253/3A-2 preflight: unexpected table grants on core."externalVendor" require explicit preservation';
  end if;

  if exists (
    select 1 from pg_attribute
    where attrelid = v_ev and attnum > 0 and attacl is not null
  ) then
    raise exception '#4253/3A-2 preflight: unexpected column grants on core."externalVendor" require explicit preservation';
  end if;

  if exists (
    select 1
    from pg_depend d
    left join pg_rewrite r on d.classid = 'pg_rewrite'::regclass and r.oid = d.objid
    where d.refclassid = 'pg_class'::regclass
      and d.refobjid = v_ev
      and d.deptype = 'n'
      and coalesce(r.ev_class, 0::oid) <> coalesce(to_regclass('dflow.factory_vendor_code'), 0::oid)
  ) then
    raise exception '#4253/3A-2 preflight: unexpected dependent object on core."externalVendor" beyond dflow.factory_vendor_code';
  end if;

  select count(*) into v_cv_rows
  from coldlion.vendor
  where company_code = 'EDGEHOME';
  if v_cv_rows = 0 then
    raise exception '#4253/3A-2 preflight: coldlion.vendor has zero EDGEHOME rows';
  end if;

  select count(*) into v_diffs
  from core."externalVendor" e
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
    raise exception '#4253/3A-2 preflight: % overlapping vendor row(s) differ between coldlion.vendor and core."externalVendor"', v_diffs;
  end if;
end $preflight$;

-- Repoint dflow.factory_vendor_code.is_active from core."externalVendor" to
-- coldlion.vendor before archiving core."externalVendor", matching the active
-- check used in production (20261226163905). Preserve sandbox's distinct and
-- source_system filter ('designflow', 'designflow_plm') from 20261226163803.
create or replace view dflow.factory_vendor_code with (security_barrier = true) as
select distinct f.id as factory_id,
       code.source_id as vendor_code,
       exists (
         select 1
         from coldlion.vendor v
         where v.company_code = 'EDGEHOME'
           and v.vendor_code = code.source_id
           and upper(btrim(v.active)) = 'Y'
       ) as is_active
  from dflow."Factory" f
  join core.factory_source_ref link
    on link.source_system in ('designflow', 'designflow_plm')
   and link.source_table = 'Factory'
   and link.source_id = f.id::text
   and link.confidence = 'verified'
  join core.factory_source_ref code
    on code.factory_id = link.factory_id
   and code.source_system = 'coldlion'
   and code.source_table = 'vendors'
   and code.confidence = 'verified';

comment on view dflow.factory_vendor_code is
  'ColdLion vendor codes of each DesignFlow factory, from the verified shared factory links (#4253). Decides which production orders a factory sign-in may see: a factory missing here sees none. is_active follows coldlion.vendor.';

do $deps$
begin
  if exists (
    select 1 from pg_depend
    where refclassid = 'pg_class'::regclass
      and refobjid = 'core."externalVendor"'::regclass
      and deptype = 'n'
  ) then
    raise exception '#4253/3A-2: a dependent object still references core."externalVendor" after repointing dflow.factory_vendor_code';
  end if;
end $deps$;

-- Negative IDs cannot collide with archived positive IDs in external_vendor_core_356.
alter table coldlion.vendor add column designflow_vendor_id integer
  generated always as identity (start with -1 increment by -1);

alter table core."externalVendor" rename constraint "externalVendor_pkey" to external_vendor_core_356_pkey;
alter sequence core."externalVendor_id_seq" rename to external_vendor_core_356_id_seq;
alter table core."externalVendor" rename to external_vendor_core_356;
alter table core.external_vendor_core_356 set schema archive;

-- Read-only 30-column compatibility view over coldlion.vendor plus archive-only
-- rows. The 17 declined ColdLion /vendors fields return null for ColdLion rows;
-- email and phoneNo are wanted per owner ruling 2026-12-24 (#8192). UNION ALL
-- guarantees the view is non-updatable.
create view core."externalVendor" with (security_barrier = true) as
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
left join archive.external_vendor_core_356 a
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
from archive.external_vendor_core_356 a
where not exists (
  select 1
  from coldlion.vendor v
  where v.company_code = 'EDGEHOME'
    and v.vendor_code = a."vendorCode"
);

revoke all on core."externalVendor" from public, anon, authenticated, service_role;
revoke all on archive.external_vendor_core_356 from public, anon, authenticated, service_role;
revoke all on sequence archive.external_vendor_core_356_id_seq from public, anon, authenticated, service_role;

comment on view core."externalVendor" is
  'DesignFlow sandbox read-only ERP vendor compatibility view over coldlion.vendor plus archive-only historical rows from archive.external_vendor_core_356 (#4253, designflow-data-syncing#356 step 3A-2).';
comment on table archive.external_vendor_core_356 is
  'Frozen pre-retirement snapshot of DesignFlow sandbox core."externalVendor" (#4253, designflow-data-syncing#356 step 3A-2). Retained read-only for archive-only vendor codes.';

do $verify$
declare
  v_view oid := 'core."externalVendor"'::regclass;
  v_arch oid := 'archive.external_vendor_core_356'::regclass;
  v_arch_seq oid := 'archive.external_vendor_core_356_id_seq'::regclass;
  v_arch_cnt bigint;
  v_view_cnt bigint;
  v_diffs bigint;
  v_fvc_cnt bigint;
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
    raise exception '#4253/3A-2 verify: core."externalVendor" column layout does not match archive.external_vendor_core_356';
  end if;

  if pg_relation_is_updatable(v_view, false) <> 0 then
    raise exception '#4253/3A-2 verify: core."externalVendor" view must not be updatable';
  end if;

  select count(*) into v_arch_cnt from archive.external_vendor_core_356;
  select count(*) into v_view_cnt from core."externalVendor";
  if v_view_cnt < v_arch_cnt then
    raise exception '#4253/3A-2 verify: view row count (%) is less than archive row count (%)', v_view_cnt, v_arch_cnt;
  end if;

  select count(*) into v_diffs
  from archive.external_vendor_core_356 a
  join core."externalVendor" v on v."vendorCode" = a."vendorCode"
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
    raise exception '#4253/3A-2 verify: % archived vendor row(s) differ on active columns in core."externalVendor" view', v_diffs;
  end if;

  if exists (
    select 1
    from pg_class c
    cross join lateral aclexplode(coalesce(c.relacl, acldefault(case when c.relkind = 'S' then 's' else 'r' end::"char", c.relowner))) a
    where c.oid in (v_view, v_arch, v_arch_seq)
      and a.grantee <> c.relowner
  ) then
    raise exception '#4253/3A-2 verify: unexpected non-owner grant remains on view, archive table, or archive sequence';
  end if;

  select count(*) into v_fvc_cnt from dflow.factory_vendor_code;
  if v_fvc_cnt = 0 then
    raise exception '#4253/3A-2 verify: dflow.factory_vendor_code returned zero rows';
  end if;
end $verify$;
commit;
