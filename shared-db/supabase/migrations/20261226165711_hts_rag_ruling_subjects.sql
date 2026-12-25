-- Customs ruling search: keep each searchable ruling's cleaned subject ready (#7528).
-- derived-from: 20261226013701
--
-- hts_rag_search_rulings_v2 compared the phrase with every ruling subject through
-- a GiST index on hts_rag_trgm_subject(subject). That index is lossy, so each
-- search cleaned thousands of subjects again with three regular expressions and
-- read about 9,000 pages, several seconds when they were not in memory. This
-- small table holds the cleaned subject of every ruling the search may return,
-- and a GIN index answers from a fraction of the pages. The ranking is unchanged.
--
-- The word half of the search, v1, v2_rum and their indexes are untouched.

set lock_timeout = '5s';
set statement_timeout = '5min';

-- Load pg_trgm before the function pins pg_trgm.word_similarity_threshold.
select extensions.similarity('a', 'a');

create table hts_rag.hts_rag_ruling_subjects (
  ruling_number text primary key references hts_rag.hts_rag_rulings(ruling_number) on delete cascade,
  subject_clean text not null,
  ruling_date date
);

comment on table hts_rag.hts_rag_ruling_subjects is
  'Derived: hts_rag_trgm_subject(subject) of every active, not revoked ruling. Written only by the trigger on hts_rag_rulings; read only by hts_rag_search_rulings_pass_v2 (#7528).';

alter table hts_rag.hts_rag_ruling_subjects enable row level security;
revoke all on table hts_rag.hts_rag_ruling_subjects
  from public, anon, authenticated, service_role,
       designflow_hts_prod_runtime, designflow_hts_alsand_runtime,
       designflow_hts_prod_worker, designflow_hts_alsand_worker;

create function hts_rag.hts_rag_sync_ruling_subject()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.subject is not null and new.effective_status = 'active' and not coalesce(new.operationally_revoked, false) then
    insert into hts_rag.hts_rag_ruling_subjects (ruling_number, subject_clean, ruling_date)
    values (new.ruling_number, hts_rag.hts_rag_trgm_subject(new.subject), new.ruling_date)
    on conflict (ruling_number) do update
      set subject_clean = excluded.subject_clean, ruling_date = excluded.ruling_date;
  else
    delete from hts_rag.hts_rag_ruling_subjects s where s.ruling_number = new.ruling_number;
  end if;
  return null;
end
$function$;

revoke all on function hts_rag.hts_rag_sync_ruling_subject() from public, anon, authenticated, service_role;

-- Before the fill: from here on a changed ruling keeps its own row right.
create trigger hts_rag_rulings_sync_subject
  after insert or update of subject, ruling_date, effective_status, operationally_revoked
  on hts_rag.hts_rag_rulings
  for each row execute function hts_rag.hts_rag_sync_ruling_subject();

insert into hts_rag.hts_rag_ruling_subjects (ruling_number, subject_clean, ruling_date)
select r.ruling_number, hts_rag.hts_rag_trgm_subject(r.subject), r.ruling_date
from hts_rag.hts_rag_rulings r
where r.subject is not null and r.effective_status = 'active' and not coalesce(r.operationally_revoked, false);

create index hts_rag_ruling_subjects_trgm_idx
  on hts_rag.hts_rag_ruling_subjects
  using gin (subject_clean extensions.gin_trgm_ops);

analyze hts_rag.hts_rag_ruling_subjects;

