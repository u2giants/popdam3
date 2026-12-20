-- Issue popcre/designflow-frontend#836 (version 20261226013600).
-- Fixes two findings of the review of 20261226013500 (popcre/shared-db#7850).
-- derived-from: 20261226013500
--
-- Objects (bodies replaced; signature, owner, grants and search_path unchanged):
--   - function plm.style_characters_for_sku(text, uuid)
--     without a property argument, a confirmed style now offers the choices of the
--     property the person confirmed, not of the earlier suggestion
--   - function public.character_suggestion_queue(timestamptz, integer)
--     a suggestion is refreshed when anything in the property's character list
--     changes: approved picks (edits and removals too) or the portal list
--
-- Rollback (forward fix): restore both bodies from 20261226013500.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function plm.style_characters_for_sku(p_sku text, p_property_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'status', coalesce(s.status, 'none'),
    'propertyChanged', coalesce(
      p_property_id is not null
      and p_property_id is distinct from coalesce(s.confirmed_property_id, s.property_id, p_property_id), false),
    'suggested', coalesce(s.suggested_picks, '[]'::jsonb),
    'confirmed', s.confirmed_picks,
    'reviewReason', s.review_reason,
    'model', s.model,
    'suggestedAt', s.suggested_at,
    'confirmedBy', s.confirmed_by,
    'confirmedAt', s.confirmed_at,
    'choices', coalesce((
      select jsonb_agg(jsonb_build_object(
               'role', c.role, 'name', coalesce(c.prompt_name, c.site_character_name),
               'sitePropertyId', c.site_property_id, 'sitePropertyName', c.site_property_name,
               'siteCharacterId', c.site_character_id, 'siteCharacterName', c.site_character_name)
             order by c.role in ('alternate', 'logo'), c.site_character_name)
      from plm.property_character_candidates(coalesce(p_property_id, s.confirmed_property_id, s.property_id), true) c
    ), '[]'::jsonb))
  from (select upper(btrim(p_sku)) as sku) q
  left join plm.style_character_suggestion s on s.sku = q.sku
$function$;

create or replace function public.character_suggestion_queue(p_since timestamptz, p_limit integer default 20)
returns table (
  sku text, property_id uuid, licensor_code text, property_name text,
  description text, image_url text, input_hash text, candidates jsonb
)
language sql
stable
security definer
set search_path = ''
as $function$
  with styles as (
    select distinct on (upper(btrim(g.sku)))
           upper(btrim(g.sku)) as sku, g.property_id, l.code as licensor_code, p.name as property_name,
           coalesce(g.item_description, '') as description,
           coalesce(nullif(g.primary_thumbnail_url, ''), a.thumbnail_url) as image_url,
           g.created_at
    from public.style_groups g
    join core.property p on p.id = g.property_id
    join core.licensor l on l.id = p.licensor_id
    left join public.assets a on a.id = g.primary_asset_id
    where g.is_licensed and g.created_at >= p_since
      and upper(btrim(g.sku)) ~ '^[A-Z0-9]{9,}$'
      and coalesce(nullif(g.primary_thumbnail_url, ''), a.thumbnail_url) is not null
    order by upper(btrim(g.sku)), g.created_at desc
  ),
  lists as (
    -- The full list, so tagging another file never changes the hash by itself.
    select p.property_id,
           (select md5(string_agg(to_jsonb(c)::text, '|' order by to_jsonb(c)::text))
            from plm.property_character_candidates(p.property_id, true) c) as list_hash
    from (select distinct property_id from styles) p
  ),
  due as (
    select s.*, md5(concat_ws('|', s.property_id, s.image_url, s.description, x.list_hash)) as input_hash
    from styles s
    join lists x on x.property_id = s.property_id
  ),
  batch as (
    select d.*
    from due d
    left join plm.style_character_suggestion t on t.sku = d.sku
    where t.sku is null
       or (t.status <> 'confirmed'
           and (t.input_hash <> d.input_hash
                or (t.status = 'no_list' and t.suggested_at < now() - interval '1 day')))
    order by d.created_at desc
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
  )
  select b.sku, b.property_id, b.licensor_code, b.property_name, b.description, b.image_url, b.input_hash,
         coalesce((select jsonb_agg(to_jsonb(c) order by c.site_character_name)
                   from plm.property_character_candidates(b.property_id, false) c), '[]'::jsonb)
  from batch b
$function$;

commit;
