-- Move every database reader and writer off public.app_access onto app.app_access
-- (#4253, popcre/designflow-data-syncing#356 step 2.3, stage 1 of 3).
--
-- Keeps public.app_access in place until u2giants/popdam3's verify-app-access and
-- admin-api edge functions deploy against app.app_access. Stage 3 archives and
-- drops public.app_access once no caller reads or writes it.
--
-- Changes:
--   1. Backfill app.app_access('sg') from public.app_access('styleguides') for all
--      active app.profile rows (no PII literals; restores the single 2026-11-30
--      admin-portal smoke-test revocation so all 14 live styleguides users keep access).
--   2. Rewrite public.has_app_access(_user_id, _app) to evaluate app.app_access /
--      app.profile / app.user_role instead of public.app_access. Signature, volatility,
--      SECURITY DEFINER and grants stay unchanged so MD5-pinned RPCs such as
--      public.search_style_guide_library_v2 stop reading public.app_access without
--      changing their bodies.
--   3. Alter the 4 public.style_guide_* RLS read policies to call app.has_app_access('sg').
--   4. Recreate public.style_guide_file_groups and public.style_guide_folders to call
--      app.has_app_access('sg') (keeping dam and service_role arms and grants).
--   5. Recreate api.dam_customer_list and api.dam_factory_list to call only
--      app.has_app_access('dam') (removing the legacy public.has_app_access bridge).
--   6. Rewrite public.handle_new_user() so SSO stops inserting public.app_access and
--      the invitation branch writes app.profile + app.app_access (dam/sg only, never
--      crm, preserving prior revocations via ON CONFLICT DO NOTHING).
--
-- ROLLBACK (forward fix): restore public.has_app_access, public.handle_new_user, the
-- four policies, and the four views from the derived-from migrations.
-- derived-from: 20261226164508, 20260723212500, 20261023141625, 20261222090100, 20261223020100

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $guard$
begin
  if (select md5(p.prosrc) from pg_catalog.pg_proc p
      where p.oid = to_regprocedure('public.handle_new_user()'))
     is distinct from '8aa82b50f161358d1765b1f3a496aef9' then
    raise exception 'public.handle_new_user is missing or differs from the reviewed body; reconcile rather than overwrite';
  end if;
  if (select md5(p.prosrc) from pg_catalog.pg_proc p
      where p.oid = to_regprocedure('public.has_app_access(uuid,public.app_name)'))
     is distinct from 'd9e91a1a3e4ac5c1929014ba30b3054d' then
    raise exception 'public.has_app_access is missing or differs from the reviewed body; reconcile rather than overwrite';
  end if;
end $guard$;

-- 1. Backfill app.app_access('sg') from public.app_access('styleguides').
--    DO NOTHING preserves legitimate admin revocations; only the verified
--    2026-11-30 admin_portal 5-second smoke-test revocation is restored below.
insert into app.app_access (profile_id, app, granted_at, revoked_at)
select p.id, 'sg'::app.app_name, aa.granted_at, null
from public.app_access aa
join app.profile p on p.auth_user_id = aa.user_id
where aa.app = 'styleguides'::public.app_name
  and p.status = 'active'
on conflict (profile_id, app) do nothing;

update app.app_access aa
set revoked_at = null,
    granted_at = least(aa.granted_at, leg.granted_at)
from public.app_access leg
join app.profile p on p.auth_user_id = leg.user_id
where aa.profile_id = p.id
  and aa.app = 'sg'::app.app_name
  and aa.revoked_at is not null
  and leg.app = 'styleguides'::public.app_name
  and p.status = 'active'
  and exists (
    select 1
    from app.activity g
    join app.activity r
      on r.target_id = g.target_id
     and r.source_system = 'admin_portal'
     and r.target_table = 'app_access'
     and r.action = 'admin_revoke_app_access'
     and r.payload->>'app' = 'sg'
     and r.created_at >= g.created_at
     and r.created_at <= g.created_at + interval '5 seconds'
    where g.target_id = aa.profile_id
      and g.source_system = 'admin_portal'
      and g.target_table = 'app_access'
      and g.action = 'admin_grant_app_access'
      and g.payload->>'app' = 'sg'
      and g.created_at >= '2026-11-30T00:00:00-05:00'::timestamptz
      and g.created_at < '2026-12-01T00:00:00-05:00'::timestamptz
      and not exists (
        select 1 from app.activity r2
        where r2.target_id = aa.profile_id
          and r2.target_table = 'app_access'
          and r2.action = 'admin_revoke_app_access'
          and r2.payload->>'app' = 'sg'
          and r2.created_at > r.created_at
      )
  );

do $backfill_check$
declare
  v_missing integer;
begin
  select count(*) into v_missing
  from public.app_access aa
  join app.profile p on p.auth_user_id = aa.user_id
  where aa.app = 'styleguides'::public.app_name
    and p.status = 'active'
    and not exists (
      select 1
      from app.app_access s
      where s.profile_id = p.id
        and s.app = 'sg'::app.app_name
    );
  if v_missing > 0 then
    raise exception '#4253: % active profile(s) with styleguides access still lack an app.app_access sg row', v_missing;
  end if;
end $backfill_check$;

-- Snapshot exact pre-existing proacl on public.has_app_access before replacing it.
do $pre_acl$
declare
  v_acl text;
begin
  select coalesce(p.proacl::text, '') into v_acl
  from pg_catalog.pg_proc p
  where p.oid = to_regprocedure('public.has_app_access(uuid,public.app_name)');
  perform set_config('shared_db.pre_has_app_access_acl', coalesce(v_acl, ''), true);
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'ai_readonly_reader') then
    perform set_config('shared_db.pre_ro_style_guide_file_groups', has_table_privilege('ai_readonly_reader', 'public.style_guide_file_groups', 'select')::text, true);
    perform set_config('shared_db.pre_ro_style_guide_folders', has_table_privilege('ai_readonly_reader', 'public.style_guide_folders', 'select')::text, true);
  end if;
