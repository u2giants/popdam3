-- =====================================================================================
-- PopDAM: change named keys of public.agent_registrations.metadata without replacing it.
-- Work issue popcre/shared-db#8203. App issue u2giants/popdam3#2053.
-- derived-from: none
--
-- Every writer in the PopDAM edge functions reads the whole record, changes a few keys and
-- writes the whole record back. Two writers close together lose one change (for example an
-- administrator's restart command). This function changes only the named top-level keys
-- under the row lock, so callers that own different keys never undo each other.
--
--   p_set:          JSON object; each member replaces the top-level key of the same name.
--   p_unset:        top-level keys to remove. A key in both lists is set.
--   p_heartbeat_at: when given, also becomes last_heartbeat.
--   SQL NULL for p_set or p_unset means "nothing". A p_set that is not a JSON object, or a
--   stored record that is not one, is refused and nothing changes.
-- Returns the new record, or SQL NULL when the agent does not exist.
--
-- Additive only: one new function. SECURITY INVOKER (callers keep their own RLS), empty
-- search_path, EXECUTE revoked from PUBLIC/anon/authenticated and granted to service_role.
-- =====================================================================================

do $$
begin
  if to_regprocedure('public.agent_registrations_apply_metadata(uuid,jsonb,text[],timestamptz)') is not null then
    raise exception 'preflight: public.agent_registrations_apply_metadata already exists';
  end if;
  if (select format_type(a.atttypid, a.atttypmod) from pg_attribute a
      where a.attrelid = to_regclass('public.agent_registrations') and a.attname = 'metadata' and not a.attisdropped)
     is distinct from 'jsonb' then
    raise exception 'preflight: public.agent_registrations.metadata is missing or not jsonb';
  end if;
  if (select format_type(a.atttypid, a.atttypmod) from pg_attribute a
      where a.attrelid = to_regclass('public.agent_registrations') and a.attname = 'last_heartbeat' and not a.attisdropped)
     is distinct from 'timestamp with time zone' then
    raise exception 'preflight: public.agent_registrations.last_heartbeat is missing or not timestamptz';
  end if;
end $$;

create function public.agent_registrations_apply_metadata(
  p_agent_id uuid,
  p_set jsonb default '{}'::jsonb,
  p_unset text[] default '{}'::text[],
  p_heartbeat_at timestamptz default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_metadata jsonb;
begin
  if p_agent_id is null then
    raise exception 'agent_registrations_apply_metadata: p_agent_id is required';
  end if;
  p_set := coalesce(p_set, '{}'::jsonb);
  p_unset := coalesce(p_unset, '{}'::text[]);
  if jsonb_typeof(p_set) <> 'object' then
    raise exception 'agent_registrations_apply_metadata: p_set must be a JSON object';
  end if;

  -- The lock makes a second caller wait here and then read what the first one wrote.
  select coalesce(ar.metadata, '{}'::jsonb) into v_metadata
  from public.agent_registrations ar
  where ar.id = p_agent_id
  for update;

  if not found then
    return null;
  end if;
  if jsonb_typeof(v_metadata) <> 'object' then
    raise exception 'agent_registrations_apply_metadata: stored metadata for % is not a JSON object', p_agent_id;
  end if;

  v_metadata := (v_metadata - p_unset) || p_set;

  update public.agent_registrations ar
  set metadata = v_metadata,
      last_heartbeat = coalesce(p_heartbeat_at, ar.last_heartbeat)
  where ar.id = p_agent_id;

  return v_metadata;
end;
$$;

comment on function public.agent_registrations_apply_metadata(uuid, jsonb, text[], timestamptz) is
  'Atomically set and remove named top-level keys of an agent_registrations metadata record; returns the new record, or null when the agent does not exist. Service-role only. shared-db#8203, u2giants/popdam3#2053.';

revoke all on function public.agent_registrations_apply_metadata(uuid, jsonb, text[], timestamptz) from public;
revoke all on function public.agent_registrations_apply_metadata(uuid, jsonb, text[], timestamptz) from anon, authenticated;
grant execute on function public.agent_registrations_apply_metadata(uuid, jsonb, text[], timestamptz) to service_role;
