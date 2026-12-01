-- derived-from: 20261225154011
-- popcre/shared-db#7351, review finding #7353 — fix-forward of 20261225154011.
-- 1. Take pg_advisory_xact_lock(hashtext('BULK_OPERATIONS')) before the state-row
--    lock, the lock order every other BULK_OPERATIONS writer uses (no deadlock with
--    queue_nightly_rebuild_style_groups or guarded writers).
-- 2. Items missing an asset_id or holding a non-uuid one now refuse proof (a).
-- 3. The audit row uses run_id '<run_id>:reconciled-ambiguous:<rev>' so the
--    unique (operation, run_id) index never collides with the original run row.
-- 4. The sweep isolates each operation; one failure no longer aborts the others.
-- Proof (a) stays "tagged after prepared_at": a tag from an earlier run predates
-- prepared_at and does not count. The 45-day path stays: an ambiguous job has no
-- provider_batch_id, so PopDAM has no handle to poll or match a late result; the
-- worker never resumes an ambiguous job; age only removes a permanent block.

create or replace function public._reconcile_ambiguous_bulk_operation_core(
  p_op_key text,
  p_expected_revision bigint,
  p_reason text,
  p_actor text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  c_window constant interval := interval '45 days';
  v_all      jsonb;
  v_op       jsonb;
  v_job      jsonb;
  v_rev      bigint;
  v_prepared timestamptz;
  v_since    timestamptz;
  v_ids      uuid[];
  v_n_items  int;
  v_n_proven int;
  v_basis    text;
  v_now      timestamptz := now();
  v_new      jsonb;
  v_msg      text;
begin
  if coalesce(btrim(p_op_key), '') = '' or p_expected_revision is null
     or coalesce(btrim(p_reason), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'missing_argument');
  end if;

  -- Same lock order as every other BULK_OPERATIONS writer: advisory, then row.
  perform pg_advisory_xact_lock(hashtext('BULK_OPERATIONS'));
  select value into v_all from admin_config where key = 'BULK_OPERATIONS' for update;
  v_op := v_all -> p_op_key;
  if v_op is null or jsonb_typeof(v_op) <> 'object' then
    return jsonb_build_object('ok', false, 'reason', 'operation_not_found');
  end if;

  v_job := v_op -> 'external_job';
  if v_job is null or jsonb_typeof(v_job) <> 'object'
     or v_job ->> 'phase' is distinct from 'ambiguous_submission' then
    return jsonb_build_object('ok', false, 'reason', 'not_ambiguous_submission');
  end if;
  if coalesce(btrim(v_job ->> 'provider_batch_id'), '') <> '' then
    return jsonb_build_object('ok', false, 'reason', 'provider_batch_id_present');
  end if;

  v_rev := coalesce(nullif(v_op ->> 'state_revision', '')::bigint, 0);
  if v_rev <> p_expected_revision then
    return jsonb_build_object('ok', false, 'reason', 'revision_mismatch',
                              'state_revision', v_rev);
  end if;

  begin
    v_prepared := nullif(v_job ->> 'prepared_at', '')::timestamptz;
  exception when others then v_prepared := null;
  end;
  begin
    v_since := nullif(v_job ->> 'ambiguous_since', '')::timestamptz;
  exception when others then v_since := null;
  end;

  -- (a) every item proven tagged after preparation
  if jsonb_typeof(v_job -> 'items') = 'array' and v_prepared is not null then
    select count(*),
           array_agg(case when (i ->> 'asset_id') ~* '^[0-9a-f-]{36}$'
                          then (i ->> 'asset_id')::uuid end)
      into v_n_items, v_ids
      from jsonb_array_elements(v_job -> 'items') i;
    if v_n_items > 0 and not exists (select 1 from unnest(v_ids) x where x is null) then
      select count(*) into v_n_proven
        from public.assets a
       where a.id = any(v_ids)
         and a.status = 'tagged'
         and a.ai_tagged_at > v_prepared;
      if v_n_proven = (select count(distinct x) from unnest(v_ids) x) then
        v_basis := 'items_proven_tagged';
      end if;
    end if;
  end if;

  -- (b) provider retention window elapsed
  if v_basis is null and v_since is not null and v_since < v_now - c_window then
    v_basis := 'retention_window_elapsed';
  end if;

  if v_basis is null then
    return jsonb_build_object('ok', false, 'reason', 'not_provable',
                              'state_revision', v_rev);
  end if;

  v_msg := format('Ambiguous submission reconciled (%s): %s', v_basis, p_reason);
  v_new := (v_op - 'external_job' - 'interruption_reason_code')
           || jsonb_build_object(
                'status', 'failed',
                'error', v_msg,
                'state_revision', v_rev + 1,
                'updated_at', v_now,
                'reconciled_ambiguous', jsonb_build_object(
                  'reconciled_at', v_now,
                  'basis', v_basis,
                  'reason', p_reason,
                  'actor', p_actor,
                  'retention_window_days', 45,
                  'prior_status', v_op -> 'status',
                  'prior_state_revision', v_rev,
                  'prior_external_job', v_job));

  update admin_config
     set value = jsonb_set(value, array[p_op_key], v_new),
         updated_at = v_now
   where key = 'BULK_OPERATIONS';

  insert into public.bulk_operation_runs
    (operation, run_id, status, stage, error, reason_code, progress,
     started_at, ended_at, source_status)
  values
    (p_op_key,
     coalesce(nullif(btrim(v_op ->> 'run_id'), ''), 'unknown')
       || ':reconciled-ambiguous:' || (v_rev + 1)::text,
     'failed', 'reconciled_ambiguous', v_msg, 'reconciled_ambiguous',
     case when jsonb_typeof(v_op -> 'progress') = 'object' then v_op -> 'progress'
          else '{}'::jsonb end,
     least(v_now, coalesce(nullif(v_op ->> 'started_at', '')::timestamptz, v_now)),
     v_now,
     nullif(btrim(v_op ->> 'status'), ''));

  return jsonb_build_object('ok', true, 'basis', v_basis,
                            'state_revision', v_rev + 1, 'status', 'failed');
end;
$fn$;

create or replace function public.sweep_ambiguous_bulk_operations()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  r record;
  v_out jsonb := '[]'::jsonb;
  v_res jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('BULK_OPERATIONS'));
  for r in
    select e.key as op_key,
           coalesce(nullif(e.value ->> 'state_revision', '')::bigint, 0) as rev
      from admin_config c, jsonb_each(c.value) e
     where c.key = 'BULK_OPERATIONS'
       and jsonb_typeof(e.value) = 'object'
       and e.value -> 'external_job' ->> 'phase' = 'ambiguous_submission'
       and coalesce(btrim(e.value -> 'external_job' ->> 'provider_batch_id'), '') = ''
  loop
    begin
      v_res := public._reconcile_ambiguous_bulk_operation_core(
        r.op_key, r.rev, 'automatic sweep', 'sweep');
    exception when others then
      v_res := jsonb_build_object('ok', false, 'reason', 'error', 'detail', sqlerrm);
    end;
    v_out := v_out || jsonb_build_array(jsonb_build_object('op_key', r.op_key) || v_res);
  end loop;
  return jsonb_build_object('ok', true, 'results', v_out);
end;
$fn$;

revoke all on function public._reconcile_ambiguous_bulk_operation_core(text, bigint, text, text)
  from public, anon, authenticated, service_role;
revoke all on function public.sweep_ambiguous_bulk_operations()
  from public, anon, authenticated;
grant execute on function public.sweep_ambiguous_bulk_operations() to service_role;
