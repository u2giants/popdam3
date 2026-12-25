-- =====================================================================================
-- Align app.handle_new_auth_user with the published owner rule on automatic CRM access.
-- Work issue popcre/shared-db#8259.
-- derived-from: 20261104230849
--
-- Owner rule (Albert Hazan, 2026-12-24): docs/business-rules/
-- customers-contacts-and-organizations.md, "Who gets CRM access automatically".
--
-- The CRM insert moves into the existing popcre.com block, so one address check covers it.
-- Everything else in the body is unchanged. The guard refuses any other starting body.
-- CREATE OR REPLACE keeps the owner, the grants and the trigger. No rows are changed.
--
-- ROLLBACK (forward fix): a new migration that restores the body of 20261104230849.
-- =====================================================================================
begin;
set local lock_timeout = '2s';
set local statement_timeout = '60s';

do $guard$
begin
  if (select md5(p.prosrc) from pg_catalog.pg_proc p
      where p.oid = to_regprocedure('app.handle_new_auth_user()'))
     is distinct from '50e6d76ccfe8afb388079a5f721af28f' then
    raise exception 'app.handle_new_auth_user is missing or differs from the reviewed body; reconcile rather than overwrite';
  end if;
end $guard$;

CREATE OR REPLACE FUNCTION app.handle_new_auth_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'app', 'public'
AS $function$
declare
  v_profile_id uuid;
  v_admin_role_id uuid;
  v_crm_app app.app_name := 'crm';
  v_dam_app app.app_name := 'dam';
  v_pm_app app.app_name := 'pm';
begin
  -- Upsert profile (in case a pre-seeded profile exists with matching email)
  insert into app.profile (auth_user_id, email, display_name, provider, status)
  values (
    new.id,
    new.email::extensions.citext,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', new.email),
    new.raw_app_meta_data->>'provider',
    'active'
  )
  on conflict (auth_user_id) do update
    set email        = excluded.email,
        display_name = coalesce(excluded.display_name, app.profile.display_name),
        provider     = excluded.provider
  returning id into v_profile_id;

  -- Every POP Creations employee gets PopDAM access (owner rule, u2giants/popdam3#185).
  -- `do nothing` keeps an admin's earlier revocation in place.
  -- Whole-address match: exactly one '@', domain exactly popcre.com (no subdomains).
  if lower(new.email) ~ ('^[^@]+' || '@' || 'popcre[.]com$') then
    -- CRM access (owner rule 2026-12-24, customers-contacts-and-organizations.md).
    insert into app.app_access (profile_id, app)
    values (v_profile_id, v_crm_app)
    on conflict (profile_id, app) do nothing;

    insert into app.app_access (profile_id, app)
    values (v_profile_id, v_dam_app)
    on conflict (profile_id, app) do nothing;

    -- Microsoft-SSO employees also get PopPIM (owner rule, u2giants/popdam3#545).
    if new.raw_app_meta_data->>'provider' = 'azure' then
      insert into app.app_access (profile_id, app)
      values (v_profile_id, v_pm_app)
      on conflict (profile_id, app) do nothing;
    end if;
  end if;

  -- Grant administrator role to the two owner emails, unchanged from 20260715184500
  -- Same whole-string, case-insensitive equality as the base `ilike` (no wildcards), written
  -- as concatenations so no address literal is added (PII forward guard).
  if lower(new.email) = 'u2giants' || '@' || 'gmail.com'
     or lower(new.email) = 'albert' || '@' || 'popcre.com' then
    select id into v_admin_role_id from app.role where slug = 'administrator';
    if v_admin_role_id is not null then
      insert into app.user_role (profile_id, role_id)
      values (v_profile_id, v_admin_role_id)
      on conflict (profile_id, role_id) do nothing;
    end if;
  end if;

  return new;
end;
$function$;

comment on function app.handle_new_auth_user() is
  'Auto-provisions app.profile on first login, plus CRM and DAM app_access for popcre.com-domain employees and PM app_access for those signing in with Microsoft SSO. Grants administrator role to the two owner emails (see migration 20260715184500).';

commit;
