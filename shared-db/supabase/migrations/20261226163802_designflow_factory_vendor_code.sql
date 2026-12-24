-- derived-from: none
-- #4253, popcre/designflow-data-syncing#356 phase 3 (factories): one lookup for
-- "which ColdLion vendor codes belong to this DesignFlow factory".
-- It reads the shared factory links, so services stop matching a sign-in to a
-- code by the email in DesignFlow's own ColdLion copy (dflow_prod."externalVendor").
-- Owner, Albert Hazan, 2026-12-20: "no factory should ever see what another
-- factory is doing"; "Two people who work for the same factory are one factory
-- and see the same records."
--
-- Two links were missing on production: DesignFlow factory 99 is the ColdLion
-- vendor CNXYZ (its recent orders were all placed with that factory's sign-in),
-- and DesignFlow factory 75 is the retired vendor CNSUN (same address), which
-- five old orders still name.
-- Rollback: drop the view; archive.factory_4253_* hold the rows as they were.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

create view dflow_prod.factory_vendor_code with (security_barrier = true) as
select f.id as factory_id,
       code.source_id as vendor_code,
       exists (select 1 from coldlion.vendor v
                where v.company_code = 'EDGEHOME' and v.vendor_code = code.source_id
                  and upper(btrim(v.active)) = 'Y') as is_active
  from dflow_prod."Factory" f
  join core.factory_source_ref link
    on link.source_system = 'designflow_plm' and link.source_table = 'Factory' and link.source_id = f.id::text
  join core.factory_source_ref code
    on code.factory_id = link.factory_id and code.source_system = 'coldlion' and code.source_table = 'vendors';
comment on view dflow_prod.factory_vendor_code is
  'ColdLion vendor codes of each DesignFlow factory, from the shared factory links (#4253). Decides which production orders a factory sign-in may see: a factory missing here sees none. is_active follows ColdLion.';
revoke all on dflow_prod.factory_vendor_code from public, anon, authenticated, service_role;
grant select on dflow_prod.factory_vendor_code
  to designflow_prod_backend_grants, designflow_prod_item_master_grants, designflow_prod_tracking_grants;

do $links$
declare
  v_env text;
  v_duplicate constant uuid := 'b14da697-0d3c-4196-a8f0-bf25e3cea98b';
  v_survivor constant uuid := '644abc27-cddd-4bdd-8b0d-d1b758f2eb41';
  v_retired constant uuid := '4d73a5f3-ecea-4b2c-9715-5d17d8c07242';
begin
  select environment_name into v_env from plm.deployment_environment where singleton;
  if v_env is distinct from 'production qsllyeztdwjgirsysgai' then
    raise notice '#4253: not production; the two factory links are skipped';
    return;
  end if;
  if (select count(*) from core.factory_source_ref
       where (source_system, source_table, source_id, factory_id) in
             (('designflow_plm', 'Factory', '99', v_duplicate),
              ('coldlion', 'vendors', 'CNXYZ', v_survivor),
              ('designflow_plm', 'Factory', '75', v_retired))) <> 3
     or (select count(*) from core.factory_source_ref where factory_id in (v_duplicate, v_survivor)) <> 2
     or exists (select 1 from core.factory_source_ref where source_system = 'coldlion' and source_id = 'CNSUN') then
    raise exception '#4253: these factory links changed since 2026-12-24; review before running';
  end if;

  create table archive.factory_4253_row as
    select * from core.factory where id in (v_duplicate, v_survivor);
  create table archive.factory_4253_source_ref as
    select * from core.factory_source_ref where factory_id in (v_duplicate, v_survivor);
  create table archive.factory_4253_approval as
    select * from core.factory_approval where factory_id in (v_duplicate, v_survivor);
  revoke all on archive.factory_4253_row, archive.factory_4253_source_ref, archive.factory_4253_approval
    from public, anon, authenticated, service_role;

  perform core.merge_factory(v_duplicate, v_survivor);
  update core.factory f set display_name = coalesce(f.display_name, old.display_name)
    from archive.factory_4253_row old where f.id = v_survivor and old.id = v_duplicate;

  insert into core.factory_source_ref (factory_id, source_system, source_table, source_id, source_code, confidence, raw)
  values (v_retired, 'coldlion', 'vendors', 'CNSUN', 'CNSUN', 'verified',
          jsonb_build_object('note', 'Retired ColdLion code kept for old production orders (#4253)'));

  if (select array_agg(factory_id || ':' || vendor_code order by factory_id)
        from dflow_prod.factory_vendor_code where factory_id in (75, 99)) is distinct from array['75:CNSUN', '99:CNXYZ'] then
    raise exception '#4253: the two factory links did not take effect';
  end if;
end $links$;
commit;
