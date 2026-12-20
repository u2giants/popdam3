-- Issue popcre/designflow-frontend#836 (version 20261226013500).
-- Licensed styles need a Characters value before they go to the licensor. Owner
-- request 2026-12-19 (Albert Hazan): "store each property's character list, get
-- the answer key checked, then switch on pre-fill."
-- derived-from: none
--
-- Objects:
--   - table plm.property_character_pick       approved portal choices per property,
--     from the licensing team's marked workbook or from past submissions
--   - table plm.style_character_suggestion    one row per style: the model's
--     suggestion and, separately, what a person confirmed
--   - function plm.property_character_candidates(uuid, boolean)
--     the choices for a property: picks, else the licensor-portal list, else the
--     licensor's own list when the licensor is a single brand. No row = a gap.
--   - function plm.style_characters_for_sku(text, uuid)           DesignFlow read
--   - function plm.save_style_characters(text, uuid, jsonb, text) DesignFlow, person's entry
--   - function public.character_suggestion_queue(timestamptz, integer)  PopDAM worker
--   - function public.save_character_suggestion(jsonb)                  PopDAM worker
--
-- The two public functions exist because the worker reaches the database through
-- the Data API, where schema plm is not exposed. Both are service_role only.
--
-- No licensed rows are in this file. A model never overwrites a person: once
-- status is 'confirmed', save_character_suggestion leaves the row alone.
--
-- Security: RLS on with no policies (service_role only). Functions are SECURITY
-- DEFINER with an empty search_path; nothing is granted to anon/authenticated.
--
-- Rollback (forward fix):
--   drop function if exists public.save_character_suggestion(jsonb);
--   drop function if exists public.character_suggestion_queue(timestamptz, integer);
--   drop function if exists plm.save_style_characters(text, uuid, jsonb, text);
--   drop function if exists plm.style_characters_for_sku(text, uuid);
--   drop function if exists plm.property_character_candidates(uuid, boolean);
--   drop table if exists plm.style_character_suggestion;
--   drop table if exists plm.property_character_pick;

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create table plm.property_character_pick (
  id uuid not null default gen_random_uuid(),
  property_id uuid not null references core.property (id) on delete cascade,
  role text not null,
  prompt_name text,
  licensor_site text not null default 'disney_opa',
  site_property_id text,
  site_property_name text not null,
  site_character_id text,
  site_character_name text not null,
  source text not null,
  source_note text,
  approved_by text,
  approved_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint property_character_pick_pkey primary key (id),
  constraint property_character_pick_path_key
    unique (property_id, licensor_site, site_property_name, site_character_name),
  constraint property_character_pick_role_chk
    check (role in ('property_label', 'fallback', 'character', 'alternate', 'logo')),
  constraint property_character_pick_prompt_chk
    check (role <> 'character' or nullif(btrim(prompt_name), '') is not null),
  constraint property_character_pick_source_chk
    check (source in ('licensing_team', 'past_submission')),
  constraint property_character_pick_approved_chk
    check (source <> 'licensing_team' or (approved_by is not null and approved_at is not null))
);

comment on table plm.property_character_pick is
  'Characters staff actually use per property on the licensor portal. role: property_label = always ticked; fallback = ticked only when no character is shown; character = the model may suggest it (prompt_name is what it is asked about); alternate/logo = a person may choose it, the model never does. source licensing_team = marked by the licensing team; past_submission = seen on earlier submissions, always checked by a person. popcre/designflow-frontend#836.';

create table plm.style_character_suggestion (
  sku text not null,
  property_id uuid not null references core.property (id) on delete cascade,
  status text not null,
  suggested_picks jsonb not null default '[]'::jsonb,
  scores jsonb not null default '{}'::jsonb,
  review_reason text,
  candidate_source text,
  candidate_count integer not null default 0,
  model text,
  image_url text,
  input_hash text not null,
  suggested_at timestamptz not null default now(),
  confirmed_property_id uuid references core.property (id) on delete set null,
  confirmed_picks jsonb,
  confirmed_by text,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint style_character_suggestion_pkey primary key (sku),
  constraint style_character_suggestion_sku_chk check (sku = upper(btrim(sku)) and sku <> ''),
  constraint style_character_suggestion_status_chk
    check (status in ('suggested', 'needs_review', 'no_list', 'confirmed')),
  constraint style_character_suggestion_picks_chk
    check (jsonb_typeof(suggested_picks) = 'array'
           and (confirmed_picks is null or jsonb_typeof(confirmed_picks) = 'array')),
  constraint style_character_suggestion_confirmed_chk
    check (status <> 'confirmed'
           or (confirmed_picks is not null and confirmed_by is not null and confirmed_at is not null))
);

