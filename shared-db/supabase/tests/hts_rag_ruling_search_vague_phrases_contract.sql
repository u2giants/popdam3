-- Contract for popcre/shared-db#7269 (claim #7279, designflow-item-master#194):
-- hts_rag_trgm_subject strips classification boilerplate, partial GiST trigram index exists,
-- vague/boilerplate-overlapping phrases do not match boilerplate rulings via trgm,
-- both small-scope and large-scope (>2500 held-code rows) branches and Pass-2 widening work,
-- and out-of-scope (scope-labels-v1, in_scope = false) rulings remain excluded.
do $vague_phrase_catalog$
declare
  v_proc record;
  v_role text;
begin
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'hts_rag'
      and tablename = 'hts_rag_rulings'
      and indexname = 'hts_rag_rulings_subject_trgm_gist_idx'
      and indexdef ilike '%USING gist%'
      and indexdef ilike '%WHERE %effective_status%active%operationally_revoked%'
  ) then
    raise exception 'partial GiST trigram index hts_rag_rulings_subject_trgm_gist_idx missing or malformed';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'hts_rag'
      and tablename = 'hts_rag_rulings'
      and indexname = 'hts_rag_rulings_subject_trgm_active_idx'
  ) then
    raise exception 'existing index hts_rag_rulings_subject_trgm_active_idx must remain intact';
  end if;

  select provolatile, proisstrict, proparallel
    into v_proc
  from pg_proc
  where oid = 'hts_rag.hts_rag_trgm_subject(text)'::regprocedure;
  if v_proc.provolatile <> 'i' or not v_proc.proisstrict or v_proc.proparallel <> 's' then
    raise exception 'hts_rag_trgm_subject must be IMMUTABLE STRICT PARALLEL SAFE (got %, %, %)',
      v_proc.provolatile, v_proc.proisstrict, v_proc.proparallel;
  end if;

  if hts_rag.hts_rag_trgm_subject('The tariff classification of a classic group figurine')
       is distinct from 'a classic group figurine' then
    raise exception 'leading boilerplate strip failed: %',
      hts_rag.hts_rag_trgm_subject('The tariff classification of a classic group figurine');
  end if;

  if hts_rag.hts_rag_trgm_subject('Re: The tariff classification and classification of a steel bracket')
       is distinct from 'a steel bracket' then
    raise exception 'multi-prefix boilerplate strip failed: %',
      hts_rag.hts_rag_trgm_subject('Re: The tariff classification and classification of a steel bracket');
  end if;

  if hts_rag.hts_rag_trgm_subject('Application for further review of protest 2704-99-100001; tariff classification of plastic cap')
       is distinct from 'application for further review of protest 2704-99-100001; / of plastic cap' then
    raise exception 'mid-subject boilerplate strip failed: %',
      hts_rag.hts_rag_trgm_subject('Application for further review of protest 2704-99-100001; tariff classification of plastic cap');
  end if;

  if hts_rag.hts_rag_trgm_subject('alpha classification beta') is distinct from 'alpha / beta'
     or hts_rag.hts_rag_trgm_subject('alpha classification beta') like '%alpha beta%' then
    raise exception 'adjacent words merged across classification: %',
      hts_rag.hts_rag_trgm_subject('alpha classification beta');
  end if;

  if hts_rag.hts_rag_trgm_subject(null) is not null then
    raise exception 'hts_rag_trgm_subject(null) must be null';
  end if;

  foreach v_role in array array['anon','authenticated'] loop
    if has_function_privilege(v_role, 'hts_rag.hts_rag_trgm_subject(text)', 'EXECUTE') then
      raise exception '% must not execute hts_rag_trgm_subject', v_role;
    end if;
  end loop;
  foreach v_role in array array['service_role','designflow_hts_prod_runtime','designflow_hts_alsand_runtime',
                                'designflow_hts_prod_worker','designflow_hts_alsand_worker'] loop
    if not has_function_privilege(v_role, 'hts_rag.hts_rag_trgm_subject(text)', 'EXECUTE') then
      raise exception '% cannot execute hts_rag_trgm_subject', v_role;
    end if;
  end loop;
end
$vague_phrase_catalog$;

