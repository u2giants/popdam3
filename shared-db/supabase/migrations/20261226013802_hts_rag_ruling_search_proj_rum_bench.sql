-- Stage 1.2 additive follow-up (post-#7863): RUM v1.3 index and parallel v2_rum search RPCs
-- for GIN vs RUM keyword-search benchmark on hts_rag.hts_rag_ruling_search_proj.search_tsv_clean
-- (popcre/designflow-backend#916, #933).
-- derived-from: 20261226013701
--
-- Leaves GIN index hts_rag_ruling_search_proj_tsv_idx, legacy hts_rag_search_rulings (v1),
-- and hts_rag_search_rulings_v2 (GIN v2) completely untouched.

set lock_timeout = '5s';
set statement_timeout = '5min';

-- Enable RUM v1.3 in schema extensions (verified available & relocatable in Supabase).
create extension if not exists rum with schema extensions;

-- Load pg_trgm in this session before hts_rag_search_rulings_pass_v2_rum pins
-- pg_trgm.word_similarity_threshold (42501 on placeholder GUCs otherwise).
select extensions.similarity('a', 'a');

-- Additive RUM index created while projection table is empty so creation is instant
-- and subsequent resumable backfill populates both GIN and RUM identically.
create index if not exists hts_rag_ruling_search_proj_tsv_rum_idx
  on hts_rag.hts_rag_ruling_search_proj
  using rum (search_tsv_clean extensions.rum_tsvector_ops);

create or replace function hts_rag.hts_rag_search_rulings_pass_v2_rum(
  p_query text,
  p_tsquery tsquery,
  p_query_embedding extensions.halfvec,
  p_scope_chapters text[]
)
returns table (
  ruling_number text,
  fts_rank integer,
  trgm_rank integer,
  vector_rank integer
)
language sql
stable
set search_path to ''
set "pg_trgm.word_similarity_threshold" to '0.4'
as $function$
  with scope as materialized (
    select distinct c.ruling_number
    from hts_rag.hts_rag_ruling_codes c
    where p_scope_chapters is not null and c.role = 'held' and left(c.code, 2) = any (p_scope_chapters)
  ),
  scope_is_large as materialized (
    select p_scope_chapters is not null and exists (select 1 from scope offset 2500 limit 1) as v
  ),
  fts_rum_unscoped as materialized (
    select r.ruling_number,
           (p.search_tsv_clean operator(extensions.<=>) p_tsquery)::double precision as dist,
           r.ruling_date,
           true as is_proj
    from hts_rag.hts_rag_ruling_search_proj p
    join hts_rag.hts_rag_rulings r on r.ruling_number = p.ruling_number
    where p_tsquery is not null
      and p_scope_chapters is null
      and p.search_tsv_clean @@ p_tsquery
      and r.effective_status = 'active'
      and not coalesce(r.operationally_revoked, false)
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_scope_labels l
        where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
          and l.in_scope = false
      )
    order by p.search_tsv_clean operator(extensions.<=>) p_tsquery
    limit 200
  ),
  fts_rum_scoped_large as materialized (
    select r.ruling_number,
           (p.search_tsv_clean operator(extensions.<=>) p_tsquery)::double precision as dist,
           r.ruling_date,
           true as is_proj
    from hts_rag.hts_rag_ruling_search_proj p
    join hts_rag.hts_rag_rulings r on r.ruling_number = p.ruling_number
    where p_tsquery is not null
      and p_scope_chapters is not null
      and (select v from scope_is_large)
      and p.search_tsv_clean @@ p_tsquery
      and r.effective_status = 'active'
      and not coalesce(r.operationally_revoked, false)
      and r.ruling_number in (select s.ruling_number from scope s)
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_scope_labels l
        where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
          and l.in_scope = false
      )
    order by p.search_tsv_clean operator(extensions.<=>) p_tsquery
    limit 200
  ),
  fts_rum_scoped_small as materialized (
    select r.ruling_number,
           (p.search_tsv_clean operator(extensions.<=>) p_tsquery)::double precision as dist,
           r.ruling_date,
           true as is_proj
    from scope s
    join hts_rag.hts_rag_rulings r on r.ruling_number = s.ruling_number
    join hts_rag.hts_rag_ruling_search_proj p on p.ruling_number = r.ruling_number
    where p_tsquery is not null
      and p_scope_chapters is not null
      and not (select v from scope_is_large)
      and p.search_tsv_clean @@ p_tsquery
      and r.effective_status = 'active'
      and not coalesce(r.operationally_revoked, false)
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_scope_labels l
        where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
          and l.in_scope = false
      )
    order by p.search_tsv_clean operator(extensions.<=>) p_tsquery
    limit 200
  ),
  fts_proj as materialized (
    select * from fts_rum_unscoped
    union all
    select * from fts_rum_scoped_large
    union all
    select * from fts_rum_scoped_small
  ),
  fts_raw_fallback as materialized (
    select r.ruling_number,
           (-ts_rank(to_tsvector('english'::regconfig, coalesce(r.subject, '')), p_tsquery))::double precision as dist,
           r.ruling_date,
           false as is_proj
    from hts_rag.hts_rag_rulings r
    where p_tsquery is not null
      and (select count(*) from fts_proj) < 200
      and r.effective_status = 'active'
      and not coalesce(r.operationally_revoked, false)
      and r.search_tsv @@ p_tsquery
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_search_proj p
        where p.ruling_number = r.ruling_number
      )
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_scope_labels l
        where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
          and l.in_scope = false
      )
      and (p_scope_chapters is null or r.ruling_number in (select s.ruling_number from scope s))
    limit (select greatest(0, 200 - (select count(*) from fts_proj)))
  ),
  fts as (
    select u.ruling_number,
           row_number() over (order by u.is_proj desc, u.dist asc nulls last, u.ruling_date desc nulls last, u.ruling_number)::integer as rnk
    from (
      select ruling_number, dist, ruling_date, is_proj from fts_proj
      union all
      select ruling_number, dist, ruling_date, is_proj from fts_raw_fallback
    ) u
    order by rnk
    limit 200
  ),
  trgm_unscoped as (
    select r.ruling_number,
           extensions.word_similarity(lower(p_query), hts_rag.hts_rag_trgm_subject(r.subject)) as ws,
           r.ruling_date
    from hts_rag.hts_rag_rulings r
    where p_query <> ''
      and p_scope_chapters is null
      and r.effective_status = 'active'
      and not coalesce(r.operationally_revoked, false)
      and hts_rag.hts_rag_trgm_subject(r.subject) operator(extensions.%>) lower(p_query)
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_scope_labels l
        where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
          and l.in_scope = false
      )
    order by hts_rag.hts_rag_trgm_subject(r.subject) operator(extensions.<->>) lower(p_query)
    fetch first 200 rows with ties
  ),
  trgm_scoped_large as (
    select r.ruling_number,
           extensions.word_similarity(lower(p_query), hts_rag.hts_rag_trgm_subject(r.subject)) as ws,
           r.ruling_date
    from hts_rag.hts_rag_rulings r
    where p_query <> ''
      and p_scope_chapters is not null
      and (select v from scope_is_large)
      and r.effective_status = 'active'
      and not coalesce(r.operationally_revoked, false)
      and hts_rag.hts_rag_trgm_subject(r.subject) operator(extensions.%>) lower(p_query)
      and r.ruling_number in (select s.ruling_number from scope s)
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_scope_labels l
        where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
          and l.in_scope = false
      )
    order by hts_rag.hts_rag_trgm_subject(r.subject) operator(extensions.<->>) lower(p_query)
    fetch first 200 rows with ties
  ),
  trgm_scoped_small as (
    select r.ruling_number,
           extensions.word_similarity(lower(p_query), hts_rag.hts_rag_trgm_subject(r.subject)) as ws,
           r.ruling_date
    from scope s
    join hts_rag.hts_rag_rulings r on r.ruling_number = s.ruling_number
    where p_query <> ''
      and p_scope_chapters is not null
      and not (select v from scope_is_large)
      and r.effective_status = 'active'
      and not coalesce(r.operationally_revoked, false)
      and hts_rag.hts_rag_trgm_subject(r.subject) operator(extensions.%>) lower(p_query)
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_scope_labels l
        where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
          and l.in_scope = false
      )
  ),
  trgm as (
    select u.ruling_number,
           row_number() over (order by u.ws desc, u.ruling_date desc nulls last, u.ruling_number)::integer as rnk
    from (
      select ruling_number, ws, ruling_date from trgm_unscoped
      union all
      select ruling_number, ws, ruling_date from trgm_scoped_large
      union all
      select ruling_number, ws, ruling_date from trgm_scoped_small
    ) u
    order by rnk
    limit 200
  ),
  vec as (
    select n.ruling_number, row_number() over (order by min(n.distance), n.ruling_number)::integer as rnk
    from (
      select rp.ruling_number, rp.phrase_embedding operator(extensions.<=>) p_query_embedding as distance
      from hts_rag.hts_rag_ruling_products rp
      join hts_rag.hts_rag_rulings r on r.ruling_number = rp.ruling_number
      where p_query_embedding is not null
        and rp.phrase_embedding is not null
        and rp.effective_status = 'active' and rp.review_state = 'trusted'
        and r.effective_status = 'active' and not coalesce(r.operationally_revoked, false)
        and not exists (
          select 1 from hts_rag.hts_rag_ruling_scope_labels l
          where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
            and l.in_scope = false
        )
        and (p_scope_chapters is null or rp.held_chapter = any (p_scope_chapters))
      order by rp.phrase_embedding operator(extensions.<=>) p_query_embedding
      limit 200
    ) n
    group by n.ruling_number
  )
  select coalesce(f.ruling_number, t.ruling_number, v.ruling_number), f.rnk, t.rnk, v.rnk
  from fts f
  full join trgm t on t.ruling_number = f.ruling_number
  full join vec v on v.ruling_number = coalesce(f.ruling_number, t.ruling_number)