create index style_character_suggestion_property_idx
  on plm.style_character_suggestion (property_id);
create index style_character_suggestion_confirmed_property_idx
  on plm.style_character_suggestion (confirmed_property_id);

comment on table plm.style_character_suggestion is
  'Characters for a licensed style. suggested_picks comes from a model and is never final; confirmed_picks is the person''s answer and is never changed by the model. status: suggested (model sure), needs_review (a person must look), no_list (the property has no character list yet), confirmed. popcre/designflow-frontend#836.';

alter table plm.property_character_pick enable row level security;
alter table plm.style_character_suggestion enable row level security;
revoke all on table plm.property_character_pick from public, anon, authenticated;
revoke all on table plm.style_character_suggestion from public, anon, authenticated;
grant select, insert, update, delete on table plm.property_character_pick to service_role;
grant select, insert, update, delete on table plm.style_character_suggestion to service_role;

create function plm.property_character_candidates(p_property_id uuid, p_full boolean default false)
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
  with picks as (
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
  listed as (
    select c.id, c.name, 'licensor_portal'::text as source
    from core.property_character_associations a
    join core.character c on c.id = a.character_id
    where a.property_id = p_property_id and a.is_current
    union all
    select c.id, c.name, 'licensor_list'::text
    from core.property p
    join core.character c on c.licensor_id = p.licensor_id
    where p.id = p_property_id
      and not exists (
        select 1
        from core.property_character_associations a
        join core.property sibling on sibling.id = a.property_id
        where sibling.licensor_id = p.licensor_id and a.is_current
      )
  ),
  usable as (
    select l.id, l.name, l.source, count(*) over () as total
    from listed l
    join core.character c on c.id = l.id
    where c.status::text not in ('archived', 'deleted')
      and l.name !~* 'do not use|\m(dnu|discontinued|logo)\M|no character likeness|no reportable elements|\(general\)|\mno likeness\M|\mwith likeness\M|general \(no name|film elements'
      and not exists (select 1 from picks)
      and not exists (select 1 from default_path)
  )
  select * from picks
  union all
  select * from default_path
  union all
  select 'character', u.name, u.source, null, null, null, null, u.name
  from usable u
  where p_full
     or u.total <= 150
     -- A very long portal list is cut to characters already seen on this property's own files.
     or exists (
       select 1
       from public.asset_characters ac
       join public.assets f on f.id = ac.asset_id
       where ac.character_id = u.id and f.property_id = p_property_id
     )
$function$;

comment on function plm.property_character_candidates(uuid, boolean) is
  'Character choices for one property. Approved picks win; else the property''s stored portal path; else the licensor-portal list (cut to characters seen on the property''s files when over 150, unless p_full); else the licensor''s list for single-brand licensors. No rows = no list yet. popcre/designflow-frontend#836.';

create function plm.style_characters_for_sku(p_sku text, p_property_id uuid default null)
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
      from plm.property_character_candidates(coalesce(p_property_id, s.property_id), true) c
    ), '[]'::jsonb))
  from (select upper(btrim(p_sku)) as sku) q
  left join plm.style_character_suggestion s on s.sku = q.sku
$function$;

comment on function plm.style_characters_for_sku(text, uuid) is
  'Suggested and confirmed characters of one style plus the choices for its property. status none = nothing suggested yet. popcre/designflow-frontend#836.';

