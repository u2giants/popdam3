-- derived-from: 20261225181100
-- #7699: Preserve the existing signature and grants. The optional property
-- argument is retained for callers, but only the item's MG06 is evidence.
create or replace function plm.disney_dei_classes_for_sku(p_sku text, p_property_id uuid default null)
returns table (dei_class text, source text, evidence text)
language sql
stable
security definer
set search_path = ''
as $function$
  with files as (
    select f.id, public.file_name_norm(coalesce(s.filename, f.file_name)) as file_key,
           public.style_guide_label_norm(s.style_guide_folder) as guide_key
    from public.sku_files_used f
    left join public.style_guide_files s on s.id = f.style_guide_file_id
    where upper(f.sku) = nullif(upper(btrim(p_sku)), '')
  ),
  -- Resolve the artwork before looking for characters. Even an asset with
  -- no observations makes a reused filename ambiguous.
  candidates as (
    select f.id, a.source_table, a.asset_id, count(*) over (partition by f.id) as matches
    from files f
    cross join lateral (
      select 'dcp_character'::text as source_table, d.id as asset_id, g.folder_name as guide_label
      from plm.dcp_asset d
      left join plm.dcp_style_guide g on g.id = d.style_guide_id
      where d.sku_sg_file_key = f.file_key
      union
      select 'lucasfilm_dcp_character', d.id, g.folder_name
      from plm.lucasfilm_dcp_asset d
      left join plm.lucasfilm_dcp_style_guide g on g.id = d.style_guide_id
      where d.sku_sg_file_key = f.file_key
      union
      select 'marvel_dcp_character', d.id, g.folder_name
      from plm.marvel_dcp_asset d
      left join plm.marvel_dcp_style_guide g on g.id = d.style_guide_id
      where d.sku_sg_file_key = f.file_key
      union
      select 'marvel_asgard_character', n.asset_id, g.exact_label
      from plm.marvel_asgard_node_asset_observation n
      join plm.marvel_asgard_guide_node gn on gn.id = n.guide_node_id
      join plm.marvel_asgard_style_guide g on g.id = gn.style_guide_id
      where n.sku_sg_file_key = f.file_key
    ) a
    where f.file_key <> ''
      and (f.guide_key is null or public.style_guide_label_norm(a.guide_label) = f.guide_key)
  ),
  characters as (
    select a.source_table, o.character_id
    from candidates a
    cross join lateral (
      select dcp_character_id as character_id from plm.dcp_asset_character_observation
      where a.source_table = 'dcp_character' and dcp_asset_id = a.asset_id
      union all
      select lucasfilm_dcp_character_id from plm.lucasfilm_dcp_asset_character_observation
      where a.source_table = 'lucasfilm_dcp_character' and lucasfilm_dcp_asset_id = a.asset_id
      union all
      select marvel_dcp_character_id from plm.marvel_dcp_asset_character_observation
      where a.source_table = 'marvel_dcp_character' and marvel_dcp_asset_id = a.asset_id
      union all
      select character_id from plm.marvel_asgard_asset_character_observation
      where a.source_table = 'marvel_asgard_character' and asset_id = a.asset_id
    ) o
    where a.matches = 1
  )
  select cls, 'character'::text, k.character_label
  from characters c
  join plm.disney_dei_character_class k
    on k.source_table = c.source_table and k.character_id = c.character_id
  cross join lateral unnest(k.approved_classes) as cls
  where k.status = 'approved'
  union
  select cls, 'property'::text, p.name
  from plm.item i
  join core.property p on p.id = i.property_id
  join plm.disney_dei_property_class k on k.property_id = p.id
  cross join lateral unnest(k.approved_classes) as cls
  where upper(coalesce(nullif(btrim(i.style_number), ''), btrim(i.item_number))) = nullif(upper(btrim(p_sku)), '')
    and k.status = 'approved'
$function$;
