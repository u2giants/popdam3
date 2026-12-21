-- Work issue popcre/shared-db#7903 (version 20261226014503).
-- popcre/designflow-frontend#836. Owner ruling 2026-12-20 (Albert Hazan): a character that
-- is clearly visible but was never offered to the model is "a problem"; "marvel mainly wants
-- to know the main characters in the art when we submit".
-- derived-from: 20261226013901
--
-- Object: function plm.property_character_candidates(uuid, boolean), same signature and grants.
--
-- Marvel only: the portal's own characters come back beside the licensing team's picks, with
-- the portal's ids. Over 60 of them, the list is cut to names staff have used (p_full keeps all).
-- Every other property returns exactly what it returned before. No row is changed.
--
-- Rollback: re-run the function body from 20261226013901.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function plm.property_character_candidates(p_property_id uuid, p_full boolean default false)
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
  with prop as (
    select p.id, p.name, p.licensor_id, l.code as licensor_code
    from core.property p join core.licensor l on l.id = p.licensor_id
    where p.id = p_property_id
  ),
  picks as (
    select k.role, k.prompt_name, k.source, k.licensor_site, k.site_property_id,
           k.site_property_name, k.site_character_id, k.site_character_name
    from plm.property_character_pick k
    where k.property_id = p_property_id and k.is_active
  ),
  default_path as (
    select 'property_label'::text, null::text, 'licensor_portal'::text, s.licensor_site,
           s.site_property_id, s.site_property_name, s.site_character_id, s.site_character_name
    from core.property_site_path s
    where s.property_id = p_property_id and s.is_current
      and nullif(btrim(s.site_character_name), '') is not null
      and not exists (select 1 from picks)
  ),
  fixed as (
    select 1 from picks union all select 1 from default_path
  ),
  -- Marvel wants every main character ticked (owner ruling 2026-12-20), so a Marvel list also
  -- offers the portal's characters beside the licensing team's. Other properties are unchanged.
  wide as (
    select coalesce((select licensor_code = 'MV' from prop), false) as yes
  ),
  listed as (
    select c.id, c.name, c.metadata ->> 'source_id' as site_id, 'licensor_portal'::text as source
    from core.property_character_associations a
    join core.character c on c.id = a.character_id
    where a.property_id = p_property_id and a.is_current
      and (not exists (select 1 from fixed) or (select yes from wide))
    union all
    select c.id, c.name, null, 'licensor_list'::text
    from prop p
    join core.character c on c.licensor_id = p.licensor_id
    where not exists (select 1 from fixed)
      and not exists (
        select 1
        from core.property_character_associations a
        join core.property sibling on sibling.id = a.property_id
        where sibling.licensor_id = p.licensor_id and a.is_current
      )
  ),
  -- What the licensing team already calls a portal name, on any property of this licensor:
  -- its picture name, or null when it is only another name for someone already listed.
  known as (
    select distinct on (1) lower(split_part(translate(k.site_character_name, '`', ''''), ' ( ', 1)) as plain,
           k.prompt_name
    from plm.property_character_pick k
    join core.property p on p.id = k.property_id
    where p.licensor_id = (select licensor_id from prop)
      and k.is_active and k.role in ('character', 'alternate')
    order by 1, k.source, k.prompt_name nulls last
  ),
  usable as (
    select l.id, l.name, l.site_id, l.source, n.prompt_name, count(*) over () as total
    from listed l
    join core.character c on c.id = l.id
    left join known n on n.plain = lower(split_part(translate(l.name, '`', ''''), ' ( ', 1))
    where c.status::text not in ('archived', 'deleted')
      and l.name !~* 'do not use|\m(dnu|discontinued|logo)\M|no character likeness|no reportable elements|\(general\)|\mno likeness\M|\mwith likeness\M|general \(no name|film elements|^marvel.?s spidey and his amazing friends( \(|$)'
      and (not (select yes from wide)
           or (l.name !~* 'general family character|\(gen\)|^(a\.i\.m\.|s\.h\.i\.e\.l\.d\.|hydra|helicarrier|quinjet|stark industries|infinity gauntlet|webquarters|x-men|x-jet|xavier.s school.*|danger room|cerebro|krakoa|hellfire club|purifiers)( \(|$)'
               and (n.plain is null or n.prompt_name is not null)))
      and not exists (
        select 1 from (select site_character_name from picks union all select site_character_name from default_path) f
        where regexp_replace(f.site_character_name, '[^[:alnum:] ()-]', '', 'g') = regexp_replace(l.name, '[^[:alnum:] ()-]', '', 'g')
      )
  )
  select * from picks
  union all
  select * from default_path
  union all
  select 'character', case when (select yes from wide) then u.prompt_name else u.name end, u.source,
         case when o.site_property_id is not null then 'disney_opa' end, o.site_property_id, o.site_property_name,
         case when o.site_property_id is not null then u.site_id end, u.name
  from usable u
  left join lateral (
    select x.licensed_property_id::text as site_property_id, x.property_name as site_property_name
    from plm.opa_property_character x
    where (select yes from wide) and u.site_id ~ '^\d+$'
      and x.character_id = u.site_id::bigint and x.character_name = u.name
    -- "No Likeness" and "With Likeness" films share characters: file under this property's own name.
    order by x.property_name = (select name from prop) desc, x.last_seen_at desc, x.licensed_property_id
    limit 1
  ) o on true
  where p_full
     or u.total <= case when (select yes from wide) then 60 else 150 end
     or ((select yes from wide) and u.prompt_name is not null)
     -- A long portal list is cut to characters staff have used: already on the licensing team's
     -- lists or past forms, or seen on this property's own files.
     or exists (
       select 1
       from public.asset_characters ac
       join public.assets f on f.id = ac.asset_id
       where ac.character_id = u.id and f.property_id = p_property_id
     )
$function$;

comment on function plm.property_character_candidates(uuid, boolean) is
  'Character choices for one property. Approved picks first; else the property''s stored portal path; else the licensor-portal list (cut to characters seen on the property''s files when over 150, unless p_full); else the licensor''s list for single-brand licensors. Marvel properties also get the portal''s characters beside the picks or path, cut to names staff have used when over 60. No rows = no list yet. popcre/designflow-frontend#836.';

commit;
