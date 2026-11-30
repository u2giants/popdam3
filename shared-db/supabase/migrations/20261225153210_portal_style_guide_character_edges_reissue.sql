-- derived-from: none
-- catalog-verification: no-op data-only insert into an existing edge table; no catalog object changes
-- Re-issue of 20261225153110 (retired, never applied: preview apply hit UNION types text and numeric).
-- Issue popcre/shared-db#7315 (claim), follow-up to #7216 / u2giants/popdam3#1505.
-- Style guide -> character source edges for portal licensors whose guides (#7216,
-- migration 20261225151804) and characters (#5079, #7232) already exist.
-- DATA ONLY into an existing table; no shape change. NO LICENSED VALUES ARE IN THIS FILE:
-- every guide and character is matched inside the database by source key.
--
-- Writes core.style_guide_character_source_edge only, insert-only and idempotent:
--   Peanuts   plm.peanuts_style_guide_character (character tags on guide assets)  co_occurrence
--   Sesame    plm.sesame_style_guide_character (character tags on guide assets)   co_occurrence
--   WildBrain plm.wildbrain_asset_guide x plm.wildbrain_asset_character            co_occurrence
--   Sega      plm.sega_character_evidence, catalog folder walked up to the nearest
--             guide candidate                                                     inferred
-- WWE is left out: its capture has no guide-level character evidence.
-- core.style_guide_character (canonical) is NOT written: its trigger requires a current
-- direct_source_assertion edge, and none of these sources is a direct assertion.

do $edges$
declare
  v_actor constant text := 'shared-db migration 20261225153210';
  v_issue constant text := 'popcre/shared-db#7315';
  v_n     integer;
  v_src   integer;
begin
  insert into core.style_guide_character_source_edge
    (style_guide_id, character_id, licensor_id, source_system, source_evidence, evidence_kind,
     observation_count, confidence, is_current, metadata, created_by, updated_by)
  with recursive up as (
    select x.character_candidate_key k, x.catalog_source_id origin, x.catalog_source_id cur, 0 d,
           x.confidence conf
      from plm.sega_character_evidence x
    union all
    select up.k, up.origin, p.parent_catalog_source_id, up.d + 1, up.conf
      from up
      join (select distinct catalog_source_id, parent_catalog_source_id from plm.sega_catalog) p
        on p.catalog_source_id = up.cur
     where p.parent_catalog_source_id is not null and up.d < 12),
  nearest as (
    select distinct on (up.k, up.origin) up.k, g.id gid, g.licensor_id lid, up.conf
      from up
      join core.licensor l on l.code = 'SE'
      join core.style_guide g on g.licensor_id = l.id and g.code = 'sega:' || up.cur
     order by up.k, up.origin, up.d),
  e (style_guide_id, character_id, licensor_id, source_system, kind, obs, conf, source_evidence) as (
  -- Peanuts.
  select g.id, c.id, l.id, 'peanuts', 'co_occurrence'::core.relationship_evidence_kind, count(*)::integer, null::numeric, 'plm.peanuts_style_guide_character'
    from plm.peanuts_style_guide_character x
    join core.licensor l on l.code = 'PN'
    join core.style_guide g on g.licensor_id = l.id and g.code = 'peanuts:' || x.style_guide_key
    join core.character c on c.licensor_id = l.id and c.code = 'peanuts:' || x.character_key
   group by g.id, c.id, l.id
  union all
  -- Sesame: label matches exactly one character name inside the licensor.
  select g.id, c.id, l.id, 'sesame_netx', 'co_occurrence'::core.relationship_evidence_kind, count(*)::integer, null::numeric, 'plm.sesame_style_guide_character'
    from plm.sesame_style_guide_character x
    join core.licensor l on l.code = 'SM'
    join core.style_guide g on g.licensor_id = l.id and g.code = 'sesame:' || x.guide_value_key
    join plm.sesame_character sc on sc.capture_id = x.capture_id and sc.value_key = x.character_value_key
     and sc.field_generation = x.character_field_generation
    join core.character c on c.licensor_id = l.id and lower(btrim(c.name)) = lower(btrim(sc.value_label))
   where (select count(*) from core.character c2
           where c2.licensor_id = l.id and lower(btrim(c2.name)) = lower(btrim(sc.value_label))) = 1
   group by g.id, c.id, l.id
  union all
  -- WildBrain: guide and character meet on the same asset.
  select g.id, c.id, l.id, 'wildbrain_tenovos', 'co_occurrence'::core.relationship_evidence_kind, count(distinct ag.asset_source_id)::integer, null::numeric,
         'plm.wildbrain_asset_guide+plm.wildbrain_asset_character'
    from plm.wildbrain_asset_guide ag
    join plm.wildbrain_asset_character ac on ac.capture_id = ag.capture_id and ac.asset_source_id = ag.asset_source_id
    join core.licensor l on l.code = 'SS'
    join core.style_guide g on g.licensor_id = l.id and g.code = 'wildbrain:' || ag.guide_key
    join core.character c on c.licensor_id = l.id and c.code = 'wildbrain_tenovos:' || ac.character_source_id
   group by g.id, c.id, l.id
  union all
  -- Sega: nearest guide-candidate ancestor of the evidence folder.
  select n.gid, c.id, n.lid, 'sega', 'inferred'::core.relationship_evidence_kind, count(*)::integer,
         least(greatest(coalesce(max(n.conf), 0.5), 0), 1), 'plm.sega_character_evidence+plm.sega_catalog'
    from nearest n
    join core.character c on c.licensor_id = n.lid and c.code = 'sega:' || n.k
   group by n.gid, c.id, n.lid)
  select e.style_guide_id, e.character_id, e.licensor_id, e.source_system, e.source_evidence, e.kind,
         e.obs, e.conf, true, jsonb_build_object('loaded_by', v_actor, 'issue', v_issue), v_actor, v_actor
    from e
   where not exists (select 1 from core.style_guide_character_source_edge x
                      where x.style_guide_id = e.style_guide_id and x.character_id = e.character_id
                        and x.licensor_id = e.licensor_id and x.source_system = e.source_system
                        and x.evidence_kind = e.kind and x.is_current);

  -- Self-check: where the Peanuts portal capture is present (production), edges must exist.
  select count(*) into v_src from plm.peanuts_style_guide_character;
  select count(*) into v_n from core.style_guide_character_source_edge where metadata ->> 'issue' = v_issue;
  if v_src > 0 and v_n = 0 then
    raise exception '#7315: % Peanuts source rows but no edges written', v_src;
  end if;

  raise notice '#7315 edges=% (peanuts=% sesame=% wildbrain=% sega=%)', v_n,
    (select count(*) from core.style_guide_character_source_edge where metadata ->> 'issue' = v_issue and source_system = 'peanuts'),
    (select count(*) from core.style_guide_character_source_edge where metadata ->> 'issue' = v_issue and source_system = 'sesame_netx'),
    (select count(*) from core.style_guide_character_source_edge where metadata ->> 'issue' = v_issue and source_system = 'wildbrain_tenovos'),
    (select count(*) from core.style_guide_character_source_edge where metadata ->> 'issue' = v_issue and source_system = 'sega');
end
$edges$;
