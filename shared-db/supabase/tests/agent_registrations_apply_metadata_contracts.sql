-- shared-db#8203: public.agent_registrations_apply_metadata changes only the named keys,
-- survives a concurrent caller, answers null for a missing agent and is service_role-only.
-- Part 1 is rolled back. Part 2 needs a committed row and a second session, and deletes its row.

begin;

do $$
declare
  a uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  t0 timestamptz := '2026-01-01T00:00:00Z';
  t1 timestamptz := '2026-01-02T00:00:00Z';
  v jsonb;
  v_state text;
  v_role text;
begin
  insert into public.agent_registrations (id, agent_name, agent_key_hash, last_heartbeat, metadata) values
    (a, 'zz-8203-' || a, 'synthetic-nonfunctional-hash-' || a, t0,
     '{"scan_roots":["/r"],"health":{"healthy":true,"old":1},"force_restart":false,"update_requested_by":"x"}'),
    (other, 'zz-8203-' || other, 'synthetic-nonfunctional-hash-' || other, t0, '{"force_stop":true}');

  -- Named keys change (objects are replaced, not merged), a removed key goes, the rest stay.
  v := public.agent_registrations_apply_metadata(a, '{"health":{"healthy":false},"force_restart":true}', array['update_requested_by', 'never_there']);
  if v <> '{"scan_roots":["/r"],"health":{"healthy":false},"force_restart":true}'::jsonb then
    raise exception 'named keys wrong: %', v;
  end if;
  if (select metadata from public.agent_registrations where id = a) <> v then
    raise exception 'stored record does not match the returned record';
  end if;
  if (select last_heartbeat from public.agent_registrations where id = a) <> t0 then
    raise exception 'heartbeat time changed without being given';
  end if;

  -- The heartbeat time is written only when given; null lists mean nothing.
  if public.agent_registrations_apply_metadata(a, null, null, t1) <> v then
    raise exception 'null arguments changed the record';
  end if;
  if (select last_heartbeat from public.agent_registrations where id = a) <> t1 then
    raise exception 'heartbeat time was not written';
  end if;

  -- A key in both lists is set. JSON null is stored as given.
  v := public.agent_registrations_apply_metadata(a, '{"force_restart":false,"last_error":null}', array['force_restart']);
  if v->'force_restart' is distinct from 'false'::jsonb or v->'last_error' is distinct from 'null'::jsonb then
    raise exception 'set did not win over unset, or JSON null was lost: %', v;
  end if;

  -- A missing agent answers null and creates nothing; another agent is untouched.
  if public.agent_registrations_apply_metadata('00000000-0000-4000-8000-000000008203', '{"x":1}') is not null
     or exists (select 1 from public.agent_registrations where id = '00000000-0000-4000-8000-000000008203') then
    raise exception 'missing agent did not answer null, or was created';
  end if;
  if (select metadata from public.agent_registrations where id = other) <> '{"force_stop":true}'::jsonb then
    raise exception 'another agent was changed';
  end if;

  -- Refusals leave the record as it was.
  begin
    perform public.agent_registrations_apply_metadata(null, '{}');
    raise exception 'null agent id was accepted';
  exception when raise_exception then
    if position('p_agent_id is required' in sqlerrm) = 0 then raise; end if;
  end;
  begin
    perform public.agent_registrations_apply_metadata(other, '[1]');
    raise exception 'non-object p_set was accepted';
  exception when raise_exception then
    if position('p_set must be a JSON object' in sqlerrm) = 0 then raise; end if;
  end;
  update public.agent_registrations set metadata = '[1,2]' where id = other;
  begin
    perform public.agent_registrations_apply_metadata(other, '{"x":1}');
    raise exception 'non-object stored record was accepted';
  exception when raise_exception then
    if position('is not a JSON object' in sqlerrm) = 0 then raise; end if;
  end;
  if (select metadata from public.agent_registrations where id = other) <> '[1,2]'::jsonb then
    raise exception 'refused stored record was changed';
  end if;

  -- agent metadata function refuses ordinary roles; the service role can use it.
  foreach v_role in array array['anon', 'authenticated'] loop
    v_state := null;
    begin
      execute format('set local role %I', v_role);
      perform public.agent_registrations_apply_metadata(a, '{"x":1}');
    exception when insufficient_privilege then v_state := sqlstate;
    end;
    reset role;
    if v_state is distinct from '42501' then
      raise exception '% can execute agent_registrations_apply_metadata', v_role;
    end if;
  end loop;
  set local role service_role;
  v := public.agent_registrations_apply_metadata(a, '{"service":true}');
  reset role;
  if v->'service' is distinct from 'true'::jsonb then
    raise exception 'service_role could not change the record: %', v;
  end if;
end $$;

rollback;

-- Part 2. Another session sets a command and holds its transaction open. This session changes a
-- different key while that is uncommitted; it must wait, then keep both changes. dblink cannot
-- open the second session here (trust authentication), so it is a background psql.
\! psql -v ON_ERROR_STOP=1 -q --no-psqlrc -c "insert into public.agent_registrations (id, agent_name, agent_key_hash, metadata) values ('82030000-0000-4000-8000-000000000001', 'zz-8203-race', 'synthetic-nonfunctional-hash-race', '{\"scan_roots\":[\"/r\"]}')"
\! (psql -v ON_ERROR_STOP=1 -q --no-psqlrc -c "begin; select public.agent_registrations_apply_metadata('82030000-0000-4000-8000-000000000001', '{\"force_restart\":true}'); select pg_sleep(4); commit;" > /dev/null 2>&1) &

do $$
declare
  a uuid := '82030000-0000-4000-8000-000000000001';
  v jsonb;
  t timestamptz;
begin
  perform pg_sleep(1.5);
  if (select metadata from public.agent_registrations where id = a) is distinct from '{"scan_roots":["/r"]}'::jsonb then
    raise exception 'the race was not set up: the other session already committed, or the row is missing';
  end if;
  t := clock_timestamp();
  v := public.agent_registrations_apply_metadata(a, '{"health":{"healthy":true}}');
  if clock_timestamp() - t < interval '1 second' then
    raise exception 'the second caller did not wait for the first; the race was not exercised';
  end if;
  if v <> '{"scan_roots":["/r"],"force_restart":true,"health":{"healthy":true}}'::jsonb then
    raise exception 'a concurrent change was lost: %', v;
  end if;
end $$;

delete from public.agent_registrations where id = '82030000-0000-4000-8000-000000000001';
