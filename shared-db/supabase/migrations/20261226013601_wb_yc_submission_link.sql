-- Claim (see PR "Work issue" line). CURATED DATA, no structure change.
-- Link Warner Bros MG06 YC to its exact Warner submission property, so submissions can resolve it.
-- Same three records as 20261225152403 (submission columns + source ref) and 20261201000000 (site path).
-- The label is read from the plm.wb_property scrape at apply time; no licensed names in this file.
-- Owner instruction: Albert Hazan, 2026-12-19, wants YC linked to the official scraped value "so we can
-- automate the submissions".
-- Idempotent. Skipped with a NOTICE where the YC row does not exist. Refuses to overwrite another link.
-- Rollback:
--   delete from core.property_site_path where source_evidence =
--     'owner instruction 2026-12-19 MG06 YC; plm scrape id 2cd30294-85b9-4f3e-9886-9872d2f390d4';
--   delete from core.taxonomy_source_ref where source_system = 'warner_product_catalogue'
--     and source_table = 'plm.wb_property' and source_id = '2cd30294-85b9-4f3e-9886-9872d2f390d4'
--     and raw->>'origin' = 'owner_instruction_20261219';
--   update core.property p set submission_source = null, submission_property_id = null from core.licensor l
--    where l.id = p.licensor_id and l.code = 'WB' and p.code = 'YC'
--      and p.submission_property_id = '2cd30294-85b9-4f3e-9886-9872d2f390d4';

set lock_timeout = '5s';
set statement_timeout = '2min';

do $wb_yc$
declare
  c_src constant text := 'warner_product_catalogue';
  c_id  constant text := '2cd30294-85b9-4f3e-9886-9872d2f390d4';
  v_prop uuid;
  v_cur text;
  v_label text;
  n int;
begin
  select p.id, p.submission_property_id into v_prop, v_cur
    from core.property p join core.licensor l on l.id = p.licensor_id
   where l.code = 'WB' and p.code = 'YC' and p.status = 'active'
     for update of p;
  if v_prop is null then
    raise notice 'WB YC: property not present here; nothing to do';
    return;
  end if;
  if v_cur is not null and v_cur <> c_id then
    raise exception 'WB YC: already linked to a different submission property; refusing';
  end if;

  select min(w.label) into v_label from plm.wb_property w
   where w.source_namespace = c_src and w.source_id = c_id and w.status = 'active';
  if v_label is null then
    raise exception 'WB YC: active Warner submission property % is not in the scrape; refusing', c_id;
  end if;
  if exists (select 1 from core.property
              where submission_source = c_src and submission_property_id = c_id and id <> v_prop) then
    raise exception 'WB YC: another property already holds this submission link; refusing';
  end if;

  insert into core.taxonomy_source_ref
    (entity_schema, entity_table, entity_id, source_system, source_table, source_id, source_name, confidence, raw)
  values ('core', 'property', v_prop, c_src, 'plm.wb_property', c_id, v_label, 'verified',
          jsonb_build_object('origin', 'owner_instruction_20261219'))
  on conflict (source_system, source_table, source_id) do nothing;

  -- The property_submission_name_fill trigger fills submission_property_name.
  update core.property set submission_source = c_src, submission_property_id = c_id
   where id = v_prop and submission_property_id is null;

  insert into core.property_site_path
    (property_id, licensor_site, site_property_name, site_property_id, source_evidence, is_current)
  values (v_prop, 'wb', v_label, c_id, 'owner instruction 2026-12-19 MG06 YC; plm scrape id ' || c_id, true)
  on conflict (property_id, licensor_site, site_property_name, coalesce(site_character_name, '')) do nothing;

  select count(*) into n
    from core.property p
    join core.property_site_path s on s.property_id = p.id and s.licensor_site = 'wb'
     and s.is_current and s.site_property_id = c_id
    join core.taxonomy_source_ref t on t.entity_id = p.id and t.source_system = c_src and t.source_id = c_id
   where p.id = v_prop and p.submission_source = c_src and p.submission_property_id = c_id
     and p.submission_property_name = v_label;
  if n <> 1 then
    raise exception 'WB YC: expected one complete submission link, found %', n;
  end if;
end $wb_yc$;
