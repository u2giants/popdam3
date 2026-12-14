-- Issue popcre/designflow-backend#842 (claim popcre/shared-db#7697, version 20261225181100).
-- Disney Online Product Approval asks "Does this product meet one of Disney's
-- diversity, equity and inclusion classifications?". Owner ruling 2026-12-14
-- (Albert Hazan): the answer depends on the property (always-female properties
-- such as Disney Princess) and on the characters in the licensor art the
-- designer used; "Ilona's team after an AI review makes suggestions".
-- derived-from: none
--
-- Objects:
--   - table plm.disney_dei_character_class  (portal character -> classes, review state;
--     Disney, Lucasfilm and Marvel DCP Vault characters plus Marvel Asgard characters)
--   - table plm.disney_dei_property_class   (core.property -> classes, review state)
--   - function plm.disney_dei_classes_for_sku(text, uuid)
--     licensing-sheet FILES USED (public.sku_files_used) -> portal file
--     (sku_sg_file_key on plm.dcp_asset, plm.lucasfilm_dcp_asset,
--     plm.marvel_dcp_asset, plm.marvel_asgard_node_asset_observation) ->
--     their character observations -> APPROVED classes, plus APPROVED classes
--     of the item's MG06 property.
--
-- Class codes match the OPA "Inclusive Classification" options:
--   black            Black/African American
--   hispanic         Hispanic/Latinx
--   asian_american   Asian American
--   nhpi             Native Hawaiian or Other Pacific Islander
--   lgbtq            LGBTQ+
--   native_american  Native American, Alaska Native or Indigenous
--   disabilities     People with Disabilities
--   veterans         Veterans
--   women            Women
--   other            Other
--
-- Security: both tables have RLS on with no policies (service_role only).
-- The function is SECURITY DEFINER with an empty search_path, returns only
-- class codes and evidence labels, and is executable by service_role and the
-- DesignFlow Item Master grants role (when that role exists). No other role
-- receives anything.
--
-- Rollback (forward fix):
--   drop function if exists plm.disney_dei_classes_for_sku(text, uuid);
--   drop table if exists plm.disney_dei_property_class;
--   drop table if exists plm.disney_dei_character_class;

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $pre$
begin
  if to_regclass('plm.dcp_asset') is null
     or to_regclass('plm.dcp_asset_character_observation') is null
     or to_regclass('plm.lucasfilm_dcp_asset') is null
     or to_regclass('plm.lucasfilm_dcp_asset_character_observation') is null
     or to_regclass('plm.marvel_dcp_asset') is null
     or to_regclass('plm.marvel_dcp_asset_character_observation') is null
     or to_regclass('plm.marvel_asgard_node_asset_observation') is null
     or to_regclass('plm.marvel_asgard_asset_character_observation') is null
     or to_regclass('public.sku_files_used') is null
     or to_regclass('core.property') is null then
    raise exception '#842: a source table for plm.disney_dei_classes_for_sku is missing';
  end if;
end
$pre$;

create table plm.disney_dei_character_class (
  source_table text not null,
  character_id uuid not null,
  character_label text not null,
  suggested_classes text[] not null default '{}'::text[],
  suggestion_reason text,
  suggested_by text,
  suggested_at timestamptz,
  approved_classes text[],
  status text not null default 'suggested',
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint disney_dei_character_class_pkey primary key (source_table, character_id),
  constraint disney_dei_character_class_source_chk
    check (source_table in ('dcp_character', 'lucasfilm_dcp_character', 'marvel_dcp_character', 'marvel_asgard_character')),
  constraint disney_dei_character_class_status_chk
    check (status in ('suggested', 'approved', 'rejected')),
  constraint disney_dei_character_class_suggested_chk
    check (suggested_classes <@ array['black','hispanic','asian_american','nhpi','lgbtq','native_american','disabilities','veterans','women','other']::text[]),
  constraint disney_dei_character_class_approved_chk
    check (approved_classes is null
           or approved_classes <@ array['black','hispanic','asian_american','nhpi','lgbtq','native_american','disabilities','veterans','women','other']::text[]),
  constraint disney_dei_character_class_review_chk
    check (status = 'suggested'
           or (approved_classes is not null and reviewed_by is not null and reviewed_at is not null))
);

comment on table plm.disney_dei_character_class is
  'Disney DEI "Inclusive Classification" per licensor-portal character. source_table names plm.dcp_character, plm.lucasfilm_dcp_character, plm.marvel_dcp_character or plm.marvel_asgard_character; character_id is that table''s id (no FK: four sources). AI suggests; Ilona''s licensing team approves (owner ruling 2026-12-14, designflow-backend#842). Only status=approved rows feed licensor submission.';

