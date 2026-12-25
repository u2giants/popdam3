-- derived-from: none
--
-- u2giants/popdam3#2107: one safe list of requests to the PopDAM agents.
--
-- Until now each kind of request was one admin_config row, so a new request
-- replaced a waiting one and an agent that stopped left it open for ever. Here
-- every request keeps its own row. An agent takes it under a lease of at most
-- 10 minutes. When the lease runs out the request is offered again until its try
-- limit, and is then marked failed with a reason.
--
-- Rows change only through the functions below, and only the service role (the
-- PopDAM server functions) may run them. Agents name no type of their own: it is
-- read from agent_registrations. Additive only; nothing uses these objects yet.
-- Rollback: a new migration that drops the five functions and the two tables.

begin;
set local lock_timeout = '5s';

create table public.agent_request_kinds (
  kind          text primary key check (kind ~ '^[A-Z][A-Z0-9_]*$'),
  agent_types   text[] not null check (cardinality(agent_types) > 0),
  -- A second request returns the open one instead of adding another.
  single_open   boolean not null default false,
  lease_seconds integer not null default 600 check (lease_seconds between 30 and 600),
  max_tries     integer not null default 3 check (max_tries between 1 and 10)
);

comment on table public.agent_request_kinds is
  'The kinds of request PopDAM may send to an agent, and the rules of each (popdam3#2107).';

-- One try only where a repeat could do harm: a restore writes a file, and an
-- update restarts the agent.
insert into public.agent_request_kinds (kind, agent_types, single_open, max_tries) values
  ('PDF_TEXT_SAMPLE',      '{bridge,windows-render}', false, 3),
  ('COMPAT_AUDIT',         '{windows-render}',        true,  3),
  ('COMPAT_AUDIT_PREVIEW', '{windows-render}',        true,  3),
  ('HYGIENE_SCAN',         '{windows-render}',        true,  3),
  ('TIFF_SCAN',            '{windows-render}',        true,  3),
  ('TIFF_REINSPECT',       '{windows-render}',        true,  3),
  ('AI_SENTINEL_SCAN',     '{bridge}',                true,  3),
  ('BLANK_THUMB_CLEANUP',  '{bridge}',                true,  3),
  ('SIBLING_SCAN',         '{bridge}',                false, 3),
  ('PATH_TEST',            '{bridge}',                false, 3),
  ('DIR_BROWSE',           '{bridge}',                false, 3),
  ('SNAPSHOT_VERSIONS',    '{bridge}',                false, 3),
  ('SNAPSHOT_RESTORE',     '{bridge}',                false, 1),
  ('STYLE_GUIDE_CRAWL',    '{bridge}',                true,  3),
  ('SCAN',                 '{bridge}',                true,  3),
  ('AGENT_UPDATE',         '{bridge}',                true,  1);

create table public.agent_requests (
  id                uuid primary key default gen_random_uuid(),
  kind              text not null references public.agent_request_kinds (kind),
  payload           jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  -- Null means any agent the kind allows.
  target_agent_type text,
  target_agent_id   uuid,
  status            text not null default 'waiting'
                    check (status in ('waiting', 'taken', 'done', 'failed', 'cancelled')),
  single_open       boolean not null,
  tries             integer not null default 0,
  max_tries         integer not null,
  lease_seconds     integer not null check (lease_seconds between 30 and 600),
  lease_ends_at     timestamptz,
  taken_by          uuid,
  taken_at          timestamptz,
  progress          jsonb,
  result            jsonb,
  error             text,
  requested_by      uuid,
  created_at        timestamptz not null default clock_timestamp(),
  updated_at        timestamptz not null default clock_timestamp(),
  finished_at       timestamptz,
  constraint agent_requests_taken_has_holder
    check (status <> 'taken' or (taken_by is not null and lease_ends_at is not null)),
  constraint agent_requests_finished_has_time
    check ((status in ('done', 'failed', 'cancelled')) = (finished_at is not null))
);

comment on table public.agent_requests is
  'Requests to the PopDAM agents, one row each (popdam3#2107). Changed only by enqueue_agent_request, '
  'claim_agent_requests, renew_agent_request, finish_agent_request and cancel_agent_request.';

create index agent_requests_open on public.agent_requests (kind, created_at)
  where status in ('waiting', 'taken');
create unique index agent_requests_one_open on public.agent_requests (kind)
  where single_open and status in ('waiting', 'taken');
-- The newest request of a kind, for the screens.
create index agent_requests_newest on public.agent_requests (kind, created_at desc);

alter table public.agent_request_kinds enable row level security;
alter table public.agent_requests enable row level security;
revoke all on public.agent_request_kinds, public.agent_requests
  from public, anon, authenticated, service_role;
grant select on public.agent_request_kinds, public.agent_requests to service_role;

