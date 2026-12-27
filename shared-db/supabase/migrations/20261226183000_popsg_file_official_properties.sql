-- derived-from: none
-- popdam3#2206: the official Property of a PopSG style-guide file, from the licensor's own
-- record of the file with the same name. Read-only; no table, row or existing object changes.
--
-- Only an approved creative-to-submission decision in force gives a Property, under its exact
-- submission name (docs/business-rules/licensing-master-data.md). Never by similar names, and
-- never from inferred links (Sega and WWE have only those, so they are not read).
create or replace function public.popsg_file_official_properties(p_file_ids uuid[])
returns table (style_guide_file_id uuid, property_name text, source_system text, resolution_id uuid)
language sql
stable
security definer
set search_path = 'pg_catalog'
set statement_timeout = '15s'
as $function$
  with sgf as materialized (
    select f.id, public.file_name_norm(f.filename) as fn, split_part(f.relative_path, '/', 1) as top
    from public.style_guide_files f
    where f.id = any(coalesce(p_file_ids, '{}'::uuid[]))
      and f.is_active
      and public.file_name_norm(f.filename) is not null
  ),
  -- One row per file, matching scraped asset, and creative-site Property on that asset.
  rec as materialized (
    select sgf.id, 'disney_dcpvault' as sys, a.id::text as asset, p.source_id as pid
    from sgf
    join plm.dcp_asset a on a.sku_sg_file_key = sgf.fn
    cross join plm.dcp_metadata_run mr
    join plm.dcp_asset_property_observation o
      on o.metadata_run_id = mr.metadata_run_id and o.dcp_asset_id = a.id
    join plm.dcp_property p on p.id = o.dcp_property_id
    where sgf.top = 'Disney'
    union
    select sgf.id, 'lucasfilm_dcpvault', a.id::text, p.source_id
    from sgf
    join plm.lucasfilm_dcp_asset a on a.sku_sg_file_key = sgf.fn
    cross join plm.lucasfilm_dcp_metadata_run mr
    join plm.lucasfilm_dcp_asset_property_observation o
      on o.metadata_run_id = mr.metadata_run_id and o.lucasfilm_dcp_asset_id = a.id
    join plm.lucasfilm_dcp_property p on p.id = o.lucasfilm_dcp_property_id
    where sgf.top = 'Star Wars'
    union
    select sgf.id, 'marvel_dcpvault', a.id::text, p.source_id
    from sgf
    join plm.marvel_dcp_asset a on a.sku_sg_file_key = sgf.fn
    cross join plm.marvel_dcp_metadata_run mr
    join plm.marvel_dcp_asset_property_observation o
      on o.metadata_run_id = mr.metadata_run_id and o.marvel_dcp_asset_id = a.id
    join plm.marvel_dcp_property p on p.id = o.marvel_dcp_property_id
    where sgf.top = 'Marvel Style Guide'
    union
    -- Marvel Asgard: licensing decides per guide ("the property follows the style guide").
    select sgf.id, 'marvel_asgard', o.asset_id::text, g.source_identity_key
    from sgf
    join plm.marvel_asgard_node_asset_observation o on o.sku_sg_file_key = sgf.fn
    join plm.marvel_asgard_guide_node n on n.id = o.guide_node_id
    join plm.marvel_asgard_style_guide g on g.id = n.style_guide_id
    where sgf.top = 'Marvel Style Guide'
    union
    select sgf.id, 'nbcu_creative_asset_factory', a.asset_source_key, o.property_key
    from sgf
    join plm.nbcu_asset a on a.sku_sg_file_key = sgf.fn
    join plm.nbcu_asset_property o
      on o.capture_id = a.capture_id and o.asset_source_key = a.asset_source_key
    where sgf.top = 'NBC UNIVERSAL'
    union
    select sgf.id, 'warner_starlabs', a.id::text,
      p.source_namespace || coalesce(':source_id:' || nullif(p.source_id, ''), ':natural_key_fallback:' || p.fallback_key)
    from sgf
    join plm.wb_asset_normalized a on a.sku_sg_file_key = sgf.fn
    join plm.wb_asset_property o on o.asset_id = a.id
    join plm.wb_property p on p.id = o.property_id
    where sgf.top = 'WB'
    union
    select sgf.id, 'paramount_creative_library', a.asset_id, o.property_source_id
    from sgf
    join plm.pmt_asset a on public.file_name_norm(a.asset_name) = sgf.fn
    join plm.pmt_asset_property o on o.capture_id = a.capture_id and o.asset_id = a.asset_id
    where sgf.top = 'Paramount'
    union
    -- The Peanuts site files its Properties as Art Programs.
    select sgf.id, 'peanuts_tenovos', a.source_object_id, p.source_value_id
    from sgf
    join plm.peanuts_asset a on a.sku_sg_file_key = sgf.fn
    join plm.peanuts_asset_art_program o
      on o.capture_id = a.capture_id and o.source_object_id = a.source_object_id
    join plm.peanuts_art_program p on p.capture_id = o.capture_id and p.value_key = o.art_program_key
    where sgf.top = 'PEANUTS'
    union
    -- The Sesame decisions quote the label; the stored key is that label in lower case.
    select sgf.id, 'sesame_thelettera_netx', a.asset_source_id::text, 'label:' || o.value_key
    from sgf
    join plm.sesame_asset a on a.sku_sg_file_key = sgf.fn
    join plm.sesame_asset_brand o
      on o.capture_id = a.capture_id and o.asset_source_id = a.asset_source_id
    where sgf.top = 'Sesame Workshop'
    union
    select sgf.id, 'wildbrain_tenovos', a.asset_source_id::text, a.era_source_id
    from sgf
    join plm.wildbrain_asset a on public.file_name_norm(a.original_file_name) = sgf.fn
    where sgf.top = 'Strawberry Shortcake' and a.era_source_id is not null
  ),
  -- The approved decision in force per creative Property, with its submission name.
  dec as materialized (
    select d.source_system as sys,
      case when d.source_system = 'sesame_thelettera_netx' then lower(d.source_property_id)
           else d.source_property_id end as pid,
      s.name, d.resolution_id
    from plm.dcp_opa_property_resolution d
    join plm.dcp_opa_property_resolution_member m on m.resolution_id = d.resolution_id
    cross join lateral (
      select p.property_name as name from plm.opa_property p
       where m.submission_source_table = 'plm.opa_property' and p.licensed_property_id = m.licensed_property_id
      union all
      select p.label from plm.wb_property p
       where m.submission_source_table = 'plm.wb_property'
         and p.source_namespace || coalesce(':source_id:' || nullif(p.source_id, ''), ':natural_key_fallback:' || p.fallback_key)
           = m.submission_source_id
      union all
      select max(p.property_label) from plm.nbcu_property p
       where m.submission_source_table = 'plm.nbcu_property' and p.property_key = m.submission_source_id
      union all
      select max(p.exact_label) from plm.pmt_trackerplus_submission_property p
       where m.submission_source_table = 'plm.pmt_trackerplus_submission_property' and p.property_local_key = m.submission_source_id
      union all
      select p.exact_label from plm.peanuts_submission_property_option p
       where m.submission_source_table = 'plm.peanuts_submission_property_option' and p.option_key = m.submission_source_id
      union all
      select p.exact_label from plm.sesame_submission_property_option p
       where m.submission_source_table = 'plm.sesame_submission_property_option' and p.option_key = m.submission_source_id
      union all
      select p.exact_label from plm.wildbrain_submission_property_option p
       where m.submission_source_table = 'plm.wildbrain_submission_property_option' and p.option_key = m.submission_source_id
    ) s
    where d.approval_status = 'approved'
      and s.name is not null
      and not exists (
        select 1 from plm.dcp_opa_property_resolution n where n.supersedes_resolution_id = d.resolution_id)
      -- Owner ruling 6.44: Mickey alone, Minnie alone and Mickey with others are three
      -- Properties. The creative site has one entry for all of them, so it cannot decide.
      and d.source_property_id <> 'dcpvault:properties/mi/mickey-mouse-standard-character'
  ),
  total as (
    select rec.id, count(distinct (rec.sys, rec.asset)) as assets from rec group by rec.id
  )
  -- Files with the same name can be different art: give only what every matching record says.
  select rec.id as style_guide_file_id, dec.name as property_name,
    min(rec.sys) as source_system, min(dec.resolution_id::text)::uuid as resolution_id
  from rec
  join dec on dec.sys = rec.sys and dec.pid = rec.pid
  join total on total.id = rec.id
  group by rec.id, dec.name, total.assets
  having count(distinct (rec.sys, rec.asset)) = total.assets;
$function$;

comment on function public.popsg_file_official_properties(uuid[]) is
  'Read-only lookup: active PopSG style_guide_files ids to official submission Property names, from the same licensor''s scraped assets with the same normalized file name and the approved creative-to-submission decision in force. Gives a name only when every matching asset has it.';

revoke all on function public.popsg_file_official_properties(uuid[]) from public, anon, authenticated;
grant execute on function public.popsg_file_official_properties(uuid[]) to service_role;
