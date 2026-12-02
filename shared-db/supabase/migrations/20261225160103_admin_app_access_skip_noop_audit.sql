-- popcre/shared-db#7286 (review finding on #7285).
-- derived-from: 20261225152608
-- Claim issue: popcre/shared-db#7406
--
-- app.admin_set_user_app_access logged an admin_grant/revoke_app_access audit
-- row even when nothing changed (grant of already-active access, revoke of
-- already-revoked access). Re-create it so a no-op call returns the current
-- user JSON without writing app.activity. Signature, grants, advisory lock
-- key (shared on purpose with api.crm_admin_* so every last-admin check on
-- app.user_role/app.app_access is serialized), and all other behavior are
-- unchanged.
--
-- ROLLBACK (forward fix): re-create the function from 20261225152608.

create or replace function app.admin_set_user_app_access(
  p_profile_id uuid,
  p_app app.app_name,
  p_grant boolean
) returns jsonb
language plpgsql
volatile
security definer
set search_path = app, pg_catalog
as $$
declare
  v_actor_profile_id uuid;
  v_target_is_admin boolean;
  v_changed bigint := 0;
begin
  select p.id into v_actor_profile_id
  from app.profile p
  join app.user_role ur on ur.profile_id = p.id and ur.revoked_at is null
  join app.role r on r.id = ur.role_id and r.slug = 'administrator'
  where p.auth_user_id = auth.uid()
    and p.status = 'active'
  limit 1;

  if v_actor_profile_id is null then
    raise exception 'admin: active administrator role required'
      using errcode = 'insufficient_privilege';
  end if;

  if p_profile_id is null or p_app is null or p_grant is null then
    raise exception 'admin: profile_id, app, and grant flag are required'
      using errcode = 'invalid_parameter_value';
  end if;

  if not exists (
    select 1 from app.profile p where p.id = p_profile_id and p.status <> 'deleted'
  ) then
    raise exception 'admin: profile not found'
      using errcode = 'no_data_found';
  end if;

  perform pg_advisory_xact_lock(hashtext('api.crm_admin_access_invariant'));

  if p_grant then
    insert into app.app_access (profile_id, app, granted_by_profile_id, granted_at, revoked_at)
    values (p_profile_id, p_app, v_actor_profile_id, now(), null)
    on conflict (profile_id, app) do update
      set revoked_at = null,
          granted_at = now(),
          granted_by_profile_id = excluded.granted_by_profile_id
      where app.app_access.revoked_at is not null;
    get diagnostics v_changed = row_count;
  else
    if p_app = 'admin'::app.app_name then
      select exists (
        select 1
        from app.user_role ur
        join app.role r on r.id = ur.role_id
        join app.profile p on p.id = ur.profile_id
        where p.id = p_profile_id
          and p.status = 'active'
          and r.slug = 'administrator'
          and ur.revoked_at is null
      ) into v_target_is_admin;

      if v_target_is_admin and not exists (
        select 1
        from app.user_role ur
        join app.role r on r.id = ur.role_id
        join app.profile p on p.id = ur.profile_id
        join app.app_access aa on aa.profile_id = p.id
        where r.slug = 'administrator'
          and ur.revoked_at is null
          and p.status = 'active'
          and p.id <> p_profile_id
          and aa.app = 'admin'::app.app_name
          and aa.revoked_at is null
      ) then
        raise exception 'admin: cannot revoke admin app access from the last active administrator'
          using errcode = 'check_violation';
      end if;
    end if;

    update app.app_access aa
       set revoked_at = now()
     where aa.profile_id = p_profile_id
       and aa.app = p_app
       and aa.revoked_at is null;
    get diagnostics v_changed = row_count;
  end if;

  -- #7286: a grant of already-active access or a revoke of already-revoked
  -- access changes nothing, so it must not write a grant/revoke audit row.
  if v_changed = 0 then
    return (
      select e
      from jsonb_array_elements(app.admin_list_users_access()) e
      where e->>'id' = p_profile_id::text
    );
  end if;

  insert into app.activity (
    target_schema,
    target_table,
    target_id,
    action,
    summary,
    payload,
    actor_profile_id,
    source_system
  ) values (
    'app',
    'app_access',
    p_profile_id,
    case when p_grant then 'admin_grant_app_access' else 'admin_revoke_app_access' end,
    format('%s %s app access', case when p_grant then 'Granted' else 'Revoked' end, p_app::text),
    jsonb_build_object(
      'profile_id', p_profile_id,
      'app', p_app::text,
      'grant', p_grant
    ),
    v_actor_profile_id,
    'admin_portal'
  );

  return (
    select e
    from jsonb_array_elements(app.admin_list_users_access()) e
    where e->>'id' = p_profile_id::text
  );
end;
$$;

comment on function app.admin_set_user_app_access(uuid, app.app_name, boolean) is
  'Admin-only grant/revoke on app.app_access with last-admin lockout protection and app.activity audit logging.';

revoke all on function app.admin_set_user_app_access(uuid, app.app_name, boolean) from public, anon;
grant execute on function app.admin_set_user_app_access(uuid, app.app_name, boolean) to authenticated, service_role;
