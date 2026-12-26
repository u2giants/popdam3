-- derived-from: 20261226200600
-- #4253, popcre/designflow-data-syncing#356 step 2.3 (stage 3): Remove the
-- temporary public.app_access dual-writes from public.handle_new_user(), archive
-- public.app_access to archive.app_access_356 (ai_readonly_reader SELECT only),
-- and drop public.app_access. Keeps public.app_name enum (used by
-- public.invitations.apps and public.has_app_access).
--
-- Precondition: popcre/shared-db#8540 (20261226200600) and u2giants/popdam3#2606
-- (6682eeaa) are both live and verified in production (qsllyeztdwjgirsysgai).
--
-- Rollback (forward fix): recreate public.app_access from archive.app_access_356
-- (with its original PK/UNIQUE/FK, RLS policies, and grants) and restore the
-- Stage 1 dual-write in public.handle_new_user().
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

do $pre$
declare
  v_md5 text;
begin
  if to_regclass('public.app_access') is null then
    raise exception '#4253/2.3-s3 preflight: public.app_access does not exist';
  end if;
  if to_regclass('archive.app_access_356') is not null then
    raise exception '#4253/2.3-s3 preflight: archive.app_access_356 already exists';
  end if;
  select md5(p.prosrc) into v_md5
  from pg_catalog.pg_proc p
  where p.oid = to_regprocedure('public.handle_new_user()');
  if v_md5 is distinct from 'a45ff75ca6e923fb8541cbbbf8da37c1' then
    raise exception '#4253/2.3-s3 preflight: public.handle_new_user() drifted (got md5 %, expected a45ff75ca6e923fb8541cbbbf8da37c1)', v_md5;
  end if;
end $pre$;

-- 1. Remove temporary Stage 1 dual-writes from public.handle_new_user().
--    Preserves all app.profile, app.app_access (dam/sg; never crm on invite),
--    public.profiles, public.user_roles, and public.invitations behavior.
create or replace function public.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'app', 'extensions', 'pg_catalog'
as $function$
declare
  _invitation record;
  _email text;
  _full_name text;
  _provider text;
  _app public.app_name;
  _shared_app app.app_name;
  _profile_id uuid;
  _granted_by_profile_id uuid;
