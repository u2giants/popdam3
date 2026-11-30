-- Optimize hts_rag.hts_rag_search_rulings_pass trigram retrieval for vague phrases
-- (popcre/shared-db#7269, claim popcre/shared-db#7279, designflow-item-master#194).
-- derived-from: 20261225150500

set statement_timeout = '30min';

-- Load pg_trgm in this session before hts_rag_search_rulings_pass pins
-- pg_trgm.word_similarity_threshold (42501 on placeholder GUCs otherwise).
select extensions.similarity('a', 'a');

create or replace function hts_rag.hts_rag_trgm_subject(p_subject text)
returns text
language sql
immutable
strict
parallel safe
set search_path to ''
as $function$
  select btrim(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          lower(p_subject),
          '^(?:re:\s*)?(?:the\s+)?(?:(?:tariff\s+)?(?:re)?classif(?:ication|ications|ied)\s+(?:(?:and|of)\s+)?)+',
          ''
        ),
        '\m(?:tariff\s+)?(?:re)?classif(?:ication|ications|ied)\M',
        ' / ',
        'g'
      ),
      '\s+',
      ' ',
      'g'
    )
  )
$function$;

comment on function hts_rag.hts_rag_trgm_subject(text) is
  'Normalize CBP ruling subject lines for trigram matching by stripping leading and mid-subject classification boilerplate without merging adjacent words. popcre/shared-db#7269.';

revoke all on function hts_rag.hts_rag_trgm_subject(text) from public, anon, authenticated;
grant execute on function hts_rag.hts_rag_trgm_subject(text) to service_role, designflow_hts_prod_runtime, designflow_hts_alsand_runtime, designflow_hts_prod_worker, designflow_hts_alsand_worker;

-- Keep hts_rag_rulings_subject_trgm_active_idx intact; add partial GiST index
-- over the boilerplate-stripped subject for KNN ordering (<->>).
create index if not exists hts_rag_rulings_subject_trgm_gist_idx
  on hts_rag.hts_rag_rulings
  using gist (hts_rag.hts_rag_trgm_subject(subject) extensions.gist_trgm_ops (siglen = 64))
  where effective_status = 'active' and not coalesce(operationally_revoked, false);

create or replace function hts_rag.hts_rag_search_rulings_pass(p_query text, p_tsquery tsquery, p_query_embedding extensions.halfvec, p_scope_chapters text[])
 RETURNS TABLE(ruling_number text, fts_rank integer, trgm_rank integer, vector_rank integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
 SET "pg_trgm.word_similarity_threshold" TO '0.4'
AS $function$
  with recursive scope as materialized (
    select distinct c.ruling_number
    from hts_rag.hts_rag_ruling_codes c
    where p_scope_chapters is not null and c.role = 'held' and left(c.code, 2) = any (p_scope_chapters)
  ),
  scope_is_large as materialized (
    select p_scope_chapters is not null and exists (select 1 from scope offset 2500 limit 1) as v
  ),
  -- The query's distinct stems (at most 8). The full-text pass matches rulings that
  -- contain all of them, or at least half of them, instead of any one of them: an OR of
  -- every word matched ~16k rulings for a 4-word query, and ranking that many read
  -- thousands of pages from disk once the cache was cold (98-120 s per call, #5305).
  lex as materialized (
    select w, row_number() over (order by w) as i
    from (select w from unnest(tsvector_to_array(to_tsvector('english'::regconfig, coalesce(p_query, '')))) w
          where p_tsquery is not null order by w limit 8) x
  ),
  need as materialized (
    select greatest(1, ceil(count(*) / 2.0))::integer as k, count(*)::integer as n from lex
  ),
  combo (last_i, n, expr) as (
    select l.i, 1, quote_literal(l.w) from lex l
    union all
    select l.i, c.n + 1, c.expr || ' & ' || quote_literal(l.w)
    from combo c join lex l on l.i > c.last_i
    where c.n < (select k from need)
  ),
  ftsq as materialized (
    select (select string_agg(quote_literal(l.w), ' & ')::tsquery from lex l) as all_q,
           (select string_agg('(' || c.expr || ')', ' | ')::tsquery from combo c where c.n = (select k from need)) as most_q
  ),
  -- Every candidate costs one heap page, and on a cold cache each page is a disk
  -- read, so the pass reads at most 300 rulings: those holding every stem first,
  -- then rulings holding half the stems only to fill the remainder (#5305).
  all_hits as materialized (
    select r.ruling_number, r.subject, r.ruling_date, true as all_words
    from hts_rag.hts_rag_rulings r
    where r.effective_status = 'active' and not coalesce(r.operationally_revoked, false)
      and r.search_tsv @@ (select all_q from ftsq)
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_scope_labels l
        where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
          and l.in_scope = false
      )
      and (p_scope_chapters is null or r.ruling_number in (select s.ruling_number from scope s))
    limit 300
  ),
  most_hits as (
    select r.ruling_number, r.subject, r.ruling_date, false as all_words
    from hts_rag.hts_rag_rulings r
    where (select count(*) from all_hits) < 300
      and r.effective_status = 'active' and not coalesce(r.operationally_revoked, false)
      and r.search_tsv @@ (select most_q from ftsq)
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_scope_labels l
        where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
          and l.in_scope = false
      )
      and r.ruling_number not in (select a.ruling_number from all_hits a)
      and (p_scope_chapters is null or r.ruling_number in (select s.ruling_number from scope s))
    limit (select 300 - count(*) from all_hits)
  ),
  fts_hits as (
    select * from all_hits
    union all
    select * from most_hits
  ),
  -- Rank by the subject line, not the TOASTed full-text vector: rulings holding every
  -- word first, then subject relevance, then the newest.
  fts as (
    select f.ruling_number,
           row_number() over (order by f.all_words desc,
                                       ts_rank(to_tsvector('english'::regconfig, coalesce(f.subject, '')), p_tsquery) desc,
                                       f.ruling_date desc nulls last, f.ruling_number)::integer as rnk
    from fts_hits f
    order by rnk
    limit 200
  ),
  -- Trigram retrieval splits into three mutually exclusive branches so unscoped and
  -- large-chapter queries use the GiST KNN index (<->> with FETCH FIRST 200 WITH TIES)
  -- over boilerplate-stripped subjects, while small-chapter scopes probe directly.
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

comment on function hts_rag.hts_rag_search_rulings_pass(text, tsquery, extensions.halfvec, text[]) is
  'Internal: one pass of hts_rag_search_rulings (three ranked lists, at most 200 rulings each). designflow-backend#254.';

revoke all on function hts_rag.hts_rag_search_rulings_pass(text, tsquery, extensions.halfvec, text[])
  from public, anon, authenticated, service_role,
       designflow_hts_prod_runtime, designflow_hts_alsand_runtime,
       designflow_hts_prod_worker, designflow_hts_alsand_worker;