-- Adds a request. For a kind with one open request at a time it returns the open
-- one, with created = false, and changes nothing.
create function public.enqueue_agent_request(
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
  v_id   uuid;
begin
  select * into v_kind from public.agent_request_kinds k where k.kind = p_kind;
  if not found then
    raise exception 'unknown agent request kind' using errcode = '22023';
  end if;
  if p_target_agent_type is not null and not (p_target_agent_type = any (v_kind.agent_types)) then
    raise exception 'this agent type cannot take % requests', v_kind.kind using errcode = '22023';
  end if;

  -- The open request can finish between the statements, so look again.
  for v_attempt in 1..5 loop
    insert into public.agent_requests as r
      (kind, payload, target_agent_type, target_agent_id, single_open, max_tries, lease_seconds, requested_by)
    values
      (v_kind.kind, coalesce(p_payload, '{}'::jsonb), p_target_agent_type, p_target_agent_id,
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

-- Gives an agent at most one request of each kind it asks for: the oldest one
-- that waits or whose lease ran out. An agent that holds an unexpired request of
-- a kind gets no second one, so requests of a kind follow each other.
-- p_only_if_named lists kinds the agent may take only when the request names its
-- agent type, for work that now belongs to the other type of agent.
create function public.claim_agent_requests(
  p_agent_id      uuid,
  p_kinds         text[],
  p_only_if_named text[] default '{}'::text[]
) returns table (request_id uuid, kind text, payload jsonb, tries integer, lease_ends_at timestamptz)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_type text;
  v_kind text;
  v_id   uuid;
begin
  select a.agent_type into v_type from public.agent_registrations a where a.id = p_agent_id;
  if v_type is null then
    raise exception 'unknown agent' using errcode = '22023';
  end if;

  -- Report requests that used up their tries, whoever held them.
  update public.agent_requests r
     set status = 'failed', finished_at = clock_timestamp(), updated_at = clock_timestamp(),
         error = format('The agent stopped before finishing, %s of %s tries.', r.tries, r.max_tries)
   where r.id in (
     select x.id from public.agent_requests x
      where x.status = 'taken' and x.lease_ends_at <= clock_timestamp() and x.tries >= x.max_tries
      for update skip locked);

  -- Nothing to take is the normal case: stop before any lock.
  if not exists (select 1 from public.agent_requests r
                  where r.kind = any (p_kinds) and r.status in ('waiting', 'taken')
                    and (r.status = 'waiting' or r.lease_ends_at <= clock_timestamp())) then
    return;
  end if;

  -- Two check-ins of one agent must not each take a request of the same kind.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('agent_requests:' || p_agent_id::text, 0));

  for v_kind in
    select k.kind from public.agent_request_kinds k
     where k.kind = any (p_kinds) and v_type = any (k.agent_types)
     order by k.kind
  loop
    if exists (select 1 from public.agent_requests r
                where r.kind = v_kind and r.status = 'taken' and r.taken_by = p_agent_id
                  and r.lease_ends_at > clock_timestamp()) then
      continue;
    end if;

    select r.id into v_id from public.agent_requests r
     where r.kind = v_kind
       and (r.status = 'waiting'
            or (r.status = 'taken' and r.lease_ends_at <= clock_timestamp() and r.tries < r.max_tries))
       and (r.target_agent_id is null or r.target_agent_id = p_agent_id)
       and (r.target_agent_type = v_type
            or (r.target_agent_type is null and not (v_kind = any (coalesce(p_only_if_named, '{}'::text[])))))
     order by r.created_at, r.id
     limit 1
     for update skip locked;
    if v_id is null then
      continue;
    end if;

    return query
      update public.agent_requests r
         set status = 'taken', taken_by = p_agent_id, taken_at = clock_timestamp(),
             tries = r.tries + 1, progress = null, updated_at = clock_timestamp(),
             lease_ends_at = clock_timestamp() + make_interval(secs => r.lease_seconds)
       where r.id = v_id
      returning r.id, r.kind, r.payload, r.tries, r.lease_ends_at;
  end loop;
end;
$function$;

-- Records progress and starts the lease again. False: the agent no longer holds
-- the request (finished, cancelled or taken by another), and nothing changed.
create function public.renew_agent_request(
  p_request_id uuid,
  p_agent_id   uuid,
  p_progress   jsonb default null
) returns boolean
language plpgsql security definer set search_path = ''
as $function$
begin
  update public.agent_requests r
     set progress = coalesce(p_progress, r.progress), updated_at = clock_timestamp(),
         lease_ends_at = clock_timestamp() + make_interval(secs => r.lease_seconds)
   where r.id = p_request_id and r.status = 'taken' and r.taken_by = p_agent_id;
  return found;
end;
$function$;

-- Ends a request. 'finished': saved now. 'already': the same agent ended it
-- before, and nothing changed. 'refused': the agent does not hold it.
-- Work reported after the lease ran out still counts if nobody else took it.
create function public.finish_agent_request(
  p_request_id uuid,
  p_agent_id   uuid,
  p_status     text,
  p_result     jsonb default null,
  p_error      text default null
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
   where r.id = p_request_id and r.status = 'taken' and r.taken_by = p_agent_id;
  if found then
    return 'finished';
  end if;
  if exists (select 1 from public.agent_requests r
              where r.id = p_request_id and r.taken_by = p_agent_id and r.status in ('done', 'failed')) then
    return 'already';
  end if;
  return 'refused';
end;
$function$;

-- Cancels a waiting or taken request. False: it had already ended.
create function public.cancel_agent_request(
  p_request_id uuid,
  p_reason     text default null
) returns boolean
language plpgsql security definer set search_path = ''
as $function$
begin
  update public.agent_requests r
     set status = 'cancelled', error = p_reason,
         finished_at = clock_timestamp(), updated_at = clock_timestamp()
   where r.id = p_request_id and r.status in ('waiting', 'taken');
  return found;
end;
$function$;

revoke all on function public.enqueue_agent_request(text, jsonb, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.claim_agent_requests(uuid, text[], text[]) from public, anon, authenticated;
revoke all on function public.renew_agent_request(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.finish_agent_request(uuid, uuid, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.cancel_agent_request(uuid, text) from public, anon, authenticated;
grant execute on function public.enqueue_agent_request(text, jsonb, text, uuid, uuid) to service_role;
grant execute on function public.claim_agent_requests(uuid, text[], text[]) to service_role;
grant execute on function public.renew_agent_request(uuid, uuid, jsonb) to service_role;
grant execute on function public.finish_agent_request(uuid, uuid, text, jsonb, text) to service_role;
grant execute on function public.cancel_agent_request(uuid, text) to service_role;

commit;