create function plm.save_style_characters(p_sku text, p_property_id uuid, p_picks jsonb, p_confirmed_by text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_sku text := upper(btrim(p_sku));
begin
  if coalesce(v_sku, '') = '' or p_property_id is null or coalesce(btrim(p_confirmed_by), '') = '' then
    raise exception 'sku, property and person are required' using errcode = 'invalid_parameter_value';
  end if;
  if jsonb_typeof(p_picks) is distinct from 'array' then
    raise exception 'picks must be a list of named characters' using errcode = 'invalid_parameter_value';
  end if;
  if jsonb_array_length(p_picks) > 60
     or exists (
       select 1 from jsonb_array_elements(p_picks) e
       where jsonb_typeof(e) <> 'object' or coalesce(btrim(e ->> 'siteCharacterName'), '') = ''
     ) then
    raise exception 'picks must be a list of named characters' using errcode = 'invalid_parameter_value';
  end if;
  insert into plm.style_character_suggestion as t
    (sku, property_id, status, input_hash, confirmed_property_id, confirmed_picks, confirmed_by, confirmed_at)
  values (v_sku, p_property_id, 'confirmed', 'person', p_property_id, p_picks, btrim(p_confirmed_by), now())
  on conflict (sku) do update
    set status = 'confirmed', confirmed_property_id = excluded.confirmed_property_id,
        confirmed_picks = excluded.confirmed_picks, confirmed_by = excluded.confirmed_by,
        confirmed_at = now(), updated_at = now();
  return plm.style_characters_for_sku(v_sku, p_property_id);
end
$function$;

comment on function plm.save_style_characters(text, uuid, jsonb, text) is
  'Stores a person''s character answer for a style. The model''s suggestion is kept beside it for comparison. popcre/designflow-frontend#836.';

create function public.character_suggestion_queue(p_since timestamptz, p_limit integer default 20)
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
  due as (
    select s.*, md5(concat_ws('|', s.property_id, s.image_url, s.description,
             (select max(k.updated_at) from plm.property_character_pick k where k.property_id = s.property_id))) as input_hash
    from styles s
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

comment on function public.character_suggestion_queue(timestamptz, integer) is
  'PopDAM worker: licensed styles created since p_since that need a character suggestion, with the choices to ask about. Skips anything a person confirmed. popcre/designflow-frontend#836.';

create function public.save_character_suggestion(p_row jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(p_row ->> 'status', '') not in ('suggested', 'needs_review', 'no_list') then
    raise exception 'invalid suggestion status' using errcode = 'invalid_parameter_value';
  end if;
  insert into plm.style_character_suggestion as t
    (sku, property_id, status, suggested_picks, scores, review_reason, candidate_source,
     candidate_count, model, image_url, input_hash)
  values (upper(btrim(p_row ->> 'sku')), (p_row ->> 'property_id')::uuid, p_row ->> 'status',
          coalesce(p_row -> 'picks', '[]'::jsonb), coalesce(p_row -> 'scores', '{}'::jsonb),
          p_row ->> 'review_reason', p_row ->> 'candidate_source',
          coalesce((p_row ->> 'candidate_count')::integer, 0), p_row ->> 'model',
          p_row ->> 'image_url', p_row ->> 'input_hash')
  on conflict (sku) do update
    set property_id = excluded.property_id, status = excluded.status,
        suggested_picks = excluded.suggested_picks, scores = excluded.scores,
        review_reason = excluded.review_reason, candidate_source = excluded.candidate_source,
        candidate_count = excluded.candidate_count, model = excluded.model,
        image_url = excluded.image_url, input_hash = excluded.input_hash,
        suggested_at = now(), updated_at = now()
    where t.status <> 'confirmed';
  return found;
end
$function$;

comment on function public.save_character_suggestion(jsonb) is
  'PopDAM worker: stores a model suggestion. Returns false and changes nothing when a person already confirmed the style. popcre/designflow-frontend#836.';

revoke all on function plm.property_character_candidates(uuid, boolean) from public, anon, authenticated;
revoke all on function plm.style_characters_for_sku(text, uuid) from public, anon, authenticated;
revoke all on function plm.save_style_characters(text, uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.character_suggestion_queue(timestamptz, integer) from public, anon, authenticated;
revoke all on function public.save_character_suggestion(jsonb) from public, anon, authenticated;
grant execute on function plm.property_character_candidates(uuid, boolean) to service_role;
grant execute on function plm.style_characters_for_sku(text, uuid) to service_role;
grant execute on function plm.save_style_characters(text, uuid, jsonb, text) to service_role;
grant execute on function public.character_suggestion_queue(timestamptz, integer) to service_role;
grant execute on function public.save_character_suggestion(jsonb) to service_role;

do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'designflow_prod_item_master_grants') then
    grant usage on schema plm to designflow_prod_item_master_grants;
    grant execute on function plm.style_characters_for_sku(text, uuid) to designflow_prod_item_master_grants;
    grant execute on function plm.save_style_characters(text, uuid, jsonb, text) to designflow_prod_item_master_grants;
  end if;
end
$grants$;

commit;
