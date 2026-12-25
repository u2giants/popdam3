-- =====================================================================================
-- PopDAM: remove finished one-picture jobs from the shared job record.
-- Work issue popcre/shared-db#8269 (claim #8270). App issue u2giants/popdam3#2201.
-- derived-from: none
--
-- Each "tag this picture" click leaves one 'ai-tag-single-<asset id>' entry in
-- admin_config.BULK_OPERATIONS and nothing ever removed it. By December 24, 2026 these
-- were 564 of 587 entries and over 90% of a record that is read and rewritten all day.
--
-- An entry goes only when ALL of these hold:
--   * its key is exactly 'ai-tag-single-' followed by a uuid;
--   * its status is completed, failed or interrupted;
--   * it was last updated longer ago than p_min_age (14 days unless stated, never under
--     one day). A missing, future, zone-less or unreadable date keeps the entry;
--   * it carries no external_job, no submission lease field, no ambiguous, reconciled or
--     lost-submission mark, and no unfinished meta_tag_attempt.
--
-- Revision rule: the record has no revision of its own; each entry has a state_revision,
-- compared by update_bulk_operation. Kept entries are not altered, so their revisions
-- stay valid. A removed entry reads as revision 0, so a guarded save made against its
-- old revision is refused, exactly as for any other stale save.
--
-- Lock order is the one every BULK_OPERATIONS writer uses: advisory lock, then row. The
-- record is read only after the lock is held, so a save that was in progress is seen.
-- =====================================================================================

create or replace function public.purge_finished_single_tag_operations(
  p_min_age interval default interval '14 days'
) returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $function$
declare
  c_protected constant text[] := array[
    'external_job', 'provider_batch_id',
    'submission_owner', 'lease_expires_at', 'lease_claimed_at', 'lease_proof', 'lease_token',
    'ambiguous_since', 'ambiguous_reason', 'ambiguous_prior_phase', 'ambiguous_prior_owner',
    'reconciled_ambiguous', 'lost_submission'];
  v_all  jsonb;
  v_keys text[];
begin
  if p_min_age is null or p_min_age < interval '1 day' then
    raise exception 'purge_finished_single_tag_operations: p_min_age must be at least one day'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('BULK_OPERATIONS'));
  select value into v_all from admin_config where key = 'BULK_OPERATIONS' for update;
  if v_all is null or jsonb_typeof(v_all) <> 'object' then
    return 0;
  end if;

  select array_agg(e.key) into v_keys
    from jsonb_each(v_all) e
   where e.key ~ '^ai-tag-single-[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
     and jsonb_typeof(e.value) = 'object'
     and e.value ->> 'status' in ('completed', 'failed', 'interrupted')
     and not (e.value ?| c_protected)
     and coalesce(jsonb_typeof(e.value -> 'meta_tag_attempt'), 'null') = 'null'
     and case
           when e.value ->> 'updated_at' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$'
                and pg_input_is_valid(e.value ->> 'updated_at', 'timestamptz')
           then (e.value ->> 'updated_at')::timestamptz < now() - p_min_age
           else false
         end;

  if v_keys is null then
    return 0;
  end if;

  update admin_config
     set value = v_all - v_keys,
         updated_at = now()
   where key = 'BULK_OPERATIONS';

  return cardinality(v_keys);
end;
$function$;

comment on function public.purge_finished_single_tag_operations(interval) is
  'Removes finished ai-tag-single-<uuid> entries older than p_min_age (default 14 days, minimum one day) '
  'from admin_config BULK_OPERATIONS and returns how many. Keeps any entry with a provider job, submission '
  'lease, ambiguous, reconciled or lost-submission mark, unfinished attempt, or missing or unreadable date. '
  'Service role only; run daily by pg_cron (popcre/shared-db#8269).';

revoke all on function public.purge_finished_single_tag_operations(interval)
  from public, anon, authenticated;
grant execute on function public.purge_finished_single_tag_operations(interval) to service_role;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(j.jobid) from cron.job j
     where j.jobname = 'popdam-purge-finished-single-tag-jobs';
    perform cron.schedule('popdam-purge-finished-single-tag-jobs', '45 3 * * *',
      $job$select public.purge_finished_single_tag_operations()$job$);
  else
    raise notice 'pg_cron not installed; popdam-purge-finished-single-tag-jobs not scheduled';
  end if;
end;
$cron$;
