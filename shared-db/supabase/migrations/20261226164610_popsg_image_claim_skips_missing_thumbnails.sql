-- derived-from: 20261106153730, 20261204003532
-- Issue #8172: an idle image worker re-reads every style-guide document that is
-- waiting for a thumbnail.
--
-- Measured in production (read-only, 2026-12-24): 2,165 active documents wait
-- for a vector and none has a thumbnail, so none is claimable. The claim found
-- that out only after joining, so an empty poll read all of them (about 10,000
-- page reads, 57 ms), about 600,000 times in 10 days.
--
-- Change: the claim also requires the document's own thumbnail_url to be
-- present, and a partial index holds only such documents, so an empty claim
-- reads an almost empty index. The claim already required the document's
-- thumbnail_url to equal the file's, so no claimable document is lost; the one
-- new exclusion is an empty-text address, which the worker could only fail.
-- When a thumbnail arrives, the search refresh copies it to the document, which
-- puts the document in the index.
--
-- Signature, settings, service_role check, lease rules and grants are unchanged.
--
-- The two reports use the same condition, so a document the claim leaves out is
-- never counted as pending (which would raise a false stale alarm): it is
-- reported as waiting_for_thumbnail_documents. They now read the document's own
-- address through the new index instead of probing the wide file table.
--
-- The build is transactional because the migration runner cannot build
-- concurrently (same as 20261027185208): writes to the table wait while it
-- reads about 1.4 GB once; readers are unaffected.

set lock_timeout = '5s';
set statement_timeout = '10min';

create index if not exists idx_sg_search_documents_image_claim
  on public.style_guide_search_documents using btree (document_updated_at, style_guide_file_id)
  where is_active and content_sha256 is not null and embedding is null
    and thumbnail_url <> '';

create or replace function public.claim_sg_search_embedding_documents(
  p_limit integer default 100,
  p_worker_id text default null,
  p_lease_seconds integer default 300)
returns table(style_guide_file_id uuid, search_text text, thumbnail_url text, content_sha256 text,
              lease_token uuid, lease_expires_at timestamptz, attempt integer)
language plpgsql
security definer
set search_path to 'public', 'extensions'
set enable_hashjoin to 'off'
set enable_mergejoin to 'off'
set enable_sort to 'off'
as $function$
begin
  if (select auth.role()) <> 'service_role' or nullif(btrim(p_worker_id), '') is null then
    raise exception 'service_role and worker id required' using errcode = '42501';
  end if;
  -- The worker must embed the LIVE thumbnail the content identity names
  -- (snapshot equals live URL); documents without a thumbnail are not claimable.
  return query with candidates as (
    select d.style_guide_file_id, d.content_sha256
      from public.style_guide_search_documents d
      join public.style_guide_files f on f.id = d.style_guide_file_id
      left join public.style_guide_search_embedding_jobs j
        on j.style_guide_file_id = d.style_guide_file_id
       and j.content_sha256 = d.content_sha256
     where d.is_active and f.is_active
       and d.thumbnail_url is not distinct from f.thumbnail_url
       and f.thumbnail_url is not null
       -- Matches idx_sg_search_documents_image_claim, so waiting documents are never read.
       and d.thumbnail_url <> ''
       and d.content_sha256 is not null
       and d.embedding is null
       and coalesce(j.attempt_count, 0) < coalesce(j.max_attempts, 5)
       and (j.next_retry_at is null or j.next_retry_at <= now())
       and (j.lease_expires_at is null or j.lease_expires_at <= now())
       and j.error_category is distinct from 'permanent'
     order by d.document_updated_at, d.style_guide_file_id
     for update of d skip locked
     limit greatest(1, least(coalesce(p_limit, 100), 1000))
  ), claimed as (
    insert into public.style_guide_search_embedding_jobs as j
      (style_guide_file_id, content_sha256, lease_token, claimed_by, lease_expires_at,
       attempt_count, max_attempts, updated_at)
    select c.style_guide_file_id, c.content_sha256, gen_random_uuid(), p_worker_id,
           now() + make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 300), 3600))),
           1, 5, now()
      from candidates c
    on conflict on constraint style_guide_search_embedding_jobs_pkey do update
       set lease_token = excluded.lease_token,
           claimed_by = excluded.claimed_by,
           lease_expires_at = excluded.lease_expires_at,
           attempt_count = case when j.content_sha256 = excluded.content_sha256
                                then j.attempt_count + 1 else 1 end,
           max_attempts = case when j.content_sha256 = excluded.content_sha256
                               then j.max_attempts else 5 end,
           error = case when j.content_sha256 = excluded.content_sha256 then j.error end,
           error_category = case when j.content_sha256 = excluded.content_sha256 then j.error_category end,
           next_retry_at = case when j.content_sha256 = excluded.content_sha256 then j.next_retry_at end,
           content_sha256 = excluded.content_sha256,
           updated_at = now()
    returning j.style_guide_file_id, j.content_sha256, j.lease_token, j.lease_expires_at, j.attempt_count)
  select d.style_guide_file_id,
         left(d.filename || ' ' || d.style_guide_name || ' ' || coalesce(d.property_folder, '') || ' ' ||
              coalesce(d.licensor_name, ''), 8000),
         d.thumbnail_url, c.content_sha256, c.lease_token, c.lease_expires_at, c.attempt_count
    from claimed c
    join public.style_guide_search_documents d on d.style_guide_file_id = c.style_guide_file_id;
end;
$function$;

