-- derived-from: none
-- Issue popcre/shared-db#7456 (claim). Curated Master Data load approved by the owner in chat
-- on 2026-12-03 ("yes, add them and link the files").
-- NO LICENSED VALUES ARE IN THIS FILE: talent names are read from the landed WWE photo-library
-- capture (plm.wwe_asset_folder) inside the database.
--
-- 1. core.character: one WWE character per top-level talent collection in the latest complete
--    capture. Event, show, crowd and two-person collections are excluded by source id.
--    A collection whose name already matches a WWE character (ignoring a leading "the") is
--    mapped to that character and the character row is left untouched.
-- 2. core.taxonomy_source_ref: collection -> character mapping (source_table plm.wwe_asset_folder).
-- 3. public.popsg_file_scrape_characters: adds a WWE branch, so a PopSG file whose name matches
--    a WWE photo file resolves to the talent whose collection holds that photo.

create temporary table wwe_talent on commit drop as
select f.folder_source_id as source_id,
       btrim(regexp_replace(f.folder_label, '_([^_]+)_', '"\1"', 'g')) as name,
       l.id as licensor_id,
       (select c.id from core.character c
         where c.licensor_id = l.id
           and regexp_replace(lower(btrim(c.name)), '^the ', '')
             = regexp_replace(lower(btrim(regexp_replace(f.folder_label, '_([^_]+)_', '"\1"', 'g'))), '^the ', '')
         order by c.created_at limit 1) as existing_id
  from plm.wwe_asset_folder f
  join core.licensor l on l.code = 'WW'
 where f.folder_depth = 1
   and f.capture_id = (select id from plm.wwe_creative_capture where status = 'complete'
                        order by source_captured_at desc limit 1)
   and f.folder_source_id not in ('1166','6195','6198','6199','6200','7271','6201','6202','6203','6204','6205','2302','6206','6208','6207','6209','6210','6211','6212','6280','6213','6214','6215','6282','6216','6217','6218','6219','6193','7273','3062','3742','9567','631','9098','3673','301','3347');

insert into core.character (licensor_id, name, code, status, metadata)
select t.licensor_id, t.name, 'wwe_bam:' || t.source_id, 'active',
       jsonb_build_object('issue', 'popcre/shared-db#7456', 'loaded_by', 'shared-db migration 20261225160610',
                          'source_system', 'wwe_bam', 'source_table', 'plm.wwe_asset_folder', 'source_id', t.source_id)
  from wwe_talent t
 where t.existing_id is null
on conflict do nothing;

insert into core.taxonomy_source_ref
  (entity_schema, entity_table, entity_id, source_system, source_table, source_id, source_name, confidence, raw)
select 'core', 'character', coalesce(t.existing_id, c.id), 'wwe_bam', 'plm.wwe_asset_folder', t.source_id, t.name,
       'verified'::app.source_confidence,
       jsonb_build_object('issue', 'popcre/shared-db#7456', 'loaded_by', 'shared-db migration 20261225160610')
  from wwe_talent t
  left join core.character c on c.licensor_id = t.licensor_id and c.code = 'wwe_bam:' || t.source_id
 where coalesce(t.existing_id, c.id) is not null
on conflict (source_system, source_table, source_id) do nothing;

