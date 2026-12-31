-- #8816. Compare the entire checkpoint under the existing writer lock.
create function public.update_popsg_tag_run(
  p_op_key text,
  p_op_state jsonb,
  p_only_if_status text,
  p_expected_revision bigint,
  p_expected_run_id text
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  current_run jsonb;
begin
  if p_op_key is distinct from 'tag-popsg-files'
     or jsonb_typeof(p_op_state) is distinct from 'object'
     or p_expected_revision is null or p_expected_revision < 0
     or nullif(btrim(p_expected_run_id), '') is null
     or not coalesce(
       (p_only_if_status = 'interrupted'
        and p_op_state ->> 'status' = 'running'
        and nullif(btrim(p_op_state ->> 'run_id'), '') is not null
        and p_op_state ->> 'run_id' <> p_expected_run_id)
       or
       (p_only_if_status = 'running'
        and p_op_state ->> 'status' = 'interrupted'
        and p_op_state ->> 'run_id' = p_expected_run_id),
       false
     ) then
    raise exception 'Invalid protected PopSG transition' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('BULK_OPERATIONS'));
  select value -> p_op_key into current_run
  from public.admin_config
  where key = 'BULK_OPERATIONS'
  for update;

  if current_run ->> 'run_id' is distinct from p_expected_run_id then
    return jsonb_build_object('ok', false, 'reason', 'run_conflict');
  end if;
  if current_run -> 'state_revision' is distinct from to_jsonb(p_expected_revision) then
    return jsonb_build_object('ok', false, 'reason', 'revision_conflict');
  end if;

  if current_run ->> 'status' is distinct from p_only_if_status
     or not (current_run ?& array['cursor','progress','params','started_at','requested_by'])
     or jsonb_typeof(current_run -> 'progress') is distinct from 'object'
     or nullif(current_run ->> 'cursor', '') is null
     or current_run -> 'params' is distinct from '{"rebuild":true}'::jsonb
     or jsonb_typeof(p_op_state -> 'updated_at') is distinct from 'string'
     or p_op_state is distinct from (
       case when p_only_if_status = 'interrupted' then
         (current_run - array['error','interruption_reason_code','next_retry_at']) ||
         jsonb_build_object('run_id', p_op_state -> 'run_id', 'status', 'running')
       else
         current_run || jsonb_build_object('status', 'interrupted',
           'interruption_reason_code', 'user_stop', 'error', 'Stopped by user')
       end || jsonb_build_object('updated_at', p_op_state -> 'updated_at')
     ) then
    return jsonb_build_object('ok', false, 'reason', 'checkpoint_conflict');
  end if;

  return public.update_bulk_operation(
    p_op_key, p_op_state, p_only_if_status, p_expected_revision
  );
end;
$$;

revoke execute on function public.update_popsg_tag_run(text, jsonb, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.update_popsg_tag_run(text, jsonb, text, bigint, text)
  to service_role;
