-- derived-from: none
-- popdam3#1505 Phase 2: resolve PopSG style_guide_files ids to core.character
-- ids linked (per-licensor scrape tables) to scraped assets sharing the same
-- normalized file name (public.file_name_norm / sku_sg_file_key).
-- Claim: popcre/shared-db#7220.

create index if not exists idx_dcp_asset_char_obs_asset
  on plm.dcp_asset_character_observation (dcp_asset_id);

create index if not exists idx_lucasfilm_dcp_asset_char_obs_asset
  on plm.lucasfilm_dcp_asset_character_observation (lucasfilm_dcp_asset_id);

create index if not exists idx_pmt_asset_file_name_norm
  on plm.pmt_asset (public.file_name_norm(asset_name));

create index if not exists idx_wildbrain_asset_file_name_norm
  on plm.wildbrain_asset (public.file_name_norm(original_file_name));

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
  )
  select distinct hits.id as style_guide_file_id, cc.id as character_id
  from hits
  join core.character cc
    on cc.id = hits.entity_id
   -- Portal-withdrawn assets remain valid matches for older PopSG NAS files;
   -- only archived/deleted core.character rows are excluded.
   and coalesce(cc.status::text, '') not in ('archived', 'deleted');
$function$;

comment on function public.popsg_file_scrape_characters(uuid[]) is
  'Read-only lookup: map active PopSG style_guide_files ids to core.character ids '
  'linked in per-licensor scrape tables to scraped assets with matching normalized '
  'file name (public.file_name_norm / sku_sg_file_key).';

revoke all on function public.popsg_file_scrape_characters(uuid[]) from public, anon, authenticated;
grant execute on function public.popsg_file_scrape_characters(uuid[]) to service_role;
