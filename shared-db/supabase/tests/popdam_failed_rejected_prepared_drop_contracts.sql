-- popcre/shared-db#7630 (u2giants/popdam3#1951). Every fixture write rolls back.
-- A failed operation whose external_job was definitively rejected before any
-- provider batch id may be re-queued without external_job. Every look-alike
-- (no rejection marker, a batch id, a live lease, a non-failed op) still refuses.
begin;

create table if not exists public.admin_config (
  key text not null,
  value jsonb not null,
  updated_at timestamptz default now() not null,
  updated_by uuid
);
do $bootstrap$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.admin_config'::regclass and contype = 'p'
  ) then
    alter table public.admin_config add primary key (key);
  end if;
end $bootstrap$;

create or replace function pg_temp.set_op(p_op jsonb)
returns void language sql as $f$
  insert into public.admin_config(key, value, updated_at)
  values ('BULK_OPERATIONS', jsonb_build_object('ai-tag-new', p_op), now())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
$f$;

create or replace function pg_temp.expect_drop_refused(p_label text, p_op jsonb)
returns void language plpgsql as $f$
declare
  v_before jsonb;
  v_after jsonb;
  v_res jsonb;
begin
  perform pg_temp.set_op(p_op);
  select value into v_before from public.admin_config where key = 'BULK_OPERATIONS';
  v_res := public.update_bulk_operation(
    'ai-tag-new', '{"status":"queued"}'::jsonb, null,
    coalesce((p_op ->> 'state_revision')::bigint, 0), null, null);
  if v_res ->> 'ok' is distinct from 'false' then
    raise exception '%: unsafe external_job drop was accepted: %', p_label, v_res;
  end if;
  select value into v_after from public.admin_config where key = 'BULK_OPERATIONS';
  if v_after -> 'ai-tag-new' -> 'external_job' is distinct from p_op -> 'external_job' then
    raise exception '%: refused drop changed the stored external_job', p_label;
  end if;
end;
$f$;

do $test$
declare
  v_claim jsonb;
  v_token text;
  v_op jsonb;
  v_res jsonb;
  v_rejected jsonb;
  v_create jsonb := jsonb_build_object('status', 'queued', 'external_job',
    jsonb_build_object('phase', 'prepared', 'last_definitive_rejection_at', now()));
