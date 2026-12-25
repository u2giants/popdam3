-- derived-from: 20261226165916
--
-- u2giants/popdam3#2107, review finding #8409. Two corrections to the list of
-- requests to the PopDAM agents. Nothing calls these functions yet.
--   1. renew_agent_request and finish_agent_request take the try number that
--      claim_agent_requests gave out. A late message from an agent's earlier try
--      then cannot renew or end its newer one. Null skips this check, for
--      installed agents that do not send the number.
--   2. enqueue_agent_request refuses a named agent that does not exist or cannot
--      take the kind. Such a request would wait for ever and hold up its kind.
--      It also saves the named agent's type, which p_only_if_named looks at.
-- Rollback: a new migration that restores the three earlier definitions.

begin;
set local lock_timeout = '5s';

create or replace function public.enqueue_agent_request(
  p_kind              text,
  p_payload           jsonb default '{}'::jsonb,
  p_target_agent_type text default null,
  p_target_agent_id   uuid default null,
  p_requested_by      uuid default null
) returns table (request_id uuid, created boolean)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_kind public.agent_request_kinds%rowtype;
  v_type text;
  v_id   uuid;
begin
  select * into v_kind from public.agent_request_kinds k where k.kind = p_kind;
  if not found then
    raise exception 'unknown agent request kind' using errcode = '22023';
  end if;
  if p_target_agent_type is not null and not (p_target_agent_type = any (v_kind.agent_types)) then
    raise exception 'this agent type cannot take % requests', v_kind.kind using errcode = '22023';
  end if;
  if p_target_agent_id is not null then
    select a.agent_type into v_type from public.agent_registrations a where a.id = p_target_agent_id;
    if v_type is null or not (v_type = any (v_kind.agent_types))
       or v_type <> coalesce(p_target_agent_type, v_type) then
      raise exception 'the named agent cannot take % requests', v_kind.kind using errcode = '22023';
    end if;
  end if;

  -- The open request can finish between the statements, so look again.
  for v_attempt in 1..5 loop
    insert into public.agent_requests as r
      (kind, payload, target_agent_type, target_agent_id, single_open, max_tries, lease_seconds, requested_by)
    values
      (v_kind.kind, coalesce(p_payload, '{}'::jsonb), coalesce(p_target_agent_type, v_type), p_target_agent_id,
       v_kind.single_open, v_kind.max_tries, v_kind.lease_seconds, p_requested_by)
    on conflict (kind) where single_open and status in ('waiting', 'taken') do nothing
    returning r.id into v_id;
    if v_id is not null then
      return query select v_id, true;
      return;
    end if;

    -- An agent that never came back must not block a new request.
    update public.agent_requests r
       set status = 'failed', finished_at = clock_timestamp(), updated_at = clock_timestamp(),
           error = format('The agent stopped before finishing, %s of %s tries.', r.tries, r.max_tries)
     where r.kind = v_kind.kind and r.status = 'taken'
       and r.lease_ends_at <= clock_timestamp() and r.tries >= r.max_tries;
    if found then
      continue;
    end if;

    select r.id into v_id from public.agent_requests r
     where r.kind = v_kind.kind and r.single_open and r.status in ('waiting', 'taken');
    if v_id is not null then
      return query select v_id, false;
      return;
    end if;
  end loop;
  raise exception 'the open % request kept changing; try again', v_kind.kind using errcode = '40001';
end;
$function$;

-- A new argument is a new function: the old one goes, so that calls stay unambiguous.
drop function public.renew_agent_request(uuid, uuid, jsonb);
create function public.renew_agent_request(
  p_request_id uuid,
  p_agent_id   uuid,
  p_progress   jsonb default null,
  p_try        integer default null
) returns boolean
language plpgsql security definer set search_path = ''
as $function$
begin
  update public.agent_requests r
     set progress = coalesce(p_progress, r.progress), updated_at = clock_timestamp(),
         lease_ends_at = clock_timestamp() + make_interval(secs => r.lease_seconds)
   where r.id = p_request_id and r.status = 'taken' and r.taken_by = p_agent_id
     and r.tries = coalesce(p_try, r.tries);
  return found;
end;
$function$;

drop function public.finish_agent_request(uuid, uuid, text, jsonb, text);
create function public.finish_agent_request(
  p_request_id uuid,
  p_agent_id   uuid,
  p_status     text,
  p_result     jsonb default null,
  p_error      text default null,
  p_try        integer default null
) returns text
language plpgsql security definer set search_path = ''
as $function$
begin
  if p_status is null or p_status not in ('done', 'failed') then
    raise exception 'an agent request ends as done or failed' using errcode = '22023';
  end if;
  update public.agent_requests r
     set status = p_status, result = p_result, error = p_error,
         finished_at = clock_timestamp(), updated_at = clock_timestamp()
   where r.id = p_request_id and r.status = 'taken' and r.taken_by = p_agent_id
     and r.tries = coalesce(p_try, r.tries);
  if found then
    return 'finished';
  end if;
  if exists (select 1 from public.agent_requests r
              where r.id = p_request_id and r.taken_by = p_agent_id and r.status in ('done', 'failed')
                and r.tries = coalesce(p_try, r.tries)) then
    return 'already';
  end if;
  return 'refused';
end;
$function$;

revoke all on function public.renew_agent_request(uuid, uuid, jsonb, integer) from public, anon, authenticated;
revoke all on function public.finish_agent_request(uuid, uuid, text, jsonb, text, integer) from public, anon, authenticated;
grant execute on function public.renew_agent_request(uuid, uuid, jsonb, integer) to service_role;
grant execute on function public.finish_agent_request(uuid, uuid, text, jsonb, text, integer) to service_role;

commit;