$function$;

comment on function hts_rag.hts_rag_search_rulings_pass_v2_rum(text, tsquery, extensions.halfvec, text[]) is
  'Internal: one pass of hts_rag_search_rulings_v2_rum using RUM v1.3 (<=>) index-ordered ranking on hts_rag_ruling_search_proj.search_tsv_clean with raw search_tsv fallback for unprojected rows. popcre/designflow-backend#916.';

revoke all on function hts_rag.hts_rag_search_rulings_pass_v2_rum(text, tsquery, extensions.halfvec, text[])
  from public, anon, authenticated, service_role, ai_readonly_reader,
       designflow_hts_prod_runtime, designflow_hts_alsand_runtime,
       designflow_hts_prod_worker, designflow_hts_alsand_worker;

create or replace function hts_rag.hts_rag_search_rulings_v2_rum(
  p_query text,
  p_chapters text[] default null,
  p_limit integer default 20,
  p_query_embedding extensions.halfvec(768) default null,
  p_min_pass1 integer default 5
)
returns table (
  ruling_number text,
  subject text,
  ruling_date date,
  held_codes text[],
  score double precision,
  fts_rank integer,
  trgm_rank integer,
  vector_rank integer,
  in_candidate_chapters boolean,
  pass smallint
)
language sql
stable
security definer
set search_path = ''
as $function$
  with params as materialized (
    select btrim(coalesce(p_query, '')) as q,
           nullif(replace(plainto_tsquery('english'::regconfig, btrim(coalesce(p_query, '')))::text, ' & ', ' | '), '')::tsquery as tsq,
           (select array_agg(distinct c) from unnest(p_chapters) c where c ~ '^[0-9]{2}$') as chapters,
           least(greatest(coalesce(p_limit, 20), 1), 100) as lim
  ),
  pass1_params as materialized (
    select * from params p
    where p.chapters is not null and (p.q <> '' or p_query_embedding is not null)
  ),
  pass1 as materialized (
    select h.*, 1::smallint as pass
    from pass1_params p
    cross join lateral hts_rag.hts_rag_search_rulings_pass_v2_rum(p.q, p.tsq, p_query_embedding, p.chapters) h
  ),
  pass2_params as materialized (
    select * from params p
    where (p.q <> '' or p_query_embedding is not null)
      and (p.chapters is null or (select count(*) from pass1) < least(coalesce(p_min_pass1, 5), p.lim))
  ),
  pass2 as materialized (
    select h.*, 2::smallint as pass
    from pass2_params p
    cross join lateral hts_rag.hts_rag_search_rulings_pass_v2_rum(p.q, p.tsq, p_query_embedding, null) h
  ),
  hits as (
    select * from pass1
    union all
    select * from pass2 where pass2.ruling_number not in (select pass1.ruling_number from pass1)
  ),
  scored as (
    select h.*,
           h.pass = 1 or exists (
             select 1 from params p, hts_rag.hts_rag_ruling_codes c
             where p.chapters is not null and c.ruling_number = h.ruling_number
               and c.role = 'held' and left(c.code, 2) = any (p.chapters)) as in_chapter
    from hits h
  )
  select r.ruling_number, r.subject, r.ruling_date,
         coalesce((select array_agg(distinct c.code order by c.code)
                   from hts_rag.hts_rag_ruling_codes c
                   where c.ruling_number = r.ruling_number and c.role = 'held'), '{}'::text[]),
         coalesce(1.0 / (60 + s.fts_rank), 0) + coalesce(1.0 / (60 + s.trgm_rank), 0)
           + coalesce(1.0 / (60 + s.vector_rank), 0)
           + case when s.in_chapter and s.pass = 2 then 1.0 / (60 + 1) else 0 end,
         s.fts_rank, s.trgm_rank, s.vector_rank, s.in_chapter, s.pass
  from scored s
  join hts_rag.hts_rag_rulings r on r.ruling_number = s.ruling_number
  order by 5 desc, r.ruling_date desc nulls last, r.ruling_number
  limit (select lim from params)
$function$;

comment on function hts_rag.hts_rag_search_rulings_v2_rum(text, text[], integer, extensions.halfvec, integer) is
  'Parallel RUM v1.3 two-pass RRF (k=60) ruling search over clean-text projection hts_rag_ruling_search_proj for Stage 1.2 GIN vs RUM benchmark. popcre/designflow-backend#916.';

revoke all on function hts_rag.hts_rag_search_rulings_v2_rum(text, text[], integer, extensions.halfvec, integer)
  from public, anon, authenticated, service_role;
grant execute on function hts_rag.hts_rag_search_rulings_v2_rum(text, text[], integer, extensions.halfvec, integer)
  to designflow_hts_prod_runtime, designflow_hts_alsand_runtime,
     designflow_hts_prod_worker, designflow_hts_alsand_worker,
     ai_readonly_reader;