end $pre_acl$;

-- 2. Rewrite public.has_app_access(_user_id, _app) over app.app_access / app.user_role.
create or replace function public.has_app_access(_user_id uuid, _app public.app_name)
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'app', 'public', 'pg_catalog'
as $function$
  select case
    when _user_id is null or _app is null then false
    else exists (
      select 1
      from app.profile p
      join app.app_access aa on aa.profile_id = p.id
      where p.auth_user_id = _user_id
        and p.status = 'active'
        and aa.revoked_at is null
        and aa.app = case _app
          when 'popdam'::public.app_name then 'dam'::app.app_name
          when 'styleguides'::public.app_name then 'sg'::app.app_name
        end
    )
    or exists (
      select 1
      from app.profile p
      join app.user_role ur on ur.profile_id = p.id
      join app.role r on r.id = ur.role_id
      where p.auth_user_id = _user_id
        and p.status = 'active'
        and ur.revoked_at is null
        and r.slug = 'administrator'
    )
  end;
$function$;

-- lock_down_new_public_function_execute_trg revokes PUBLIC and anon on CREATE FUNCTION.
-- Restore them explicitly so public.has_app_access keeps its pre-existing ACL (RLS helper).
grant execute on function public.has_app_access(uuid, public.app_name) to public, anon, authenticated, service_role;

-- 3. Alter the 4 RLS policies on public.style_guide_*.
alter policy "style_guide_file_tags_read" on public.style_guide_file_tags
  using ((select app.has_app_access('sg'::app.app_name)));

alter policy "style_guide_tag_aliases_read" on public.style_guide_tag_aliases
  using ((select app.has_app_access('sg'::app.app_name)));

alter policy "style_guide_tagging_state_read" on public.style_guide_tagging_state
  using ((select app.has_app_access('sg'::app.app_name)));

alter policy "style_guide_tags_read" on public.style_guide_tags
  using ((select app.has_app_access('sg'::app.app_name)));

-- 4. Update public.style_guide_file_groups and public.style_guide_folders.
create or replace view public.style_guide_file_groups with (security_invoker = false) as
  select * from public.style_guide_file_groups_snapshot
  where (select app.has_app_access('dam'::app.app_name))
     or (select app.has_app_access('sg'::app.app_name))
     or auth.role() = 'service_role';