create or replace function public.popsg_file_scrape_characters(p_file_ids uuid[])
returns table (style_guide_file_id uuid, character_id uuid)
language sql
stable
security definer
set search_path = 'pg_catalog'
set statement_timeout = '15s'
as $function$
  with sgf as (
    select f.id, public.file_name_norm(f.filename) as fn
    from public.style_guide_files f
    where f.id = any(coalesce(p_file_ids, '{}'::uuid[]))
      and f.is_active
      and public.file_name_norm(f.filename) is not null
  ),
  hits as (
    -- Disney DCP Vault
    select sgf.id, r.entity_id
    from sgf
    join plm.dcp_asset a on a.sku_sg_file_key = sgf.fn
    join plm.dcp_asset_character_observation o on o.dcp_asset_id = a.id
    join plm.dcp_character dc on dc.id = o.dcp_character_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.dcp_character'
     and r.source_id = dc.source_id
     and r.missing_since is null

    union all
    -- Marvel DCP Vault
    select sgf.id, r.entity_id
    from sgf
    join plm.marvel_dcp_asset a on a.sku_sg_file_key = sgf.fn
    join plm.marvel_dcp_asset_character_observation o on o.marvel_dcp_asset_id = a.id
    join plm.marvel_dcp_character dc on dc.id = o.marvel_dcp_character_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.marvel_dcp_character'
     and r.source_id = dc.source_id
     and r.missing_since is null

    union all
    -- Lucasfilm / Star Wars DCP Vault
    select sgf.id, r.entity_id
    from sgf
    join plm.lucasfilm_dcp_asset a on a.sku_sg_file_key = sgf.fn
    join plm.lucasfilm_dcp_asset_character_observation o on o.lucasfilm_dcp_asset_id = a.id
    join plm.lucasfilm_dcp_character dc on dc.id = o.lucasfilm_dcp_character_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.lucasfilm_dcp_character'
     and r.source_id = dc.source_id
     and r.missing_since is null

    union all
    -- Warner Bros. STARLABS
    select sgf.id, r.entity_id
    from sgf
    join plm.wb_asset_normalized a on a.sku_sg_file_key = sgf.fn
    join plm.wb_asset_character_normalized o on o.asset_id = a.id
    join plm.wb_character_normalized wc on wc.id = o.character_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.wb_character_normalized'
     and r.source_id = wc.source_namespace || ':' || coalesce(nullif(wc.source_id, ''), wc.fallback_key)
     and r.missing_since is null

    union all
    -- Peanuts (Tenovos)
    select sgf.id, r.entity_id
    from sgf
    join plm.peanuts_asset a on a.sku_sg_file_key = sgf.fn
    join plm.peanuts_asset_character o
      on o.capture_id = a.capture_id and o.source_object_id = a.source_object_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.peanuts_character'
     and r.source_id = o.character_key
     and r.missing_since is null

    union all
    -- Sesame Workshop (NetX)
    select sgf.id, r.entity_id
    from sgf
    join plm.sesame_asset a on a.sku_sg_file_key = sgf.fn
    join plm.sesame_asset_character o
      on o.capture_id = a.capture_id
     and o.asset_source_id = a.asset_source_id
     and o.field_generation = 'current'
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.sesame_character'
     and r.source_id = o.value_key
     and r.missing_since is null

    union all
    -- Paramount Creative Library
    select sgf.id, r.entity_id
    from sgf
    join plm.pmt_asset a on public.file_name_norm(a.asset_name) = sgf.fn
    join plm.pmt_asset_character o
      on o.capture_id = a.capture_id and o.asset_id = a.asset_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.pmt_character'
     and r.source_id = o.character_source_id
     and r.missing_since is null

    union all
    -- WildBrain (Tenovos)
    select sgf.id, r.entity_id
    from sgf
    join plm.wildbrain_asset a on public.file_name_norm(a.original_file_name) = sgf.fn
    join plm.wildbrain_asset_character o
      on o.capture_id = a.capture_id and o.asset_source_id = a.asset_source_id
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.wildbrain_character'
     and r.source_id = o.character_source_id
     and r.missing_since is null

    union all
    -- NBCU Creative Asset Factory
    select sgf.id, r.entity_id
    from sgf
    join plm.nbcu_asset a on a.sku_sg_file_key = sgf.fn
    join plm.nbcu_asset_character o
      on o.capture_id = a.capture_id and o.asset_source_key = a.asset_source_key
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.nbcu_character'
     and r.source_id = o.character_key
     and r.missing_since is null
    union all
    -- WWE photo library (BAM): the photo's top-level talent collection
    select sgf.id, r.entity_id
    from sgf
    join plm.wwe_asset a on public.file_name_norm(a.file_name) = sgf.fn
    join plm.wwe_asset_folder_member m
      on m.capture_id = a.capture_id and m.asset_source_id = a.asset_source_id
    join plm.wwe_asset_folder f
      on f.capture_id = m.capture_id and f.folder_source_id = m.folder_source_id
    join plm.wwe_asset_folder t
      on t.capture_id = f.capture_id and t.folder_depth = 1
     and t.folder_label = split_part(f.folder_path, ' / ', 1)
    join core.taxonomy_source_ref r
      on r.entity_schema = 'core'
     and r.entity_table = 'character'
     and r.source_table = 'plm.wwe_asset_folder'
     and r.source_id = t.folder_source_id
     and r.missing_since is null
  )
  select distinct hits.id as style_guide_file_id, cc.id as character_id
  from hits
  join core.character cc
    on cc.id = hits.entity_id
   -- Portal-withdrawn assets remain valid matches for older PopSG NAS files;
   -- only archived/deleted core.character rows are excluded.
   and coalesce(cc.status::text, '') not in ('archived', 'deleted');
$function$;


revoke all on function public.popsg_file_scrape_characters(uuid[]) from public, anon, authenticated;
grant execute on function public.popsg_file_scrape_characters(uuid[]) to service_role;