create table plm.disney_dei_property_class (
  property_id uuid primary key
    references core.property (id) on delete cascade,
  suggested_classes text[] not null default '{}'::text[],
  suggestion_reason text,
  suggested_by text,
  suggested_at timestamptz,
  approved_classes text[],
  status text not null default 'suggested',
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint disney_dei_property_class_status_chk
    check (status in ('suggested', 'approved', 'rejected')),
  constraint disney_dei_property_class_suggested_chk
    check (suggested_classes <@ array['black','hispanic','asian_american','nhpi','lgbtq','native_american','disabilities','veterans','women','other']::text[]),
  constraint disney_dei_property_class_approved_chk
    check (approved_classes is null
           or approved_classes <@ array['black','hispanic','asian_american','nhpi','lgbtq','native_american','disabilities','veterans','women','other']::text[]),
  constraint disney_dei_property_class_review_chk
    check (status = 'suggested'
           or (approved_classes is not null and reviewed_by is not null and reviewed_at is not null))
);

comment on table plm.disney_dei_property_class is
  'Disney DEI classes that apply to every item of a property (e.g. always-female properties such as Disney Princess -> women). Reviewed by Ilona''s licensing team (owner ruling 2026-12-14, designflow-backend#842).';

alter table plm.disney_dei_character_class enable row level security;
alter table plm.disney_dei_property_class enable row level security;

revoke all on table plm.disney_dei_character_class from public, anon, authenticated;
revoke all on table plm.disney_dei_property_class from public, anon, authenticated;
grant select, insert, update, delete on table plm.disney_dei_character_class to service_role;
grant select, insert, update, delete on table plm.disney_dei_property_class to service_role;

create function plm.disney_dei_classes_for_sku(p_sku text, p_property_id uuid default null)
returns table (dei_class text, source text, evidence text)
language sql
stable
security definer
set search_path = ''
as $function$
  with files as (
    select distinct public.file_name_norm(f.file_name) as file_key
    from public.sku_files_used f
    where upper(f.sku) = upper(btrim(p_sku))
      and public.file_name_norm(f.file_name) is not null
  ),
  characters as (
    select 'dcp_character'::text as source_table, o.dcp_character_id as character_id
    from files
    join plm.dcp_asset a on a.sku_sg_file_key = files.file_key
    join plm.dcp_asset_character_observation o on o.dcp_asset_id = a.id
    union
    select 'lucasfilm_dcp_character', o.lucasfilm_dcp_character_id
    from files
    join plm.lucasfilm_dcp_asset a on a.sku_sg_file_key = files.file_key
    join plm.lucasfilm_dcp_asset_character_observation o on o.lucasfilm_dcp_asset_id = a.id
    union
    select 'marvel_dcp_character', o.marvel_dcp_character_id
    from files
    join plm.marvel_dcp_asset a on a.sku_sg_file_key = files.file_key
    join plm.marvel_dcp_asset_character_observation o on o.marvel_dcp_asset_id = a.id
    union
    select 'marvel_asgard_character', o.character_id
    from files
    join plm.marvel_asgard_node_asset_observation n on n.sku_sg_file_key = files.file_key
    join plm.marvel_asgard_asset_character_observation o on o.asset_id = n.asset_id
  )
  select distinct cls, 'character'::text, k.character_label
  from characters c
  join plm.disney_dei_character_class k
    on k.source_table = c.source_table
   and k.character_id = c.character_id
   and k.status = 'approved'
  cross join lateral unnest(k.approved_classes) as cls
  union
  select distinct cls, 'property'::text, p.name
  from plm.disney_dei_property_class k
  join core.property p on p.id = k.property_id
  cross join lateral unnest(k.approved_classes) as cls
  where p_property_id is not null
    and k.property_id = p_property_id
    and k.status = 'approved'
$function$;

comment on function plm.disney_dei_classes_for_sku(text, uuid) is
  'Approved Disney DEI class codes for one SKU: characters seen in the licensor-portal files (Disney/Lucasfilm/Marvel DCP Vault, Marvel Asgard) listed under FILES USED on its licensing sheet, plus its MG06 property classes. Empty result = answer No. designflow-backend#842.';

revoke all on function plm.disney_dei_classes_for_sku(text, uuid) from public, anon, authenticated;
grant execute on function plm.disney_dei_classes_for_sku(text, uuid) to service_role;

do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'designflow_prod_item_master_grants') then
    grant usage on schema plm to designflow_prod_item_master_grants;
    grant execute on function plm.disney_dei_classes_for_sku(text, uuid) to designflow_prod_item_master_grants;
  end if;
end
$grants$;

commit;
