-- Disney OPA site paths with no character: set the property's same-name
-- character (e.g. "Sample Racers" under "Sample Racers") so the licensor submit add-on ticks it.
-- Scope: the 16 MG06 codes named by the coordinator (2026-12-17), popcre/shared-db#7775.
-- Only rows whose OPA property has exactly one same-name character change.
-- Idempotent. Names/ids read from the plm.opa_* scrape at apply time.
-- Rollback: set site_character_name/site_character_id back to null on rows
--   whose source_evidence ends with '| same-name character #7775'.
do $same_name$
declare v_changed integer;
begin
  if to_regclass('plm.opa_property_character') is null or to_regclass('plm.opa_character') is null then
    raise notice '#7775: OPA character tables missing here; nothing to do';
    return;
  end if;

  with cand as (
    select psp.id, min(c.character_name) as cname, min(c.character_id::text) as cid, count(*) as n
    from core.property_site_path psp
    join core.property cp on cp.id = psp.property_id
    join plm.opa_property_character pc
      on pc.licensed_property_id::text = psp.site_property_id
    join plm.opa_character c on c.character_id = pc.character_id
     and lower(btrim(replace(c.character_name, '`', ''''))) = lower(btrim(replace(psp.site_property_name, '`', '''')))
    where psp.licensor_site = 'disney_opa'
      and psp.is_current
      and psp.site_character_name is null
      and cp.code in ('CAR','MV','MG','GM','AV','DP','WR','NF1','NF2','HSM','HM','LS','TS','F2','FZ','MCG')
    group by psp.id
  )
  update core.property_site_path psp
     set site_character_name = cand.cname,
         site_character_id = cand.cid,
         source_evidence = psp.source_evidence || ' | same-name character #7775'
    from cand
   where psp.id = cand.id and cand.n = 1;
  get diagnostics v_changed = row_count;
  raise notice '#7775: set same-name character on % site path(s)', v_changed;
end
$same_name$;
