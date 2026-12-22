-- Work issue popcre/shared-db#7939 (version 20261226015306).
-- popcre/designflow-frontend#836. The licensing team files a Marvel character under the portal
-- property of the style guide its art came from (Ilona Kereki, 2026-12-21), not under one fixed property.
-- derived-from: 20261226014503
--
-- 1. public.parse_pdf_files_used_v2 also reads the current licensing sheet, which has no "FILES USED:" heading.
-- 2. plm.style_guide_opa_property(sku): the one portal property confirmed for the style's Marvel guides, else null.
-- 3. plm.style_character_candidates(sku, property, full): the property's list, each character filed under that
--    portal property when the property lists the same character. No confirmed guide = the list as before.
-- 4. The suggestion queue and Item Detail use 3. Confirmed answers are never touched.
--
-- Guide decisions are rows in plm.marvel_asgard_guide_opa_property_resolution, loaded as data.
-- Rollback: re-run the earlier bodies of the three replaced functions, then drop the two new ones.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.parse_pdf_files_used_v2(p_asset_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_sku     text;
  v_ftype   text;
  v_fname   text;
  v_text    text;
  v_lines   text[];
  v_in_sect boolean := false;
  v_line    text;
  v_trimmed text;
  v_count   int := 0;
  v_entry   text;
  v_inline  text;
begin
  select sku, file_type::text, filename into v_sku, v_ftype, v_fname
  from assets where id = p_asset_id;
  if v_sku is null or btrim(v_sku) = '' then return 0; end if;

  -- Style Guide Sources are parsed ONLY from licensing-sheet / tech-pack PDFs.
  if not public.is_style_guide_source_pdf(v_ftype, v_fname) then return 0; end if;

  select extracted_text into v_text
  from pdf_text_samples
  where asset_id = p_asset_id and extracted_text is not null
  order by sampled_at desc limit 1;
  if v_text is null then return 0; end if;

  v_lines := string_to_array(v_text, E'\n');
  foreach v_line in array v_lines loop
    v_trimmed := btrim(v_line);

    if v_trimmed ~* '^(files?\s+used|source\s+files?|art\s+files?|artwork\s+files?|design\s+files?|source\s+art(work)?)\s*:' then
      v_in_sect := true;
      v_inline := btrim(regexp_replace(v_trimmed,
        '(?i)^(files?\s+used|source\s+files?|art\s+files?|artwork\s+files?|design\s+files?|source\s+art(work)?)\s*:\s*', ''));
      v_inline := btrim(v_inline, E' \t.,;:');
      if v_inline <> '' then
        foreach v_entry in array regexp_split_to_array(v_inline, '[,;|]') loop
          v_entry := btrim(btrim(v_entry), E' \t.,;:');
          if public.is_plausible_source_file_name(v_entry) then
            insert into sku_files_used (sku, file_name, source)
            values (v_sku, v_entry, 'pdf_text')
            on conflict (sku, file_name) do nothing;
            v_count := v_count + 1;
          end if;
        end loop;
        v_in_sect := false;
      end if;
      continue;
    end if;

    if v_in_sect then
      if v_trimmed = '' or v_trimmed ~ '^\S[^:]*:\s*$' then
        v_in_sect := false;
        continue;
      end if;
      v_entry := btrim(v_trimmed, E' \t.,;:');
      if public.is_plausible_source_file_name(v_entry) then
        insert into sku_files_used (sku, file_name, source)
        values (v_sku, v_entry, 'pdf_text')
        on conflict (sku, file_name) do nothing;
        v_count := v_count + 1;
      end if;
    end if;
  end loop;

  -- The current licensing sheet lists the art under "ASSET:" with no fixed order in the text,
  -- so take the lines that are art file names: an art extension, or a code such as ABC_P_0123.
  if v_count = 0 then
    for v_entry in
      select distinct regexp_replace(btrim(l, E' \t\r.,;:'), '^ASGARD-\d+-', '', 'i')
      from regexp_split_to_table(v_text, '[\n,;|]') l
    loop
      if length(v_entry) between 5 and 120 and v_entry ~ '\d'
         and position(upper(btrim(v_sku)) in upper(v_entry)) = 0
         and (v_entry ~* '^[a-z0-9][a-z0-9 _().-]*\.(psd|psb|ai|eps|tiff?|jpe?g|png|zip)$'
              or v_entry ~* '^[a-z0-9]+(-[a-z0-9]+)*(_[a-z0-9-]+)+$') then
        insert into sku_files_used (sku, file_name, source)
        values (v_sku, v_entry, 'pdf_text')
        on conflict (sku, file_name) do nothing;
        v_count := v_count + 1;
      end if;
    end loop;
  end if;
  return v_count;
end;
$function$;

create function plm.style_guide_opa_property(p_sku text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $function$
  select case when count(distinct r.opa_property_id) = 1 and bool_and(r.opa_property_id is not null)
              then min(r.opa_property_id) end
  from public.sku_style_guide_links k
  left join plm.marvel_asgard_style_guide g
    on k.source_system = 'marvel_asgard' and g.source_identity_key = k.source_style_guide_key
  left join plm.marvel_asgard_guide_opa_property_resolution r
    on r.asgard_style_guide_id = g.id and r.status = 'confirmed'
  where k.sku = upper(btrim(p_sku))
    and k.source_system like 'marvel%'
    and k.match_method in ('filename_exact', 'filename_normalized')
$function$;

create function plm.style_character_candidates(p_sku text, p_property_id uuid, p_full boolean default false)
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
    select * from plm.property_character_candidates(p_property_id, p_full)
  ),
  guide as materialized (
    select case when exists (
                  select 1 from core.property p join core.licensor l on l.id = p.licensor_id
                  where p.id = p_property_id and l.code = 'MV')
                -- A fixed property tick would disagree with a character filed elsewhere.
                and not exists (select 1 from listed where listed.role = 'property_label')
           then plm.style_guide_opa_property(p_sku) end as id
  ),
  filed as (
    select c.*, x.new_property_id, x.new_property_name, x.new_character_id, x.new_character_name
    from listed c
    left join lateral (
      select o.licensed_property_id::text as new_property_id, o.property_name as new_property_name,
             o.character_id::text as new_character_id, o.character_name as new_character_name
      from guide
      join plm.opa_property_character o on o.licensed_property_id = guide.id
      where c.role in ('character', 'alternate') and c.licensor_site = 'disney_opa'
        and c.site_property_id is distinct from guide.id::text
        and o.character_name !~* 'do not use|\m(dnu|discontinued)\M'
        and lower(split_part(translate(o.character_name, '`', ''''), ' ( ', 1))
          = lower(split_part(translate(c.site_character_name, '`', ''''), ' ( ', 1))
      order by o.last_seen_at desc, o.character_id
      limit 1
    ) x on true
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

revoke all on function plm.style_guide_opa_property(text) from public, anon, authenticated;
revoke all on function plm.style_character_candidates(text, uuid, boolean) from public, anon, authenticated;
grant execute on function plm.style_guide_opa_property(text) to service_role;
grant execute on function plm.style_character_candidates(text, uuid, boolean) to service_role;

comment on function plm.style_guide_opa_property(text) is
  'The one Disney OPA property confirmed for the Marvel style guides on a style''s licensing sheet. Null when there is no guide, a guide has no confirmed property, or guides disagree. popcre/designflow-frontend#836.';
comment on function plm.style_character_candidates(text, uuid, boolean) is
  'plm.property_character_candidates for one style: Marvel characters are filed under the portal property of the style''s guide when that property lists them. p_full also keeps the original filing. popcre/designflow-frontend#836.';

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
  lists as (
    -- The full list, so tagging another file never changes the hash by itself.
    select p.property_id,
           (select md5(string_agg(to_jsonb(c)::text, '|' order by to_jsonb(c)::text))
            from plm.property_character_candidates(p.property_id, true) c) as list_hash
    from (select distinct property_id from styles) p
  ),
  due as (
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

CREATE OR REPLACE FUNCTION plm.style_characters_for_sku(p_sku text, p_property_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      from plm.style_character_candidates(q.sku, coalesce(p_property_id, s.confirmed_property_id, s.property_id), true) c
    ), '[]'::jsonb))
  from (select upper(btrim(p_sku)) as sku) q
  left join plm.style_character_suggestion s on s.sku = q.sku
$function$;

commit;
