-- derived-from: none
-- catalog-verification: no-op data-only supersede-and-reinsert in an existing edge table; no catalog object changes
-- Correction of the #7315 edges (migration 20261225153210). Issue popcre/shared-db#7317 (review finding).
-- DATA ONLY; no shape change. NO LICENSED VALUES ARE IN THIS FILE.
--
-- Fixes, per the review on #7316:
--   1. Peanuts/Sesame observation_count is the co-occurring asset count, not 1 per capture.
--   2. Every source is pinned to its latest complete capture; the Sega folder walk stays
--      inside that capture's own tree, and depth ties break on the guide id.
--   3. Sesame characters resolve through core.taxonomy_source_ref (sesame_netx /
--      plm.sesame_character), not by label; archived/deleted characters are skipped everywhere.
--   4. Sega confidence is the max over ALL evidence rows of the pair, not one arbitrary row.
-- Current #7315 rows cannot be deleted, so they are superseded and the corrected set is
-- inserted under #7317. Rerun-safe: only current #7315 rows are superseded, and the insert
-- skips any pair that already holds a current claim.

do $fix$
declare
  v_actor constant text := 'shared-db migration 20261225154211';
  v_issue constant text := 'popcre/shared-db#7317';
  v_old   integer;
  v_n     integer;
begin
  update core.style_guide_character_source_edge
     set is_current = false, superseded_at = now(),
         superseded_reason = 'corrected by popcre/shared-db#7317 (latest capture, asset counts, source-key match)',
         updated_by = v_actor
   where is_current and metadata ->> 'issue' = 'popcre/shared-db#7315';
  get diagnostics v_old = row_count;

  insert into core.style_guide_character_source_edge
    (style_guide_id, character_id, licensor_id, source_system, source_evidence, evidence_kind,
     observation_count, confidence, is_current, metadata, created_by, updated_by)
  with recursive
  pn_cap as (select id from plm.peanuts_capture where status = 'complete' order by load_completed_at desc limit 1),
  sm_cap as (select id from plm.sesame_capture  where status = 'complete' order by load_completed_at desc limit 1),
  wb_cap as (select id from plm.wildbrain_capture where status = 'complete' order by load_completed_at desc limit 1),
  se_cap as (select id from plm.sega_capture    where status = 'complete' order by load_completed_at desc limit 1),
  live_char as (
    select c.* from core.character c where coalesce(c.status::text, '') not in ('archived', 'deleted')),
  se_ev as (
    select x.character_candidate_key k, x.catalog_source_id origin, x.confidence conf, x.capture_id
      from plm.sega_character_evidence x join se_cap on se_cap.id = x.capture_id
     where x.catalog_source_id is not null),
  up as (
    select distinct e.capture_id, e.k, e.origin, e.origin cur, 0 d from se_ev e
    union all
    select up.capture_id, up.k, up.origin, p.parent_catalog_source_id, up.d + 1
      from up
      join plm.sega_catalog p on p.capture_id = up.capture_id and p.catalog_source_id = up.cur
     where p.parent_catalog_source_id is not null and up.d < 12),
  nearest as (
    select distinct on (up.k, up.origin) up.k, up.origin, g.id gid, g.licensor_id lid
      from up
      join core.licensor l on l.code = 'SE'
      join core.style_guide g on g.licensor_id = l.id and g.code = 'sega:' || up.cur
     order by up.k, up.origin, up.d, g.id),
  e (style_guide_id, character_id, licensor_id, source_system, kind, obs, conf, source_evidence) as (
  -- Peanuts.
  select g.id, c.id, l.id, 'peanuts', 'co_occurrence'::core.relationship_evidence_kind,
         sum(x.asset_count)::integer, null::numeric, 'plm.peanuts_style_guide_character'
    from plm.peanuts_style_guide_character x
    join pn_cap on pn_cap.id = x.capture_id
    join core.licensor l on l.code = 'PN'
    join core.style_guide g on g.licensor_id = l.id and g.code = 'peanuts:' || x.style_guide_key
    join live_char c on c.licensor_id = l.id and c.code = 'peanuts:' || x.character_key
   group by g.id, c.id, l.id
  union all
  -- Sesame: character by registered source key.
  select g.id, c.id, l.id, 'sesame_netx', 'co_occurrence'::core.relationship_evidence_kind,
         sum(x.asset_count)::integer, null::numeric, 'plm.sesame_style_guide_character'
    from plm.sesame_style_guide_character x
    join sm_cap on sm_cap.id = x.capture_id
    join core.licensor l on l.code = 'SM'
    join core.style_guide g on g.licensor_id = l.id and g.code = 'sesame:' || x.guide_value_key
    join core.taxonomy_source_ref r on r.source_system = 'sesame_netx' and r.source_table = 'plm.sesame_character'
     and r.source_id = x.character_value_key and r.entity_schema = 'core' and r.entity_table = 'character'
    join live_char c on c.id = r.entity_id and c.licensor_id = l.id
   group by g.id, c.id, l.id
  union all
  -- WildBrain: guide and character meet on the same asset.
  select g.id, c.id, l.id, 'wildbrain_tenovos', 'co_occurrence'::core.relationship_evidence_kind,
         count(distinct ag.asset_source_id)::integer, null::numeric,
         'plm.wildbrain_asset_guide+plm.wildbrain_asset_character'
    from plm.wildbrain_asset_guide ag
    join wb_cap on wb_cap.id = ag.capture_id
    join plm.wildbrain_asset_character ac on ac.capture_id = ag.capture_id and ac.asset_source_id = ag.asset_source_id
    join core.licensor l on l.code = 'SS'
    join core.style_guide g on g.licensor_id = l.id and g.code = 'wildbrain:' || ag.guide_key
    join live_char c on c.licensor_id = l.id and c.code = 'wildbrain_tenovos:' || ac.character_source_id
   group by g.id, c.id, l.id
  union all
  -- Sega: nearest guide ancestor in the same capture; confidence over every evidence row.
  select n.gid, c.id, n.lid, 'sega', 'inferred'::core.relationship_evidence_kind,
         count(distinct n.origin)::integer,
         least(greatest(coalesce(max(ev.conf), 0.5), 0), 1), 'plm.sega_character_evidence+plm.sega_catalog'
    from nearest n
    join se_ev ev on ev.k = n.k and ev.origin = n.origin
    join live_char c on c.licensor_id = n.lid and c.code = 'sega:' || n.k
   group by n.gid, c.id, n.lid)
  select e.style_guide_id, e.character_id, e.licensor_id, e.source_system, e.source_evidence, e.kind,
         e.obs, e.conf, true, jsonb_build_object('loaded_by', v_actor, 'issue', v_issue, 'corrects', 'popcre/shared-db#7315'),
         v_actor, v_actor
    from e
   where not exists (select 1 from core.style_guide_character_source_edge x
                      where x.style_guide_id = e.style_guide_id and x.character_id = e.character_id
                        and x.licensor_id = e.licensor_id and x.source_system = e.source_system
                        and x.evidence_kind = e.kind and x.is_current);
  get diagnostics v_n = row_count;

  if v_old > 0 and v_n = 0 then
    raise exception '#7317: superseded % #7315 edges but inserted no corrected edges', v_old;
  end if;
  raise notice '#7317 superseded=% inserted=%', v_old, v_n;
end
$fix$;
