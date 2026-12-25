-- =====================================================================================
-- PopDAM: a picture-search job records who started it.
-- Work issue popcre/shared-db#8253 (claim #8254). App issue u2giants/popdam3#2035.
-- derived-from: 20261025163955
--
-- A picture search is a 'query' job in dam.image_embed_jobs. The job had no owner, so the
-- image-similarity edge function could not refuse a caller asking for another person's job.
--
-- Additive only:
--   * dam.image_embed_jobs.created_by, null for index jobs and for older query jobs;
--   * a second form of public.image_embed_enqueue_query that takes the creator. The
--     one-argument form stays unchanged for the deployed edge function;
--   * public.image_embed_query_status also returns created_by. Its other keys are unchanged.
--
-- created_by has no foreign key: jobs are short-lived queue rows (purged daily) and must
-- never block removing an account. Both functions stay service_role only.
--
-- ROLLBACK (forward fix): a new migration that restores the status body, drops the
-- two-argument form and drops the column, after the edge function stops using them.
-- =====================================================================================
begin;
set local lock_timeout = '2s';
set local statement_timeout = '60s';

do $guard$
begin
  if (select md5(p.prosrc) from pg_catalog.pg_proc p
      where p.oid = to_regprocedure('public.image_embed_query_status(uuid)'))
     is distinct from '0079043512907d323d8fba23e2b98f7f' then
    raise exception 'public.image_embed_query_status is missing or differs from the reviewed body; reconcile rather than overwrite';
  end if;
end $guard$;

alter table dam.image_embed_jobs add column created_by uuid;

comment on column dam.image_embed_jobs.created_by is
  'Auth user who started a query job (u2giants/popdam3#2035). Null for index jobs and for query jobs queued without a creator.';

create function public.image_embed_enqueue_query(p_payload bytea, p_created_by uuid)
returns uuid
language plpgsql
security definer
set search_path = dam
as $$
declare
  v_id uuid;
begin
  if p_payload is null or octet_length(p_payload) = 0 then
    raise exception using errcode = '22023', message = 'DAM_IMAGE_EMBED_PAYLOAD_REQUIRED';
  end if;
  if octet_length(p_payload) > 16 * 1024 * 1024 then
    raise exception using errcode = '22023', message = 'DAM_IMAGE_EMBED_PAYLOAD_TOO_LARGE';
  end if;
  if p_created_by is null then
    raise exception using errcode = '22023', message = 'DAM_IMAGE_EMBED_CREATOR_REQUIRED';
  end if;

  insert into dam.image_embed_jobs (kind, payload, created_by)
  values ('query', p_payload, p_created_by)
  returning id into v_id;
  return v_id;
end;
$$;

comment on function public.image_embed_enqueue_query(bytea, uuid) is
  'Service-role entrypoint (edge, after the PopDAM access check): enqueue one query job for the uploaded picture and record who started it.';

revoke all on function public.image_embed_enqueue_query(bytea, uuid) from public, anon, authenticated;
grant execute on function public.image_embed_enqueue_query(bytea, uuid) to service_role;

create or replace function public.image_embed_query_status(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = dam
as $$
  select jsonb_build_object(
    'status', j.status,
    'reason', j.error,
    'dino', case when j.status = 'done' then j.result_dino::text end,
    'siglip', case when j.status = 'done' then j.result_siglip::text end,
    'embedding_model', null,
    'created_by', j.created_by
  )
  from dam.image_embed_jobs j
  where j.id = p_id and j.kind = 'query';
$$;

commit;
