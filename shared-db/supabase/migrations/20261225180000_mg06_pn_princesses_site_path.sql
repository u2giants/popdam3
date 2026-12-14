-- MG06 PN "Disney Princess" -> Disney OPA 52 "Disney Princess" > sub-property 1022 "Princesses"
-- (owner instruction 2026-12-14: Princesses, not "Princess - Other"). Same shape as 20261204000500.
-- Idempotent. Names are read from the plm.opa_* scrape at apply time.
do $mg06_pn$
declare v_pn uuid; v_bad integer;
begin
  select id into v_pn from core.property where code = 'PN' and submission_source = 'disney_opa' and submission_property_id = '52';
  if v_pn is null then raise notice 'PN: row not present here; nothing to do'; return; end if;

  update core.property_site_path set is_current = false
   where property_id = v_pn and licensor_site = 'disney_opa' and is_current;

  insert into core.property_site_path
    (property_id, licensor_site, site_property_name, site_property_id, site_character_name, site_character_id, source_evidence, is_current)
  select v_pn, 'disney_opa', o.property_name, '52', c.character_name, '1022',
         'owner instruction 2026-12-14 MG06 PN; plm scrape id 52 / character 1022', true
  from plm.opa_property o
  join plm.opa_property_character c on c.licensed_property_id = o.licensed_property_id and c.character_id::text = '1022'
  where o.licensed_property_id::text = '52'
  on conflict (property_id, licensor_site, site_property_name, coalesce(site_character_name, ''))
  do update set is_current = true, site_property_id = excluded.site_property_id,
                site_character_id = excluded.site_character_id, source_evidence = excluded.source_evidence;

  select count(*) into v_bad from core.property_site_path
   where property_id = v_pn and licensor_site = 'disney_opa' and is_current;
  if v_bad <> 1 then raise exception 'PN: expected one current Disney path, found %', v_bad; end if;
end
$mg06_pn$;
