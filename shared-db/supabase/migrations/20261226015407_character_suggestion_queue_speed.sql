-- Work issue popcre/shared-db#7952 (version 20261226015407). popcre/designflow-frontend#836.
-- derived-from: 20261226015306
-- Same rows, less work: list hashes and the guide's character names are each worked out once per call.
-- Rollback: re-run both bodies from 20261226015306.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function plm.style_character_candidates(p_sku text, p_property_id uuid, p_full boolean default false)
returns table (
  role text, prompt_name text, source text, licensor_site text,
  site_property_id text, site_property_name text,
  site_character_id text, site_character_name text
)
language sql
stable
security definer
set search_path = ''
as $function$
  with listed as materialized (
    select c.*, lower(split_part(translate(c.site_character_name, '`', ''''), ' ( ', 1)) as name_key
    from plm.property_character_candidates(p_property_id, p_full) c
  ),
  guide as materialized (
    select case when exists (
                  select 1 from core.property p join core.licensor l on l.id = p.licensor_id
                  where p.id = p_property_id and l.code = 'MV')
                -- A fixed property tick would disagree with a character filed elsewhere.
                and not exists (select 1 from listed where listed.role = 'property_label')
           then plm.style_guide_opa_property(p_sku) end as id
  ),
  -- Named once, not once per listed character: the worker's call has an 8 second limit.
  guide_characters as materialized (
    select distinct on (n.name_key) n.*
    from (select lower(split_part(translate(o.character_name, '`', ''''), ' ( ', 1)) as name_key,
                 o.licensed_property_id::text as new_property_id, o.property_name as new_property_name,
                 o.character_id::text as new_character_id, o.character_name as new_character_name,
                 o.last_seen_at, o.character_id
          from plm.opa_property_character o
          where o.licensed_property_id = (select id from guide)
            and o.character_name !~* 'do not use|\m(dnu|discontinued)\M') n
    order by n.name_key, n.last_seen_at desc, n.character_id
  ),
  filed as (
    select c.*, x.new_property_id, x.new_property_name, x.new_character_id, x.new_character_name
    from listed c
    left join guide_characters x
      on x.name_key = c.name_key
     and c.role in ('character', 'alternate') and c.licensor_site = 'disney_opa'
     and c.site_property_id is distinct from x.new_property_id
  )
  select f.role, f.prompt_name, f.source, f.licensor_site,
         coalesce(f.new_property_id, f.site_property_id), coalesce(f.new_property_name, f.site_property_name),
         coalesce(f.new_character_id, f.site_character_id), coalesce(f.new_character_name, f.site_character_name)
  from filed f
  union all
  -- The person can still choose the original filing.
  select f.role, f.prompt_name, f.source, f.licensor_site,
         f.site_property_id, f.site_property_name, f.site_character_id, f.site_character_name
  from filed f
  where p_full and f.new_property_id is not null
$function$;

CREATE OR REPLACE FUNCTION public.character_suggestion_queue(p_since timestamp with time zone, p_limit integer DEFAULT 20)
 RETURNS TABLE(sku text, property_id uuid, licensor_code text, property_name text, description text, image_url text, input_hash text, candidates jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- Materialized: the hash is compared and returned, and must be worked out once.
  lists as materialized (
    -- The full list, so tagging another file never changes the hash by itself.
    select p.property_id,
           (select md5(string_agg(to_jsonb(c)::text, '|' order by to_jsonb(c)::text))
            from plm.property_character_candidates(p.property_id, true) c) as list_hash
    from (select distinct property_id from styles) p
  ),
  due as materialized (
    select s.*, md5(concat_ws('|', s.property_id, s.image_url, s.description, x.list_hash,
                              -- A style guide that arrives later refreshes an unconfirmed suggestion.
                              case when s.licensor_code = 'MV' then plm.style_guide_opa_property(s.sku)::text end)) as input_hash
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
                   from plm.style_character_candidates(b.sku, b.property_id, false) c), '[]'::jsonb)
  from batch b
$function$;

commit;