create or replace function hts_rag.hts_rag_search_rulings_pass_v2(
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
  with recursive scope as materialized (
    select distinct c.ruling_number
    from hts_rag.hts_rag_ruling_codes c
    where p_scope_chapters is not null and c.role = 'held' and left(c.code, 2) = any (p_scope_chapters)
  ),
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
  all_hits_proj as materialized (
    select r.ruling_number, r.subject, r.ruling_date, true as all_words
    from hts_rag.hts_rag_ruling_search_proj p
    join hts_rag.hts_rag_rulings r on r.ruling_number = p.ruling_number
    where p.search_tsv_clean @@ (select all_q from ftsq)
      and r.effective_status = 'active' and not coalesce(r.operationally_revoked, false)
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_scope_labels l
        where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
          and l.in_scope = false
      )
      and (p_scope_chapters is null or r.ruling_number in (select s.ruling_number from scope s))
    limit 300
  ),
  all_hits_raw as materialized (
    select r.ruling_number, r.subject, r.ruling_date, true as all_words
    from hts_rag.hts_rag_rulings r
    where (select count(*) from all_hits_proj) < 300
      and r.effective_status = 'active' and not coalesce(r.operationally_revoked, false)
      and r.search_tsv @@ (select all_q from ftsq)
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
    limit (select 300 - count(*) from all_hits_proj)
  ),
  all_hits as materialized (
    select * from all_hits_proj
    union all
    select * from all_hits_raw
  ),
  most_hits_proj as materialized (
    select r.ruling_number, r.subject, r.ruling_date, false as all_words
    from hts_rag.hts_rag_ruling_search_proj p
    join hts_rag.hts_rag_rulings r on r.ruling_number = p.ruling_number
    where (select count(*) from all_hits) < 300
      and p.search_tsv_clean @@ (select most_q from ftsq)
      and r.effective_status = 'active' and not coalesce(r.operationally_revoked, false)
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_scope_labels l
        where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
          and l.in_scope = false
      )
      and r.ruling_number not in (select a.ruling_number from all_hits a)
      and (p_scope_chapters is null or r.ruling_number in (select s.ruling_number from scope s))
    limit (select 300 - count(*) from all_hits)
  ),
  most_hits_raw as materialized (
    select r.ruling_number, r.subject, r.ruling_date, false as all_words
    from hts_rag.hts_rag_rulings r
    where (select count(*) from all_hits) + (select count(*) from most_hits_proj) < 300
      and r.effective_status = 'active' and not coalesce(r.operationally_revoked, false)
      and r.search_tsv @@ (select most_q from ftsq)
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_search_proj p
        where p.ruling_number = r.ruling_number
      )
      and not exists (
        select 1 from hts_rag.hts_rag_ruling_scope_labels l
        where l.ruling_number = r.ruling_number and l.label_version = 'scope-labels-v1'
          and l.in_scope = false
      )
      and r.ruling_number not in (select a.ruling_number from all_hits a)
      and (p_scope_chapters is null or r.ruling_number in (select s.ruling_number from scope s))
    limit (select greatest(0, 300 - (select count(*) from all_hits) - (select count(*) from most_hits_proj)))
  ),
  fts_hits as (
    select * from all_hits
    union all
    select * from most_hits_proj
    union all
    select * from most_hits_raw
  ),
  fts as (
    select f.ruling_number,
           row_number() over (order by f.all_words desc,
                                       ts_rank(to_tsvector('english'::regconfig, coalesce(f.subject, '')), p_tsquery) desc,
                                       f.ruling_date desc nulls last, f.ruling_number)::integer as rnk
    from fts_hits f
    order by rnk
    limit 200
  ),
  trgm as (
    -- Only searchable rulings are in the table, each with its subject already cleaned.
    select u.ruling_number,
           row_number() over (order by u.ws desc, u.ruling_date desc nulls last, u.ruling_number)::integer as rnk
    from (
      select s.ruling_number, s.ruling_date,
             extensions.word_similarity(lower(p_query), s.subject_clean) as ws
      from hts_rag.hts_rag_ruling_subjects s
      where p_query <> ''
        and s.subject_clean operator(extensions.%>) lower(p_query)
        and (p_scope_chapters is null or s.ruling_number in (select c.ruling_number from scope c))
        and not exists (
          select 1 from hts_rag.hts_rag_ruling_scope_labels l
          where l.ruling_number = s.ruling_number and l.label_version = 'scope-labels-v1'
            and l.in_scope = false
        )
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
