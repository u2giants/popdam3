-- derived-from: none
-- #4253, popcre/designflow-data-syncing#356 phase 3 (factories), DesignFlow
-- NON-PRODUCTION half: which ColdLion vendor codes belong to a DesignFlow
-- factory, from the shared factory links. The sandbox names its DesignFlow links
-- 'designflow', and its coldlion.vendor is empty, so is_active is read from the
-- sandbox's own ColdLion copy.
-- Rollback: drop the view.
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

create view dflow.factory_vendor_code with (security_barrier = true) as
select distinct f.id as factory_id,
       code.source_id as vendor_code,
       exists (select 1 from core."externalVendor" v
                where v."vendorCode" = code.source_id and v.active = 'Y') as is_active
  from dflow."Factory" f
  join core.factory_source_ref link
    on link.source_system in ('designflow', 'designflow_plm') and link.source_table = 'Factory' and link.source_id = f.id::text
   and link.confidence = 'verified'
  join core.factory_source_ref code
    on code.factory_id = link.factory_id and code.source_system = 'coldlion' and code.source_table = 'vendors'
   and code.confidence = 'verified';
comment on view dflow.factory_vendor_code is
  'ColdLion vendor codes of each DesignFlow factory, from the verified shared factory links (#4253). Decides which production orders a factory sign-in may see: a factory missing here sees none.';
revoke all on dflow.factory_vendor_code from public, anon, authenticated, service_role;
commit;