create or replace function public.get_sg_search_embedding_status()
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
with jobs as (
  select j.*
    from public.style_guide_search_embedding_jobs j
    join public.style_guide_search_documents d
      on d.style_guide_file_id = j.style_guide_file_id
     and d.content_sha256 = j.content_sha256
     and d.embedding is null
)
select jsonb_build_object(
  'total_documents', (select count(*) from public.style_guide_search_documents),
  'embedded_documents', (select count(*) from public.style_guide_search_documents where embedding is not null),
  'pending_documents', (
    select count(*) from public.style_guide_search_documents d
     where d.is_active and d.content_sha256 is not null and d.embedding is null
       and not exists (select 1 from jobs j where j.style_guide_file_id = d.style_guide_file_id
                          and (j.attempt_count >= j.max_attempts or j.error_category = 'permanent'))
       and d.thumbnail_url <> ''),
  'waiting_for_thumbnail_documents', (
    select count(*) from public.style_guide_search_documents d
     where d.is_active and d.content_sha256 is not null and d.embedding is null)
    - (select count(*) from public.style_guide_search_documents d
        where d.is_active and d.content_sha256 is not null and d.embedding is null
          and d.thumbnail_url <> ''),
  'unidentified_documents', (select count(*) from public.style_guide_search_documents where content_sha256 is null),
  'leased_documents', (select count(*) from jobs where lease_expires_at > now()),
  'errored_documents', (select count(*) from jobs where error is not null),
  'exhausted_documents', (select count(*) from jobs where attempt_count >= max_attempts or error_category = 'permanent'),
  'oldest_pending_updated_at', (
    select d.document_updated_at from public.style_guide_search_documents d
     where d.is_active and d.content_sha256 is not null and d.embedding is null
       and d.thumbnail_url <> ''
     order by d.document_updated_at
     limit 1),
  'newest_updated_at', (select max(document_updated_at) from public.style_guide_search_documents)
)
$function$;

create or replace function public.get_search_embedding_health()
returns table(corpus text, pending bigint, errored bigint, last_write timestamptz,
              minutes_since_last_write numeric, stale boolean)
language plpgsql stable security definer set search_path = public
as $function$
begin
  if coalesce(current_setting('request.jwt.claim.role',true),'') <> 'service_role'
     and coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb->>'role' is distinct from 'service_role'
     and not coalesce(public.has_role(auth.uid(),'admin'),false) then
    raise exception 'admin required' using errcode='42501';
  end if;
  return query
  with sg_jobs as (
    select j.*
      from public.style_guide_search_embedding_jobs j
      join public.style_guide_search_documents d
        on d.style_guide_file_id = j.style_guide_file_id
       and d.content_sha256 = j.content_sha256
       and d.embedding is null
  ), text_jobs as (
    -- One pass over the text queue.
    select count(*) filter (where j.attempts<j.max_attempts and j.error_category is distinct from 'permanent') pending,
           count(*) filter (where j.error is not null) errored,
           min(j.enqueued_at) filter (where j.attempts<j.max_attempts and j.error_category is distinct from 'permanent') oldest
      from dam.search_text_embed_jobs j
  ), counts as (
    select 'dam'::text name,
      (select count(*) from public.dam_search_documents d
       where d.embedding is null and d.embedding_attempts<d.embedding_max_attempts
         and d.embedding_error_category is distinct from 'permanent'
         and nullif(d.metadata->>'thumbnail_url','') is not null) pending_count,
      (select count(*) from public.dam_search_documents d
       where d.embedding is null and d.embedding_error is not null) error_count,
      (select w.last_write from dam.search_embedding_last_write w where w.corpus = 'dam') written,
      (select min(d.indexed_at) from public.dam_search_documents d
       where d.embedding is null and d.embedding_attempts<d.embedding_max_attempts
         and d.embedding_error_category is distinct from 'permanent'
         and nullif(d.metadata->>'thumbnail_url','') is not null) oldest
    union all
    select 'popsg',
      (select count(*) from public.style_guide_search_documents d
       where d.is_active and d.content_sha256 is not null and d.embedding is null
         and not exists (select 1 from sg_jobs j where j.style_guide_file_id = d.style_guide_file_id
                            and (j.attempt_count >= j.max_attempts or j.error_category = 'permanent'))
         and d.thumbnail_url <> ''),
      (select count(*) from sg_jobs j where j.error is not null),
      (select w.last_write from dam.search_embedding_last_write w where w.corpus = 'popsg'),
      (select min(d.document_updated_at) from public.style_guide_search_documents d
       where d.is_active and d.content_sha256 is not null and d.embedding is null
         and not exists (select 1 from sg_jobs j where j.style_guide_file_id = d.style_guide_file_id
                            and (j.attempt_count >= j.max_attempts or j.error_category = 'permanent'))
         and d.thumbnail_url <> '')
    union all
    select 'dam_text',
      tj.pending + (select count(*) from dam.search_text_seed_state st where not st.done),
      tj.errored,
      (select max(v.embedded_at) from dam.search_text_vectors v),
      tj.oldest
    from text_jobs tj
  )
  select name,pending_count,error_count,written,extract(epoch from(now()-written))/60,
    pending_count>0 and (coalesce(written,oldest) is null or coalesce(written,oldest)<=now()-interval '120 minutes')
  from counts;
end;
$function$;

do $verify$
begin
  if not exists (
    select 1 from pg_index i
     where i.indexrelid = to_regclass('public.idx_sg_search_documents_image_claim')
       and i.indisvalid and i.indisready
       and pg_get_indexdef(i.indexrelid) =
         $def$CREATE INDEX idx_sg_search_documents_image_claim ON public.style_guide_search_documents USING btree (document_updated_at, style_guide_file_id) WHERE (is_active AND (content_sha256 IS NOT NULL) AND (embedding IS NULL) AND (thumbnail_url <> ''::text))$def$
  ) then
    raise exception 'VERIFY FAILED: idx_sg_search_documents_image_claim is missing, invalid or has another shape';
  end if;
end
$verify$;