begin
  perform pg_temp.set_op(
    '{"status":"running","state_revision":0,"external_job":{"phase":"prepared"}}'::jsonb);

  -- A caller cannot set the reset-owned timestamp when creating a job.
  v_res := public.update_bulk_operation('new-job', v_create, null, 0, null, null);
  if v_res ->> 'ok' is distinct from 'false'
     or v_res ->> 'reason' is distinct from 'external_job_protected' then
    raise exception 'guarded writer accepted a caller-supplied rejection timestamp: %', v_res;
  end if;
  begin
    perform public.update_bulk_operation('new-job', v_create, null);
    raise exception 'legacy writer accepted a caller-supplied rejection timestamp';
  exception when sqlstate '55000' then
    if sqlerrm <> 'update_bulk_operation: the rejection timestamp is read-only' then
      raise;
    end if;
  end;
  begin
    perform public.update_bulk_operations_batch(jsonb_build_object('new-job', v_create));
    raise exception 'batch writer accepted a caller-supplied rejection timestamp';
  exception when sqlstate '55000' then
    if sqlerrm <> 'update_bulk_operations_batch: the rejection timestamp is read-only' then
      raise;
    end if;
  end;
  if exists (select 1 from public.admin_config where key = 'BULK_OPERATIONS'
             and value ? 'new-job') then
    raise exception 'refused job was persisted';
  end if;

  -- Real sequence: claim, definitive rejection reset, worker fails the op.
  v_claim := public.update_bulk_operation(
    'ai-tag-new', '{"status":"running","external_job":{"phase":"submitting"}}'::jsonb,
    'running', 0, 'worker-A', 120);
  v_token := v_claim ->> 'lease_token';
  if v_claim ->> 'ok' is distinct from 'true' or v_token is null then
    raise exception 'fixture claim failed: %', v_claim;
  end if;

  perform public.reset_bulk_operation_submission_lease(
    'ai-tag-new', 1, 'worker-A', v_token, 'provider_definitive_rejection', 400,
    '{"error":{"message":"synthetic rejection"}}'::jsonb);

  select value -> 'ai-tag-new' into v_op from public.admin_config where key = 'BULK_OPERATIONS';
  v_res := public.update_bulk_operation(
    'ai-tag-new', (v_op - 'state_revision') || '{"status":"failed"}'::jsonb, null, 2, null, null);
  if v_res ->> 'ok' is distinct from 'true' then
    raise exception 'fixture fail write refused: %', v_res;
  end if;

  select value -> 'ai-tag-new' into v_rejected from public.admin_config where key = 'BULK_OPERATIONS';
  if v_rejected -> 'external_job' ->> 'phase' is distinct from 'prepared'
     or v_rejected -> 'external_job' ->> 'last_definitive_rejection_at' is null then
    raise exception 'fixture did not reach the rejected prepared state: %', v_rejected;
  end if;

  -- A stale revision still refuses.
  v_res := public.update_bulk_operation(
    'ai-tag-new', '{"status":"queued"}'::jsonb, null, 2, null, null);
  if v_res ->> 'ok' is distinct from 'false' then
    raise exception 'stale-revision drop accepted: %', v_res;
  end if;

  -- A drop combined with a lease claim still refuses.
  begin
    v_res := public.update_bulk_operation(
      'ai-tag-new', '{"status":"queued"}'::jsonb, null, 3, 'worker-B', 120);
  exception when others then
    v_res := '{"ok":false}'::jsonb;
  end;
  if v_res ->> 'ok' is distinct from 'false' then
    raise exception 'drop combined with a lease claim accepted: %', v_res;
  end if;

  -- An explicitly supplied non-object is not an omission.
  v_res := public.update_bulk_operation(
    'ai-tag-new', '{"status":"queued","external_job":[]}'::jsonb, null, 3, null, null);
  if v_res ->> 'ok' is distinct from 'false'
     or v_res ->> 'reason' is distinct from 'external_job_protected' then
    raise exception 'explicit non-object external_job was accepted: %', v_res;
  end if;
  select value -> 'ai-tag-new' into v_op from public.admin_config where key = 'BULK_OPERATIONS';
  if v_op is distinct from v_rejected then
    raise exception 'refused non-object external_job changed the stored operation';
  end if;

  -- The governed exit: queued write without external_job succeeds.
  v_res := public.update_bulk_operation(
    'ai-tag-new', '{"status":"queued"}'::jsonb, null, 3, null, null);
  if v_res ->> 'ok' is distinct from 'true' then
    raise exception 'governed drop of rejected prepared job refused: %', v_res;
  end if;
  select value -> 'ai-tag-new' into v_op from public.admin_config where key = 'BULK_OPERATIONS';
  if v_op ? 'external_job' or v_op ->> 'status' is distinct from 'queued'
     or (v_op ->> 'state_revision')::bigint is distinct from 4 then
    raise exception 'governed drop wrote the wrong state: %', v_op;
  end if;

  -- Look-alikes keep today's refusal.
  perform pg_temp.expect_drop_refused('no rejection marker',
    v_rejected #- '{external_job,last_definitive_rejection_at}');
  perform pg_temp.expect_drop_refused('empty rejection marker',
    jsonb_set(v_rejected, '{external_job,last_definitive_rejection_at}', '""'::jsonb));
  perform pg_temp.expect_drop_refused('batch id',
    jsonb_set(v_rejected, '{external_job,provider_batch_id}', '"batch_123"'::jsonb));
  perform pg_temp.expect_drop_refused('live lease',
    jsonb_set(v_rejected, '{external_job,lease_expires_at}',
              to_jsonb(now() + interval '10 minutes')));
  perform pg_temp.expect_drop_refused('running op',
    jsonb_set(v_rejected, '{status}', '"running"'::jsonb));
  perform pg_temp.expect_drop_refused('queued op',
    jsonb_set(v_rejected, '{status}', '"queued"'::jsonb));
end;
$test$;

rollback;
