-- derived-from: 20261226163802
-- #4253, review finding #8132: a factory gets vendor codes only through links
-- marked verified, on both the DesignFlow and the ColdLion side. 20261226163802
-- was already on production when the finding was filed; no service reads it yet.
--
-- Six DesignFlow links were still 'probable'. The sourcing team's factory review
-- of 2026-10-28 names the same ColdLion code for each (pairs recorded on
-- popcre/designflow-data-syncing#356), so they become verified. The other
-- probable links (171, 177, 202, 207) stay out until someone confirms them.
-- Rollback: recreate the view from 20261226163802; the six rows carry
-- raw.verified_by and go back to 'probable'.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

create or replace view dflow_prod.factory_vendor_code with (security_barrier = true) as
select f.id as factory_id,
       code.source_id as vendor_code,
       exists (select 1 from coldlion.vendor v
                where v.company_code = 'EDGEHOME' and v.vendor_code = code.source_id
                  and upper(btrim(v.active)) = 'Y') as is_active
  from dflow_prod."Factory" f
  join core.factory_source_ref link
    on link.source_system = 'designflow_plm' and link.source_table = 'Factory' and link.source_id = f.id::text
   and link.confidence = 'verified'
  join core.factory_source_ref code
    on code.factory_id = link.factory_id and code.source_system = 'coldlion' and code.source_table = 'vendors'
   and code.confidence = 'verified';
comment on view dflow_prod.factory_vendor_code is
  'ColdLion vendor codes of each DesignFlow factory, from the verified shared factory links (#4253). Decides which production orders a factory sign-in may see: a factory missing here sees none. is_active follows ColdLion.';

do $links$
declare
  v_env text;
  v_rows integer;
begin
  select environment_name into v_env from plm.deployment_environment where singleton;
  if v_env is distinct from 'production qsllyeztdwjgirsysgai' then
    raise notice '#4253: not production; the six factory links are skipped';
    return;
  end if;
  -- Only a link still probable and still on the reviewed ColdLion vendor. One that
  -- somebody has since rejected or moved stops the whole change.
  update core.factory_source_ref link
     set confidence = 'verified',
         raw = link.raw || jsonb_build_object('verified_by', 'sourcing factory review 2026-10-28 (#4253)')
    from (values ('25', 'CNNDC'), ('53', 'INRYP'), ('54', 'CNGCH'), ('57', 'CNRUC'), ('62', 'CNJNC'), ('74', 'CNINT')) review(factory, vendor)
    join core.factory_source_ref code
      on code.source_system = 'coldlion' and code.source_table = 'vendors' and code.source_id = review.vendor
     and code.confidence = 'verified'
   where link.source_system = 'designflow_plm' and link.source_table = 'Factory' and link.source_id = review.factory
     and link.confidence = 'probable' and link.factory_id = code.factory_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 6 then
    raise exception '#4253: % of 6 reviewed factory links are still probable and unchanged; review before running', v_rows;
  end if;
end $links$;
commit;