-- Behaviour: boilerplate rejection, vague/compound queries, scope exclusion,
-- small-scope (ch 99) vs large-scope (>2500 held-code rows in ch 98), and Pass-2 widening.
begin;
insert into hts_rag.hts_rag_rulings (ruling_number, subject, full_text, full_text_hash, ruling_date, source_environment, effective_status)
values
  ('ZVP001', 'The tariff classification of a steel bracket',
   'Steel mounting bracket for industrial machinery. The applicable subheading is 9901.00.5000.', 'zvp1', '2026-11-28', 'alsand', 'active'),
  ('ZVP002', 'Application for further review of protest 2704-99-100001; classification of plastic cap',
   'Protest review concerning a molded plastic cap for bottle closure. The applicable subheading is 9902.00.1000.', 'zvp2', '2026-11-28', 'alsand', 'active'),
  ('ZVP003', 'The tariff classification of a classic group figurine',
   'Molded resin classic group figurine collectible. The applicable subheading is 9903.00.1000.', 'zvp3', '2026-11-28', 'alsand', 'active'),
  ('ZVP004', 'The tariff classification of a classic group figurine',
   'Country of origin marking inquiry for a classic group figurine. Subheading 9903.00.2000.', 'zvp4', '2026-11-28', 'alsand', 'active'),
  ('ZVP005', 'The tariff classification of an orb stand',
   'Metal orb stand used for retail display. The applicable subheading is 9904.00.1000.', 'zvp5', '2026-11-28', 'alsand', 'active'),
  ('ZVP006', 'The tariff classification of an orange ornament',
   'Blown glass orange ornament for seasonal decoration. The applicable subheading is 9905.00.1000.', 'zvp6', '2026-11-28', 'alsand', 'active'),
  ('ZVP007', 'The tariff classification of a felt bunting',
   'Sewn textile felt bunting banner. The applicable subheading is 9906.00.1000.', 'zvp7', '2026-11-28', 'alsand', 'active'),
  ('ZVP008', 'The tariff classification of a classic group ornament',
   'Resin classic group ornament for large-scope test. The applicable subheading is 9801.00.0002.', 'zvp8', '2026-11-28', 'alsand', 'active'),
  ('ZVP009', 'The tariff classification of a classic group ornament',
   'Out-of-scope marking inquiry for a classic group ornament. Subheading 9801.00.0003.', 'zvp9', '2026-11-28', 'alsand', 'active');

-- Over 2500 distinct chapter-98 rulings to trigger scope_is_large (trgm_scoped_large).
insert into hts_rag.hts_rag_rulings (ruling_number, subject, full_text, full_text_hash, ruling_date, source_environment, effective_status)
select 'ZVC' || lpad(g::text, 4, '0'),
       'The tariff classification of a synthetic test widget',
       'Synthetic fixture widget ' || g::text || ' for large chapter scope.',
       'zvc' || g::text,
       '2020-01-01'::date,
       'alsand',
       'active'
from generate_series(1, 2505) g;

insert into hts_rag.hts_rag_ruling_codes (ruling_number, code, role, extract_version, source_environment)
values
  ('ZVP001', '9901.00.5000', 'held', 'parse-v1', 'alsand'),
  ('ZVP002', '9902.00.1000', 'held', 'parse-v1', 'alsand'),
  ('ZVP003', '9903.00.1000', 'held', 'parse-v1', 'alsand'),
  ('ZVP004', '9903.00.2000', 'held', 'parse-v1', 'alsand'),
  ('ZVP005', '9904.00.1000', 'held', 'parse-v1', 'alsand'),
  ('ZVP006', '9905.00.1000', 'held', 'parse-v1', 'alsand'),
  ('ZVP007', '9906.00.1000', 'held', 'parse-v1', 'alsand'),
  ('ZVP008', '9801.00.0002', 'held', 'parse-v1', 'alsand'),
  ('ZVP009', '9801.00.0003', 'held', 'parse-v1', 'alsand');

insert into hts_rag.hts_rag_ruling_codes (ruling_number, code, role, extract_version, source_environment)
select 'ZVC' || lpad(g::text, 4, '0'), '9801.00.0001', 'held', 'parse-v1', 'alsand'
from generate_series(1, 2505) g;

insert into hts_rag.hts_rag_ruling_scope_labels (ruling_number, label_version, scope_label, in_scope, method, source_environment)
values
  ('ZVP004', 'scope-labels-v1', 'marking', false, 'rule', 'alsand'),
  ('ZVP009', 'scope-labels-v1', 'marking', false, 'rule', 'alsand');

grant designflow_hts_alsand_runtime to postgres;
set local role designflow_hts_alsand_runtime;
do $vague_phrase_behaviour$
declare
  v_phrase text;
  v_trgm_hits text[];
  v_all_hits text[];
  v_pass2_hits text[];
