-- derived-from: 20261226200400
-- Fix review finding #8534 (on PR #8532, popcre/shared-db#4253,
-- popcre/designflow-data-syncing#356 step 3B): replace the 1-hour freshness
-- window with exact membership in the latest succeeded /vendors snapshot
-- run_id in both dflow_prod."externalVendor" and dflow_prod.factory_vendor_code,
-- so a repeat sync within an hour never leaves a removed vendor active.
--
-- No real factory contact values appear in this migration.
-- Rollback (forward fix): recreate both views from 20261226200400.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

create or replace view dflow_prod."externalVendor" with (security_barrier = true) as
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
    when v.run_id = (
      select sr.id
      from coldlion.sync_run sr
      where sr.endpoint = '/vendors'
        and sr.status = 'succeeded'
        and (sr.company_code is null or sr.company_code = 'EDGEHOME')
      order by coalesce(sr.finished_at, sr.started_at) desc, sr.id desc
      limit 1
    )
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
from archive.external_vendor_dflow_prod_356 a
where not exists (
  select 1
  from coldlion.vendor v
  where v.company_code = 'EDGEHOME'
    and v.vendor_code = a."vendorCode"
);

create or replace view dflow_prod.factory_vendor_code with (security_barrier = true) as
select f.id as factory_id,
       code.source_id as vendor_code,
       exists (
         select 1
         from coldlion.vendor v
         where v.company_code = 'EDGEHOME'
           and v.vendor_code = code.source_id
           and upper(btrim(v.active)) = 'Y'
           and v.run_id = (
             select sr.id
             from coldlion.sync_run sr
             where sr.endpoint = '/vendors'
               and sr.status = 'succeeded'
               and (sr.company_code is null or sr.company_code = 'EDGEHOME')
             order by coalesce(sr.finished_at, sr.started_at) desc, sr.id desc
             limit 1
           )
       ) as is_active
  from dflow_prod."Factory" f
  join core.factory_source_ref link
    on link.source_system = 'designflow_plm'
   and link.source_table = 'Factory'
   and link.source_id = f.id::text
   and link.confidence = 'verified'
  join core.factory_source_ref code
    on code.factory_id = link.factory_id
   and code.source_system = 'coldlion'
   and code.source_table = 'vendors'
   and code.confidence = 'verified';

comment on view dflow_prod.factory_vendor_code is
  'ColdLion vendor codes of each DesignFlow factory, from the verified shared factory links (#4253). Decides which production orders a factory sign-in may see: a factory missing here sees none. is_active follows the latest succeeded ColdLion /vendors snapshot run_id (#8534).';

do $verify$
declare
  v_view oid := 'dflow_prod."externalVendor"'::regclass;
  v_latest_run uuid;
  v_table_grants text[];
  v_col_grants text[];
begin
  if pg_relation_is_updatable(v_view, false) <> 0 then
    raise exception '#8534 verify: dflow_prod."externalVendor" view must not be updatable';
  end if;

  select sr.id into v_latest_run
  from coldlion.sync_run sr
  where sr.endpoint = '/vendors'
    and sr.status = 'succeeded'
    and (sr.company_code is null or sr.company_code = 'EDGEHOME')
  order by coalesce(sr.finished_at, sr.started_at) desc, sr.id desc
  limit 1;

  if exists (
    select 1
    from dflow_prod."externalVendor" e
    where not exists (
      select 1 from coldlion.vendor v
      where v.company_code = 'EDGEHOME' and v.vendor_code = e."vendorCode"
    )
      and e.active is distinct from 'N'
  ) then
    raise exception '#8534 verify: archive-only vendor row must have active = ''N''';
  end if;

  if exists (
    select 1
    from dflow_prod."externalVendor" e
    join coldlion.vendor v
      on v.company_code = 'EDGEHOME' and v.vendor_code = e."vendorCode"
    where v.run_id is distinct from v_latest_run
      and e.active is distinct from 'N'
  ) then
    raise exception '#8534 verify: non-latest ColdLion vendor row must have active = ''N''';
  end if;

  if exists (
    select 1
    from dflow_prod.factory_vendor_code fvc
    where fvc.is_active
      and not exists (
        select 1 from coldlion.vendor v
        where v.company_code = 'EDGEHOME'
          and v.vendor_code = fvc.vendor_code
          and upper(btrim(v.active)) = 'Y'
          and v.run_id = v_latest_run
      )
  ) then
    raise exception '#8534 verify: dflow_prod.factory_vendor_code reports non-latest/inactive vendor as active';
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
    raise exception '#8534 verify: unexpected table grants on dflow_prod."externalVendor": %', v_table_grants;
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
    raise exception '#8534 verify: unexpected column grants on dflow_prod."externalVendor": %', v_col_grants;
  end if;
end $verify$;
commit;