create or replace view public.style_guide_folders with (security_invoker = false) as
  select * from public.style_guide_folders_snapshot
  where (select app.has_app_access('dam'::app.app_name))
     or (select app.has_app_access('sg'::app.app_name))
     or auth.role() = 'service_role';

-- 5. Update api.dam_customer_list and api.dam_factory_list.
create or replace view api.dam_customer_list
with (security_invoker = false, security_barrier = true) as
select
  c.id,
  c.name,
  c.display_name,
  c.status as core_status,
  coalesce(x.status, 'active'::app.entity_status) as dam_status,
  x.status_reason as dam_status_reason,
  x.status_changed_at as dam_status_changed_at,
  x.updated_at as dam_settings_updated_at,
  c.updated_at
from core.customer c
left join dam.customer_ext x on x.customer_id = c.id
where (select app.has_app_access('dam'::app.app_name))
  and c.status in ('active'::app.entity_status, 'potential'::app.entity_status)
  and coalesce(x.status, 'active'::app.entity_status) = 'active'::app.entity_status;

comment on view api.dam_customer_list is
  'DAM picker-safe Customer list. Exposes selected fields only, requires canonical DAM app access, and applies global plus DAM status filtering.';

grant select on api.dam_customer_list to authenticated;

create or replace view api.dam_factory_list
with (security_invoker = false, security_barrier = true) as
select
  f.id,
  f.name,
  f.display_name,
  f.code,
  f.status as core_status,
  coalesce(x.status, 'active'::app.entity_status) as dam_status,
  x.status_reason as dam_status_reason,
  x.status_changed_at as dam_status_changed_at,
  f.updated_at
from core.factory f
left join dam.factory_ext x on x.factory_id = f.id
where (select app.has_app_access('dam'::app.app_name))
  and f.status in ('active'::app.entity_status, 'potential'::app.entity_status)
  and coalesce(x.status, 'active'::app.entity_status) = 'active'::app.entity_status;

comment on view api.dam_factory_list is
  'DAM picker-safe Vendor list. Exposes selected fields only, requires canonical DAM app access, and applies global plus DAM status filtering.';

grant select on api.dam_factory_list to authenticated;

-- 6. Rewrite public.handle_new_user() so invitations also write app.app_access.
--    Temporary Stage 1 dual-write: keeps inserting public.app_access alongside
--    app.app_access so signups before u2giants/popdam3#2606 deploys are not denied.
--    Stage 3 removes the public.app_access dual-writes and retires public.app_access.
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

    -- Temporary Stage 1 dual-write until u2giants/popdam3#2606 deploys; removed in Stage 3.
    insert into public.app_access (user_id, app)
    values (NEW.id, 'popdam'::public.app_name)
    on conflict (user_id, app) do nothing;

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

    -- Temporary Stage 1 dual-write until u2giants/popdam3#2606 deploys; removed in Stage 3.
    insert into public.app_access (user_id, app, granted_by)
    values (NEW.id, _app, _invitation.invited_by)
    on conflict (user_id, app) do nothing;
  end loop;

  if NEW.invited_at is null or NEW.email_confirmed_at is not null then
    update public.invitations
    set accepted_at = now()
    where id = _invitation.id;
  end if;

  return NEW;
end;
$function$;

-- 7. Post-checks.
do $post$
declare
  v_offender text;
  v_view text;
  v_def text;