begin
  -- Unscoped (trgm_unscoped) and small-scope chapter 99 (trgm_scoped_small):
  -- vague/compound "classic" queries match ZVP003 via trgm, never ZVP001/ZVP002 boilerplate
  -- or out-of-scope ZVP004.
  foreach v_phrase in array array['classic group', 'classicgroup', 'classic-group', 'can classic'] loop
    select array_agg(s.ruling_number) filter (where s.trgm_rank is not null),
           array_agg(s.ruling_number)
      into v_trgm_hits, v_all_hits
    from hts_rag.hts_rag_search_rulings(v_phrase, array['99'], 50, null, 1) s
    where s.ruling_number like 'ZVP%';
    if not ('ZVP003' = any (coalesce(v_trgm_hits, '{}'::text[]))) then
      raise exception 'small-scope (%) trgm missed ZVP003: %', v_phrase, v_trgm_hits;
    end if;
    if 'ZVP001' = any (coalesce(v_all_hits, '{}'::text[]))
       or 'ZVP002' = any (coalesce(v_all_hits, '{}'::text[]))
       or 'ZVP004' = any (coalesce(v_all_hits, '{}'::text[])) then
      raise exception 'small-scope (%) matched boilerplate or out-of-scope ruling: %', v_phrase, v_all_hits;
    end if;

    select array_agg(s.ruling_number) filter (where s.trgm_rank is not null),
           array_agg(s.ruling_number)
      into v_trgm_hits, v_all_hits
    from hts_rag.hts_rag_search_rulings(v_phrase, null, 50) s
    where s.ruling_number like 'ZVP%';
    if not ('ZVP003' = any (coalesce(v_trgm_hits, '{}'::text[])))
       or not ('ZVP008' = any (coalesce(v_trgm_hits, '{}'::text[]))) then
      raise exception 'unscoped (%) trgm missed ZVP003/ZVP008: %', v_phrase, v_trgm_hits;
    end if;
    if 'ZVP001' = any (coalesce(v_all_hits, '{}'::text[]))
       or 'ZVP002' = any (coalesce(v_all_hits, '{}'::text[]))
       or 'ZVP004' = any (coalesce(v_all_hits, '{}'::text[]))
       or 'ZVP009' = any (coalesce(v_all_hits, '{}'::text[])) then
      raise exception 'unscoped (%) matched boilerplate or out-of-scope ruling: %', v_phrase, v_all_hits;
    end if;
  end loop;

  -- Large-scope chapter 98 (>2500 held-code rows -> trgm_scoped_large):
  -- matches ZVP008 via trgm and excludes out-of-scope ZVP009.
  foreach v_phrase in array array['classic group', 'classicgroup', 'classic-group', 'can classic'] loop
    select array_agg(s.ruling_number) filter (where s.trgm_rank is not null),
           array_agg(s.ruling_number)
      into v_trgm_hits, v_all_hits
    from hts_rag.hts_rag_search_rulings(v_phrase, array['98'], 50, null, 1) s
    where s.ruling_number like 'ZVP%';
    if not ('ZVP008' = any (coalesce(v_trgm_hits, '{}'::text[]))) then
      raise exception 'large-scope (%) trgm missed ZVP008: %', v_phrase, v_trgm_hits;
    end if;
    if 'ZVP009' = any (coalesce(v_all_hits, '{}'::text[])) then
      raise exception 'large-scope (%) included out-of-scope ZVP009: %', v_phrase, v_all_hits;
    end if;
  end loop;

  -- Short non-boilerplate phrases: "orb stand" vs unrelated "orange ornament", and "felt bunting".
  select array_agg(s.ruling_number) filter (where s.trgm_rank is not null),
         array_agg(s.ruling_number)
    into v_trgm_hits, v_all_hits
  from hts_rag.hts_rag_search_rulings('orb stand', array['99'], 50, null, 1) s
  where s.ruling_number like 'ZVP%';
  if not ('ZVP005' = any (coalesce(v_trgm_hits, '{}'::text[])))
     or 'ZVP006' = any (coalesce(v_all_hits, '{}'::text[])) then
    raise exception 'orb stand trgm mismatch (trgm %, all %)', v_trgm_hits, v_all_hits;
  end if;

  select array_agg(s.ruling_number) filter (where s.trgm_rank is not null),
         array_agg(s.ruling_number)
    into v_trgm_hits, v_all_hits
  from hts_rag.hts_rag_search_rulings('felt bunting', array['99'], 50, null, 1) s
  where s.ruling_number like 'ZVP%';
  if not ('ZVP007' = any (coalesce(v_trgm_hits, '{}'::text[])))
     or 'ZVP001' = any (coalesce(v_all_hits, '{}'::text[]))
     or 'ZVP002' = any (coalesce(v_all_hits, '{}'::text[]))
     or 'ZVP006' = any (coalesce(v_all_hits, '{}'::text[])) then
    raise exception 'felt bunting trgm mismatch (trgm %, all %)', v_trgm_hits, v_all_hits;
  end if;

  -- Pass-2 widening: empty candidate chapter '97' falls back to pass 2 (trgm_unscoped).
  select array_agg(s.ruling_number) filter (where s.pass = 2 and s.trgm_rank is not null),
         array_agg(s.ruling_number)
    into v_pass2_hits, v_all_hits
  from hts_rag.hts_rag_search_rulings('classic group', array['97'], 50, null, 1) s
  where s.ruling_number like 'ZVP%';
  if not ('ZVP003' = any (coalesce(v_pass2_hits, '{}'::text[])))
     or not ('ZVP008' = any (coalesce(v_pass2_hits, '{}'::text[]))) then
    raise exception 'pass-2 widening missed ZVP003/ZVP008: %', v_pass2_hits;
  end if;
  if 'ZVP001' = any (coalesce(v_all_hits, '{}'::text[]))
     or 'ZVP002' = any (coalesce(v_all_hits, '{}'::text[]))
     or 'ZVP004' = any (coalesce(v_all_hits, '{}'::text[]))
     or 'ZVP009' = any (coalesce(v_all_hits, '{}'::text[])) then
    raise exception 'pass-2 widening included boilerplate or out-of-scope ruling: %', v_all_hits;
  end if;
end
$vague_phrase_behaviour$;
reset role;
rollback;
