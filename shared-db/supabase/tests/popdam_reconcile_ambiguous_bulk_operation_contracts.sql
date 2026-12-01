-- popcre/shared-db#7351, #7353. Every fixture write rolls back.
begin;

do $fixture$
declare
  v_ft text;
begin
  if to_regprocedure('public.reconcile_ambiguous_bulk_operation(text,bigint,text)') is null
     or to_regprocedure('public.sweep_ambiguous_bulk_operations()') is null then
    raise exception 'reconcile/sweep functions missing';
  end if;
  if has_function_privilege('anon', 'public.reconcile_ambiguous_bulk_operation(text,bigint,text)', 'execute')
     or has_function_privilege('authenticated', 'public.reconcile_ambiguous_bulk_operation(text,bigint,text)', 'execute')
     or has_function_privilege('authenticated', 'public.sweep_ambiguous_bulk_operations()', 'execute')
     or has_function_privilege('service_role', 'public._reconcile_ambiguous_bulk_operation_core(text,bigint,text,text)', 'execute')
     or not has_function_privilege('service_role', 'public.reconcile_ambiguous_bulk_operation(text,bigint,text)', 'execute') then
    raise exception 'grants drifted: only service_role may reconcile or sweep';
  end if;

  set local session_replication_role = replica;
  select e.enumlabel into v_ft from pg_enum e
   where e.enumtypid = to_regtype('public.file_type') order by e.enumsortorder limit 1;
  execute format(
    'insert into public.assets (id, filename, relative_path, file_type, quick_hash, modified_at, status, ai_tagged_at)
     values (%L, %L, %L, %L, %L, now(), %L, %L), (%L, %L, %L, %L, %L, now(), %L, %L)',
    '00000000-0000-4000-8000-000000007351', 't.psd', 't/t.psd', v_ft, 'h1', 'tagged', '2026-01-02T00:00:00Z',
    '00000000-0000-4000-8000-000000007352', 'u.psd', 'u/u.psd', v_ft, 'h2', 'tagged', '2025-12-01T00:00:00Z');
  set local session_replication_role = origin;

  insert into public.admin_config (key, value, updated_at)
  values ('BULK_OPERATIONS', '{}'::jsonb, now())
  on conflict (key) do nothing;
  update public.admin_config set value = value || jsonb_build_object(
    'proven', jsonb_build_object('status','interrupted','state_revision',5,'run_id','r1',
      'started_at','2026-01-01T00:00:00Z',
      'external_job', jsonb_build_object('phase','ambiguous_submission',
        'prepared_at','2026-01-01T00:00:00Z','ambiguous_since', now(),
        'items', jsonb_build_array(jsonb_build_object('asset_id','00000000-0000-4000-8000-000000007351')))),
    'unproven', jsonb_build_object('status','interrupted','state_revision',7,'run_id','r2',
      'external_job', jsonb_build_object('phase','ambiguous_submission',
        'prepared_at','2026-01-01T00:00:00Z','ambiguous_since', now(),
        'items', jsonb_build_array(jsonb_build_object('asset_id','00000000-0000-4000-8000-000000007352')))),
    'expired', jsonb_build_object('status','interrupted','state_revision',9,'run_id','r3',
      'external_job', jsonb_build_object('phase','ambiguous_submission',
        'prepared_at', now() - interval '60 days','ambiguous_since', now() - interval '46 days',
        'items', jsonb_build_array(jsonb_build_object('asset_id','00000000-0000-4000-8000-000000007352')))),
    'noid', jsonb_build_object('status','interrupted','state_revision',2,'run_id','r5',
      'external_job', jsonb_build_object('phase','ambiguous_submission',
        'prepared_at','2026-01-01T00:00:00Z','ambiguous_since', now(),
        'items', jsonb_build_array(jsonb_build_object('asset_id','00000000-0000-4000-8000-000000007351'),
                                   jsonb_build_object('status','prepared')))),
    'batched', jsonb_build_object('status','interrupted','state_revision',3,'run_id','r4',
      'external_job', jsonb_build_object('phase','ambiguous_submission','provider_batch_id','b1',
        'ambiguous_since', now() - interval '90 days'))
  ) where key = 'BULK_OPERATIONS';
end;
$fixture$;

set local role service_role;
do $behaviour$
declare
  r jsonb;
  op jsonb;
begin
  r := public.reconcile_ambiguous_bulk_operation('proven', 4, 'test');
  if r ->> 'reason' is distinct from 'revision_mismatch' then raise exception 'stale revision accepted: %', r; end if;

  r := public.reconcile_ambiguous_bulk_operation('unproven', 7, 'test');
  if r ->> 'reason' is distinct from 'not_provable' then raise exception 'unproven cleared: %', r; end if;

  r := public.reconcile_ambiguous_bulk_operation('noid', 2, 'test');
  if r ->> 'reason' is distinct from 'not_provable' then raise exception 'item without asset_id accepted: %', r; end if;

  r := public.reconcile_ambiguous_bulk_operation('batched', 3, 'test');
  if r ->> 'reason' is distinct from 'provider_batch_id_present' then raise exception 'batched cleared: %', r; end if;

  r := public.reconcile_ambiguous_bulk_operation('proven', 5, 'test');
  if r ->> 'ok' is distinct from 'true' or r ->> 'basis' <> 'items_proven_tagged' then
    raise exception 'proven not reconciled: %', r;
  end if;
  select value -> 'proven' into op from public.admin_config where key = 'BULK_OPERATIONS';
  if op ? 'external_job' or op ->> 'status' <> 'failed' or (op ->> 'state_revision')::int <> 6
     or op -> 'reconciled_ambiguous' -> 'prior_external_job' ->> 'phase' <> 'ambiguous_submission' then
    raise exception 'proven op state wrong: %', op;
  end if;
end;
$behaviour$;

-- the sweep reconciles only the expired one
do $sweep$
declare
  v jsonb;
begin
  perform public.sweep_ambiguous_bulk_operations();
  select value into v from public.admin_config where key = 'BULK_OPERATIONS';
  if v -> 'expired' ? 'external_job'
     or v -> 'expired' -> 'reconciled_ambiguous' ->> 'basis' <> 'retention_window_elapsed' then
    raise exception 'sweep missed expired op';
  end if;
  if not (v -> 'unproven' ? 'external_job') or not (v -> 'batched' ? 'external_job') then
    raise exception 'sweep cleared an unprovable op';
  end if;
end;
$sweep$;
reset role;

do $audit$
begin
  if (select count(*) from public.bulk_operation_runs
       where reason_code = 'reconciled_ambiguous' and operation in ('proven','expired')
         and run_id like '%:reconciled-ambiguous:%') <> 2 then
    raise exception 'audit rows missing';
  end if;
end;
$audit$;

rollback;