begin
  _email := lower(NEW.email);
  _full_name := coalesce(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    _email
  );
  _provider := NEW.raw_app_meta_data->>'provider';

  -- Company SSO users come from managed identity providers and bypass
  -- invitation rows. Automatic shared app access is granted by
  -- app.handle_new_auth_user().
  if _provider in ('authentik', 'azure') then
    insert into public.profiles (user_id, email, full_name)
    values (NEW.id, _email, _full_name)
    on conflict (user_id) do update
      set email = EXCLUDED.email,
          full_name = EXCLUDED.full_name,
          updated_at = now();

    insert into public.user_roles (user_id, role)
    values (NEW.id, 'user')
    on conflict (user_id, role) do nothing;

    -- The person has joined, so their invitation is no longer pending
    -- (u2giants/popdam3#2033). Its role and apps are deliberately not applied.
    update public.invitations
    set accepted_at = now()
    where lower(email) = _email and accepted_at is null;

    return NEW;
  end if;

  -- Google and email/password remain invitation-only.
  select * into _invitation
  from public.invitations
  where lower(email) = _email and accepted_at is null
  order by created_at desc
  limit 1;

  if _invitation is null then
    raise exception 'Access denied: no valid invitation found for %', _email;
  end if;

  insert into public.profiles (user_id, email, full_name)
  values (NEW.id, _email, _full_name)
  on conflict (user_id) do update
    set email = EXCLUDED.email,
        full_name = EXCLUDED.full_name,
        updated_at = now();

  insert into public.user_roles (user_id, role)
  values (NEW.id, _invitation.role)
  on conflict (user_id, role) do nothing;

  insert into app.profile (auth_user_id, email, display_name, provider, status)
  values (NEW.id, _email::extensions.citext, _full_name, _provider, 'active')
  on conflict (auth_user_id) do update
    set email = EXCLUDED.email,
        display_name = coalesce(app.profile.display_name, EXCLUDED.display_name)
  returning id into _profile_id;

  select p.id into _granted_by_profile_id
  from app.profile p
  where p.auth_user_id = _invitation.invited_by
  limit 1;

  foreach _app in array coalesce(_invitation.apps, array['popdam']::public.app_name[])
  loop
    _shared_app := case _app
      when 'popdam'::public.app_name then 'dam'::app.app_name
      when 'styleguides'::public.app_name then 'sg'::app.app_name
    end;
    insert into app.app_access (profile_id, app, granted_by_profile_id)
    values (_profile_id, _shared_app, _granted_by_profile_id)
    on conflict (profile_id, app) do nothing;
  end loop;

  if NEW.invited_at is null or NEW.email_confirmed_at is not null then
    update public.invitations
    set accepted_at = now()
    where id = _invitation.id;
  end if;

  return NEW;
end;
$function$;

-- 2. Fail closed if ANY DB function, view, matview, or non-app_access policy
--    still references public.app_access.
do $refs$
declare
  v_offender text;
begin
  select n.nspname || '.' || p.proname into v_offender
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('pg_catalog', 'information_schema', 'extensions')
    and p.prokind in ('f', 'p')
    and (
      pg_get_functiondef(p.oid) ~* 'public[.]app_access'
      or (
        n.nspname = 'public'
        and regexp_replace(pg_get_functiondef(p.oid), 'app[.]app_access', '', 'gi') ~* '\mapp_access\M'
      )
    )
  limit 1;
  if v_offender is not null then
    raise exception '#4253/2.3-s3 refs: function % still references public.app_access', v_offender;
  end if;

  select v.schemaname || '.' || v.viewname into v_offender
  from pg_catalog.pg_views v
  where v.schemaname not in ('pg_catalog', 'information_schema')
    and v.definition ~* 'public[.]app_access'
  limit 1;
  if v_offender is not null then
    raise exception '#4253/2.3-s3 refs: view % still references public.app_access', v_offender;
  end if;

  select m.schemaname || '.' || m.matviewname into v_offender
  from pg_catalog.pg_matviews m
  where m.schemaname not in ('pg_catalog', 'information_schema')
    and m.definition ~* 'public[.]app_access'
  limit 1;
  if v_offender is not null then
    raise exception '#4253/2.3-s3 refs: matview % still references public.app_access', v_offender;
  end if;

  select p.schemaname || '.' || p.tablename || '.' || p.policyname into v_offender
  from pg_catalog.pg_policies p
  where not (p.schemaname = 'public' and p.tablename = 'app_access')
    and (
      coalesce(p.qual, '') ~* 'public[.]app_access'
      or coalesce(p.with_check, '') ~* 'public[.]app_access'
    )
  limit 1;
  if v_offender is not null then
    raise exception '#4253/2.3-s3 refs: policy % still references public.app_access', v_offender;
  end if;
end $refs$;

-- 3. Archive frozen copy and drop public.app_access (keep public.app_name enum).
create schema if not exists archive;
create table archive.app_access_356 as table public.app_access;
revoke all on archive.app_access_356 from public, anon, authenticated, service_role;
grant select on archive.app_access_356 to ai_readonly_reader;
comment on table archive.app_access_356 is
  'Frozen archive of retired public.app_access before drop (popcre/shared-db#4253 / popcre/designflow-data-syncing#356 step 2.3). Single live source is app.app_access.';
drop table public.app_access;

-- 4. Post-checks.
do $post$
declare
  v_priv text;
  v_role text;
begin
  if to_regclass('public.app_access') is not null then
    raise exception '#4253/2.3-s3 post: public.app_access still exists';
  end if;
  if to_regclass('archive.app_access_356') is null then
    raise exception '#4253/2.3-s3 post: archive.app_access_356 missing';
  end if;
  if to_regtype('public.app_name') is null then
    raise exception '#4253/2.3-s3 post: public.app_name enum was dropped';
  end if;
  if public.has_app_access(null, 'popdam'::public.app_name) then
    raise exception '#4253/2.3-s3 post: public.has_app_access(null, popdam) returned true';
  end if;
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      if has_table_privilege(v_role, 'archive.app_access_356', v_priv) then
        raise exception '#4253/2.3-s3 post: % still holds % on archive.app_access_356', v_role, v_priv;
      end if;
    end loop;
  end loop;
  if exists (
    select 1 from pg_catalog.aclexplode(coalesce((select relacl from pg_catalog.pg_class where oid = 'archive.app_access_356'::regclass), array[]::aclitem[])) a
    where a.grantee = 0
  ) then
    raise exception '#4253/2.3-s3 post: PUBLIC still holds privileges on archive.app_access_356';
  end if;
  if not has_table_privilege('ai_readonly_reader', 'archive.app_access_356', 'SELECT') then
    raise exception '#4253/2.3-s3 post: ai_readonly_reader lacks SELECT on archive.app_access_356';
  end if;
end $post$;

notify pgrst, 'reload schema';

commit;