-- derived-from: none
-- Reissue of 20261225161012 after popcre/shared-db#7478; the original remains held and unmodified.
-- popcre/shared-db#7474. Add inferred guide evidence from the landed WWE photo library.
-- A manual guide-title tag and the photo's mapped talent collection are indirect
-- evidence. They do not assert a guide-page appearance or a canonical pair.
-- Licensed names and assets are read in-place from the capture.

do $wwe$
declare
  v_capture uuid;
  v_expected integer;
  v_verified integer;
  v_inserted integer;
begin
  select id into v_capture
  from plm.wwe_creative_capture
  where status = 'complete'
  order by source_captured_at desc, load_completed_at desc, id
  limit 1;

  if v_capture is null then
    if exists (
      select 1 from core.taxonomy_source_ref
      where source_system = 'wwe_bam' and source_table = 'plm.wwe_asset_folder'
        and entity_schema = 'core' and entity_table = 'character' and missing_since is null
    ) then
      raise exception '#7474: current WWE talent mappings exist without a complete creative capture';
    end if;
    raise notice '#7474: no WWE creative capture or talent mappings in this environment';
    return;
  end if;

  with recursive guide_titles as (
    select lower(regexp_replace(btrim(guideline_label), '[[:space:]]+', ' ', 'g')) as title,
           min(guideline_source_id) as guide_key,
           count(*) as title_matches
    from plm.wwe_style_guide
    where capture_id = v_capture
    group by 1
  ), tagged_photos as (
    select t.asset_source_id, min(g.guide_key) as guide_key
    from plm.wwe_asset_tag t
    join guide_titles g
      on g.title = lower(regexp_replace(btrim(t.tag_value), '[[:space:]]+', ' ', 'g'))
    where t.capture_id = v_capture and t.tag_source = 'manual' and g.title <> ''
    group by t.asset_source_id
    having count(distinct g.guide_key) = 1 and bool_and(g.title_matches = 1)
  ), folder_ancestors as (
    select p.asset_source_id, p.guide_key, f.folder_source_id, f.parent_folder_source_id
    from tagged_photos p
    join plm.wwe_asset_folder_member m
      on m.capture_id = v_capture and m.asset_source_id = p.asset_source_id
    join plm.wwe_asset_folder f
      on f.capture_id = m.capture_id and f.folder_source_id = m.folder_source_id
    union
    select a.asset_source_id, a.guide_key, parent.folder_source_id, parent.parent_folder_source_id
    from folder_ancestors a
    join plm.wwe_asset_folder parent
      on parent.capture_id = v_capture and parent.folder_source_id = a.parent_folder_source_id
  ), mapped_photos as (
    select a.asset_source_id, a.guide_key, min(r.entity_id::text)::uuid as character_id
    from folder_ancestors a
    join core.taxonomy_source_ref r
      on r.source_system = 'wwe_bam' and r.source_table = 'plm.wwe_asset_folder'
     and r.entity_schema = 'core' and r.entity_table = 'character'
     and r.source_id = a.folder_source_id and r.missing_since is null
    where a.parent_folder_source_id is null
    group by a.asset_source_id, a.guide_key
    having count(distinct a.folder_source_id) = 1 and count(distinct r.entity_id) = 1
  ), candidates as (
    select g.id as style_guide_id, ch.id as character_id, l.id as licensor_id,
           count(distinct p.asset_source_id)::integer as observations
    from mapped_photos p
    join core.licensor l on l.code = 'WW'
    join core.style_guide g
      on g.licensor_id = l.id and g.code = 'wwe:' || p.guide_key and g.status = 'active'
    join core.character ch
      on ch.licensor_id = l.id and ch.id = p.character_id and ch.status = 'active'
    group by g.id, ch.id, l.id
  ), inserted as (
    insert into core.style_guide_character_source_edge
      (style_guide_id, character_id, licensor_id, source_system, source_evidence,
       evidence_kind, observation_count, metadata, created_by, updated_by)
    select style_guide_id, character_id, licensor_id, 'wwe_bam',
           'plm.wwe_asset_tag + plm.wwe_asset_folder_member', 'inferred', observations,
           jsonb_build_object('issue', 'popcre/shared-db#7474', 'capture_id', v_capture,
                              'match_method', 'unique_manual_guide_title_and_talent_collection'),
           'shared-db migration 20261225161112', 'shared-db migration 20261225161112'
    from candidates
    on conflict (style_guide_id, character_id, licensor_id, source_system, evidence_kind)
      where is_current do nothing
    returning style_guide_id, character_id
  )
  select (select count(*) from candidates),
         (select count(*) from inserted) + (
           select count(*)
           from candidates c
           join core.style_guide_character_source_edge e
             on e.style_guide_id = c.style_guide_id and e.character_id = c.character_id
            and e.licensor_id = c.licensor_id and e.source_system = 'wwe_bam'
            and e.evidence_kind = 'inferred' and e.is_current
            and e.observation_count = c.observations
            and e.metadata ->> 'issue' = 'popcre/shared-db#7474'
            and e.metadata ->> 'capture_id' = v_capture::text
         ),
         (select count(*) from inserted)
  into v_expected, v_verified, v_inserted;

  -- A changed source population must roll back before the production sidecar runs.
  if v_expected <> 275 or v_verified <> v_expected then
    raise exception '#7474: expected 275 WWE guide links; candidates %, verified %',
      v_expected, v_verified;
  end if;
  raise notice '#7474: % inferred WWE guide links verified (% inserted)', v_verified, v_inserted;
end
$wwe$;