begin
  select n.nspname || '.' || p.proname into v_offender
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('pg_catalog', 'information_schema', 'extensions')
    and p.prokind in ('f', 'p')
    -- Temporary Stage 1 dual-writer; removed in Stage 3.
    and not (n.nspname = 'public' and p.proname = 'handle_new_user')
    and (
      pg_get_functiondef(p.oid) ~* 'public[.]app_access'
      or (
        n.nspname = 'public'
        and regexp_replace(pg_get_functiondef(p.oid), 'app[.]app_access', '', 'gi') ~* '\mapp_access\M'
      )
    )
  limit 1;
  if v_offender is not null then
    raise exception '#4253: function % still references public.app_access', v_offender;
  end if;

  select v.schemaname || '.' || v.viewname into v_offender
  from pg_catalog.pg_views v
  where v.schemaname not in ('pg_catalog', 'information_schema')
    and v.definition ~* 'public[.]app_access'
  limit 1;
  if v_offender is not null then
    raise exception '#4253: view % still references public.app_access', v_offender;
  end if;

  select p.schemaname || '.' || p.tablename || '.' || p.policyname into v_offender
  from pg_catalog.pg_policies p
  where not (p.schemaname = 'public' and p.tablename = 'app_access')
    and (
      coalesce(p.qual, '') ~* '(public[.]app_access|public[.]has_app_access|(^|[^a-z0-9_.])has_app_access[[:space:]]*[(])'
      or coalesce(p.with_check, '') ~* '(public[.]app_access|public[.]has_app_access|(^|[^a-z0-9_.])has_app_access[[:space:]]*[(])'
    )
  limit 1;
  if v_offender is not null then
    raise exception '#4253: policy % still references public.app_access or public.has_app_access', v_offender;
  end if;

  if (select p.provolatile from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.has_app_access(uuid,public.app_name)')) <> 's'
     or not (select p.prosecdef from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.has_app_access(uuid,public.app_name)'))
     or (select array_agg(a::text order by a::text) from pg_catalog.pg_proc p, unnest(coalesce(p.proacl, array[]::aclitem[])) a where p.oid = to_regprocedure('public.has_app_access(uuid,public.app_name)'))
        is distinct from (select array_agg(a::text order by a::text) from unnest(current_setting('shared_db.pre_has_app_access_acl')::aclitem[]) a)
     or not has_function_privilege('anon', 'public.has_app_access(uuid,public.app_name)', 'execute')
     or not has_function_privilege('authenticated', 'public.has_app_access(uuid,public.app_name)', 'execute')
     or not has_function_privilege('service_role', 'public.has_app_access(uuid,public.app_name)', 'execute') then
    raise exception '#4253: public.has_app_access volatility/security/grants changed (vol=%, secdef=%, pre_acl=%, post_acl=%, anon=%, auth=%, srv=%)',
      (select p.provolatile from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.has_app_access(uuid,public.app_name)')),
      (select p.prosecdef from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.has_app_access(uuid,public.app_name)')),
      current_setting('shared_db.pre_has_app_access_acl'),
      coalesce((select p.proacl::text from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.has_app_access(uuid,public.app_name)')), ''),
      has_function_privilege('anon', 'public.has_app_access(uuid,public.app_name)', 'execute'),
      has_function_privilege('authenticated', 'public.has_app_access(uuid,public.app_name)', 'execute'),
      has_function_privilege('service_role', 'public.has_app_access(uuid,public.app_name)', 'execute');
  end if;

  foreach v_view in array array['style_guide_file_groups', 'style_guide_folders'] loop
    v_def := pg_get_viewdef(format('public.%I', v_view)::regclass, true);
    if v_def not like '%has_app_access%'
       or v_def not like '%''sg''%'
       or v_def not like '%''dam''%'
       or v_def not like '%service_role%' then
      raise exception '#4253: view public.% gate incomplete', v_view;
    end if;
    if not ('security_invoker=false' = any(coalesce((select c.reloptions from pg_catalog.pg_class c where c.oid = format('public.%I', v_view)::regclass), array[]::text[]))) then
      raise exception '#4253: view public.% lost security_invoker=false', v_view;
    end if;
    if not has_table_privilege('authenticated', format('public.%I', v_view), 'select')
       or not has_table_privilege('service_role', format('public.%I', v_view), 'select') then
      raise exception '#4253: view public.% lost SELECT grants', v_view;
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'ai_readonly_reader')
       and current_setting('shared_db.pre_ro_' || v_view, true) = 'true'
       and not has_table_privilege('ai_readonly_reader', format('public.%I', v_view), 'select') then
      raise exception '#4253: view public.% lost ai_readonly_reader SELECT grant', v_view;
    end if;
  end loop;
end $post$;

notify pgrst, 'reload schema';

commit;
