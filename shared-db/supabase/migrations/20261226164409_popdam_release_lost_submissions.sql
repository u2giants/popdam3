-- u2giants/popdam3#2091. Owner ruling (Albert Hazan, 2026-12-24): "why would it not tag
-- new files because of a fear of double-tagging old ones? that behavior has to stop."
--
-- A submission whose outcome is unknown no longer holds its operation until the files are
-- proven tagged or 45 days pass. The receipt is released at once and the operation carries
-- on: the same page is sent once more, and a page lost twice is skipped for this run. A
-- small duplicate provider charge is accepted. A late answer can never be applied, because
-- the released receipt (the only link from an answer to its files) is gone.
--
-- The same function releases any other provider job left on an operation that stopped
-- (interrupted/failed) and has not moved for 30 minutes. Those stay stopped; only the
-- receipt that blocked a restart goes. A user Stop is never touched.
--
-- Signatures, grants and the 15-minute sweep schedule are unchanged.
--
-- derived-from: 20261225154111

create or replace function public._reconcile_ambiguous_bulk_operation_core(
  p_op_key text, p_expected_revision bigint, p_reason text, p_actor text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  c_stopped_hold constant interval := interval '30 minutes';
  v_op       jsonb;
  v_job      jsonb;
  v_rev      bigint;
  v_status   text;
  v_page     jsonb;
  v_next     jsonb;
  v_lost     boolean;
  v_running  boolean;
  v_last     boolean;
  v_proven   boolean := false;
  v_skip     boolean;
  v_losses   int;
  v_n_items  int := 0;
  v_ids      uuid[];
  v_prepared timestamptz;
  v_updated  timestamptz;
  v_now      timestamptz := now();
  v_basis    text;
  v_to       text;
  v_new      jsonb;
  v_msg      text;
begin
  if coalesce(btrim(p_op_key), '') = '' or p_expected_revision is null
     or coalesce(btrim(p_reason), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'missing_argument');
  end if;

  -- Same lock order as every other BULK_OPERATIONS writer: advisory, then row.
  perform pg_advisory_xact_lock(hashtext('BULK_OPERATIONS'));
  select value -> p_op_key into v_op from admin_config where key = 'BULK_OPERATIONS' for update;
  if v_op is null or jsonb_typeof(v_op) <> 'object' then
    return jsonb_build_object('ok', false, 'reason', 'operation_not_found');
  end if;
  v_job := v_op -> 'external_job';
  if v_job is null or jsonb_typeof(v_job) <> 'object' then
    return jsonb_build_object('ok', false, 'reason', 'no_provider_job');
  end if;
  v_rev := coalesce(nullif(v_op ->> 'state_revision', '')::bigint, 0);
  if v_rev <> p_expected_revision then
    return jsonb_build_object('ok', false, 'reason', 'revision_mismatch', 'state_revision', v_rev);
  end if;

  v_status  := coalesce(v_op ->> 'status', '');
  v_running := v_status = 'running';
  v_lost    := coalesce(v_job ->> 'phase', '') = 'ambiguous_submission'
               and coalesce(btrim(v_job ->> 'provider_batch_id'), '') = '';
  begin
    v_updated := nullif(v_op ->> 'updated_at', '')::timestamptz;
  exception when others then v_updated := null;
  end;
  if not v_lost and not coalesce(
       v_status in ('interrupted', 'failed')
       and v_op ->> 'interruption_reason_code' is distinct from 'user_stop'
       and v_updated <= v_now - c_stopped_hold, false) then
    return jsonb_build_object('ok', false, 'reason', 'not_releasable', 'state_revision', v_rev);
  end if;

  -- Files already tagged after this submission was prepared need no second attempt.
  begin
    v_prepared := nullif(v_job ->> 'prepared_at', '')::timestamptz;
  exception when others then v_prepared := null;
  end;
  if jsonb_typeof(v_job -> 'items') = 'array' then
    select count(*),
           array_agg(case when (i ->> 'asset_id') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                          then (i ->> 'asset_id')::uuid end)
      into v_n_items, v_ids
      from jsonb_array_elements(v_job -> 'items') i;
    v_proven := v_n_items > 0 and v_prepared is not null
      and array_position(v_ids, null) is null
      and (select count(*) from public.assets a
            where a.id = any(v_ids) and a.status = 'tagged' and a.ai_tagged_at > v_prepared)
          = (select count(distinct x) from unnest(v_ids) x);
  end if;

  v_page   := coalesce(v_job -> 'page_cursor', v_op -> 'cursor', 'null'::jsonb);
  v_next   := nullif(v_job -> 'next_cursor', 'null'::jsonb);
  v_losses := 1 + case when v_op -> 'lost_submission' -> 'page_cursor' = v_page
                       then coalesce((v_op -> 'lost_submission' ->> 'count')::int, 0) else 0 end;
  v_skip   := v_proven or v_losses >= 2;
  v_last   := v_next is null or coalesce(v_job -> 'operation_done_after_clear' = 'true'::jsonb, false);

  v_basis := case when v_proven then 'items_proven_tagged'
                  when not v_lost then 'stopped_job_released'
                  when v_skip then 'lost_twice_skipped'
                  else 'lost_retry' end;
  v_msg := format('Provider submission released (%s): %s', v_basis, p_reason);

  v_to := case
    when v_op ->> 'interruption_reason_code' = 'user_stop' then v_status
    when not v_running then case when v_status = 'interrupted' then 'failed' else v_status end
    when v_skip and v_last then case when v_proven then 'completed' else 'failed' end
    else 'interrupted' end;

  v_new := (v_op - 'external_job' - 'next_auto_resume_at')
           || jsonb_build_object(
                'status', v_to,
                'error', v_msg,
                'state_revision', v_rev + 1,
                'reconciled_ambiguous', jsonb_build_object(
                  'reconciled_at', v_now, 'basis', v_basis, 'reason', p_reason, 'actor', p_actor,
                  'prior_status', v_op -> 'status', 'prior_state_revision', v_rev,
                  'prior_external_job', v_job));
  if v_op ->> 'interruption_reason_code' is distinct from 'user_stop' then
    v_new := v_new - 'interruption_reason_code';
  end if;
  -- A stopped operation keeps its old updated_at, so its next start is not delayed again.
  if v_running then
    -- The retry prepares its file afresh, whatever has happened to that file since.
    v_new := (v_new - 'meta_tag_attempt') || jsonb_build_object(
      'updated_at', v_now,
      'lost_submission', jsonb_build_object('page_cursor', v_page, 'count', v_losses, 'at', v_now));
    if v_to = 'interrupted' then
      -- The worker resumes this reason by itself from the saved cursor.
      v_new := v_new || jsonb_build_object('interruption_reason_code', 'lost_submission',
        'next_auto_resume_at', v_now, 'auto_resume_attempts', 0);
    end if;
    if v_skip then
      if v_next is not null then
        v_new := v_new || jsonb_build_object('cursor', v_next);
      end if;
      if not v_proven then
        v_new := v_new || jsonb_build_object('progress',
          coalesce(v_op -> 'progress', '{}'::jsonb) || jsonb_build_object('failed',
            coalesce((v_op -> 'progress' ->> 'failed')::int, 0) + greatest(v_n_items, 1)));
      end if;
    end if;
  end if;

  update admin_config
     set value = jsonb_set(value, array[p_op_key], v_new), updated_at = v_now
   where key = 'BULK_OPERATIONS';

  insert into public.bulk_operation_runs
    (operation, run_id, status, stage, error, reason_code, progress, started_at, ended_at, source_status)
  values
    (p_op_key,
     coalesce(nullif(btrim(v_op ->> 'run_id'), ''), 'unknown')
       || ':reconciled-ambiguous:' || (v_rev + 1)::text,
     'failed', 'reconciled_ambiguous', v_msg, 'reconciled_ambiguous',
     case when jsonb_typeof(v_op -> 'progress') = 'object' then v_op -> 'progress' else '{}'::jsonb end,
     least(v_now, coalesce(nullif(v_op ->> 'started_at', '')::timestamptz, v_now)),
     v_now, nullif(btrim(v_status), ''));

  return jsonb_build_object('ok', true, 'basis', v_basis, 'state_revision', v_rev + 1,
                            'status', v_to);
end;
$function$;

create or replace function public.sweep_ambiguous_bulk_operations()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
       and jsonb_typeof(e.value -> 'external_job') = 'object'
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
$function$;
