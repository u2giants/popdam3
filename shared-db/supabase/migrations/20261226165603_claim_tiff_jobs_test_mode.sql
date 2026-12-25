-- derived-from: none
--
-- u2giants/popdam3#2318: a TIFF job queued as a test must be claimed as a test.
--
-- RETURNING reads the row after the update, when status is already
-- 'processing', so the mode came back as 'process' for every job and a test
-- replaced the original file. The mode now comes from the status the row had
-- when it was selected. The body is otherwise the one live in production on
-- December 24, 2026 (only ever defined in the pre-adoption baseline); create or
-- replace keeps the owner and grants.
-- Rollback: recreate the function with the previous RETURNING expression.

begin;
set local lock_timeout = '5s';

-- Refuse any other body, including a from-empty replay before the baseline.
do $guard$
begin
  if (select md5(p.prosrc) from pg_catalog.pg_proc p
      where p.oid = to_regprocedure('public.claim_tiff_jobs(text,integer,integer)'))
     is distinct from '13dc5713f5edc847273eb903391bd1f0' then
    raise exception 'public.claim_tiff_jobs is missing or differs from the reviewed body; reconcile rather than overwrite';
  end if;
end $guard$;

create or replace function public.claim_tiff_jobs(p_agent_id text, p_batch_size integer default 1, p_lease_minutes integer default 10)
 returns table(id uuid, relative_path text, filename text, file_size bigint, file_modified_at timestamp with time zone, file_created_at timestamp with time zone, mode text)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
BEGIN
  RETURN QUERY
  WITH claimable AS (
    SELECT tq.id, tq.status AS claimed_status
    FROM tiff_optimization_queue tq
    WHERE tq.status IN ('queued_test', 'queued_process')
    ORDER BY tq.created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT p_batch_size
  )
  UPDATE tiff_optimization_queue tq
  SET
    status = 'processing',
    claimed_by = p_agent_id,
    claimed_at = now()
  FROM claimable
  WHERE tq.id = claimable.id
  RETURNING tq.id, tq.relative_path, tq.filename, tq.file_size, tq.file_modified_at, tq.file_created_at,
    CASE WHEN claimable.claimed_status = 'queued_test' THEN 'test' ELSE 'process' END AS mode;
END;
$function$;

commit;
