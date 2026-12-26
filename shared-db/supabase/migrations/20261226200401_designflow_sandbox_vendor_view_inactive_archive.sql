-- derived-from: 20261226200200
-- Fix review finding #8525 (on PR #8524, popcre/shared-db#4253,
-- popcre/designflow-data-syncing#356 step 3A-2): DesignFlow NON-PRODUCTION
-- sandbox half. Marks archive-only and stale ColdLion vendors inactive ('N') in
-- core."externalVendor" and applies the same snapshot freshness check in
-- dflow.factory_vendor_code.
--
-- No real factory contact values appear in this migration.
-- Rollback (forward fix): recreate both views from 20261226200200.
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

create or replace view dflow.factory_vendor_code with (security_barrier = true) as
select distinct f.id as factory_id,
       code.source_id as vendor_code,
       exists (
         select 1
         from coldlion.vendor v
         where v.company_code = 'EDGEHOME'
           and v.vendor_code = code.source_id
           and upper(btrim(v.active)) = 'Y'
           and v.last_seen_at >= (
             select max(m.last_seen_at) from coldlion.vendor m where m.company_code = 'EDGEHOME'
           ) - interval '1 hour'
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
  'ColdLion vendor codes of each DesignFlow factory, from the verified shared factory links (#4253). Decides which production orders a factory sign-in may see: a factory missing here sees none. is_active follows fresh ColdLion snapshot status (#8525).';

create or replace view core."externalVendor" with (security_barrier = true) as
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
  case
    when v.last_seen_at >= (
      select max(m.last_seen_at) from coldlion.vendor m where m.company_code = 'EDGEHOME'
    ) - interval '1 hour'
    then coalesce(v.active, '')
    else 'N'
  end::varchar as active,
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
  'N'::varchar as active,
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

do $verify$
begin
  if pg_relation_is_updatable('core."externalVendor"'::regclass, false) <> 0 then
    raise exception '#8525 verify: core."externalVendor" view must not be updatable';
  end if;

  if exists (
    select 1
    from core."externalVendor" e
    where not exists (
      select 1 from coldlion.vendor v
      where v.company_code = 'EDGEHOME' and v.vendor_code = e."vendorCode"
    )
      and e.active is distinct from 'N'
  ) then
    raise exception '#8525 verify: archive-only vendor row must have active = ''N''';
  end if;

  if exists (
    select 1
    from core."externalVendor" e
    join coldlion.vendor v
      on v.company_code = 'EDGEHOME' and v.vendor_code = e."vendorCode"
    where v.last_seen_at < (
      select max(m.last_seen_at) from coldlion.vendor m where m.company_code = 'EDGEHOME'
    ) - interval '1 hour'
      and e.active is distinct from 'N'
  ) then
    raise exception '#8525 verify: stale ColdLion vendor row must have active = ''N''';
  end if;

  if exists (
    select 1
    from dflow.factory_vendor_code fvc
    where fvc.is_active
      and not exists (
        select 1 from coldlion.vendor v
        where v.company_code = 'EDGEHOME'
          and v.vendor_code = fvc.vendor_code
          and upper(btrim(v.active)) = 'Y'
          and v.last_seen_at >= (
            select max(m.last_seen_at) from coldlion.vendor m where m.company_code = 'EDGEHOME'
          ) - interval '1 hour'
      )
  ) then
    raise exception '#8525 verify: dflow.factory_vendor_code reports inactive/stale vendor as active';
  end if;
end $verify$;
commit;
