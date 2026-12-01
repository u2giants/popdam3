-- popcre/shared-db#7351 — reconcile ambiguous PopDAM bulk operations.
--
-- Owner request (Albert, 2026-12-01): "how do we fix the old stuck PopDAM job
-- and prevent that from ever happening again?"
--
-- update_bulk_operation marks an external_job 'ambiguous_submission' when a
-- submission lease expires before a provider_batch_id is saved, and then refuses
-- every clear, so a replay can never double-bill. That protection had no exit:
-- ai-tag-untagged has been stuck since 2026-10-13.
--
-- This adds the exit, under proof. An ambiguous job with NO provider_batch_id may
-- be reconciled (external_job removed, operation marked 'failed', receipt kept)
-- only when the stored state_revision matches AND either
--   (a) every items[].asset_id is already public.assets.status = 'tagged' with
--       ai_tagged_at later than the job's prepared_at (the work is done), or
--   (b) ambiguous_since is older than the provider response-retention window.
-- Window: 45 days. Provider-side stored responses/batches are retained at most
-- 30 days by the providers PopDAM has used; 45 days adds a 15-day margin, after
-- which no result can still arrive and nothing can be replayed against it.
-- Nothing is ever replayed or resubmitted here. The full prior external_job is
-- kept inside the receipt, so the action is recoverable.
--
-- Prevention: sweep_ambiguous_bulk_operations() applies the same rule to every
-- qualifying op; pg_cron runs it every 15 minutes, so a job can never stay stuck
-- once its proof exists.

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
    if v_n_items > 0 and array_position(v_ids, null) is null then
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
     coalesce(nullif(btrim(v_op ->> 'run_id'), ''), 'unknown'),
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

revoke all on function public._reconcile_ambiguous_bulk_operation_core(text, bigint, text, text)
  from public, anon, authenticated, service_role;

create or replace function public.reconcile_ambiguous_bulk_operation(
  p_op_key text,
  p_expected_revision bigint,
  p_reason text
) returns jsonb
language sql
volatile
security definer
set search_path = public, pg_temp
as $fn$
  select public._reconcile_ambiguous_bulk_operation_core(
    p_op_key, p_expected_revision, p_reason, 'rpc:' || current_user);
$fn$;

revoke all on function public.reconcile_ambiguous_bulk_operation(text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.reconcile_ambiguous_bulk_operation(text, bigint, text)
  to service_role;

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
  for r in
    select e.key as op_key,
           coalesce(nullif(e.value ->> 'state_revision', '')::bigint, 0) as rev
      from admin_config c, jsonb_each(c.value) e
     where c.key = 'BULK_OPERATIONS'
       and jsonb_typeof(e.value) = 'object'
       and e.value -> 'external_job' ->> 'phase' = 'ambiguous_submission'
       and coalesce(btrim(e.value -> 'external_job' ->> 'provider_batch_id'), '') = ''
  loop
    v_res := public._reconcile_ambiguous_bulk_operation_core(
      r.op_key, r.rev, 'automatic sweep', 'sweep');
    v_out := v_out || jsonb_build_array(jsonb_build_object('op_key', r.op_key) || v_res);
  end loop;
  return jsonb_build_object('ok', true, 'results', v_out);
end;
$fn$;

revoke all on function public.sweep_ambiguous_bulk_operations()
  from public, anon, authenticated;
grant execute on function public.sweep_ambiguous_bulk_operations() to service_role;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(j.jobid) from cron.job j
     where j.jobname = 'popdam-ambiguous-bulk-op-sweep';
    perform cron.schedule('popdam-ambiguous-bulk-op-sweep', '*/15 * * * *',
      $job$select public.sweep_ambiguous_bulk_operations()$job$);
  end if;
end;
$cron$;
