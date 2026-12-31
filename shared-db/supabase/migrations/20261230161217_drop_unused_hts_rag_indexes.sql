-- derived-from: none
-- #8161: drop 4 hts_rag indexes that nothing uses. About 520 MB.
--
-- Proof, read on production December 30, 2026, 10:23 AM EST: 0 uses from December 14, 5:42 PM
-- to December 25, 2:01 AM EST and 0 from December 26, 6:30 PM EST on, 14 days in all. None
-- enforces a unique rule or serves a foreign key. No production function, view or access rule,
-- and no query in the application repositories, can use them:
--   ruling_sentences.text_hash        quotes are matched to a sentence in the application, from
--                                     one ruling's rows, which the primary key finds.
--   rulings.lower(subject)            every search function matches hts_rag_trgm_subject(subject),
--                                     which has its own index since 20261225152605.
--   ruling_products.plain_phrase      products are found by whole words or by meaning; both have
--                                     their own index.
--   ruling_codes (code, role)         codes are read by ruling, or by chapter through
--                                     hts_rag_ruling_codes_held_chapter_idx.
--
-- Evidence and the indexes that stay: docs/verification/database-efficiency/20261230T152309Z/.
--
-- The migration runner is transactional, so the drops are not CONCURRENTLY (precedent
-- 20261226170012). A drop is a catalog change that needs its table for a moment; lock_timeout
-- makes it give up rather than queue behind long work.
--
-- ROLLBACK: a forward migration with the exact definitions in the list below.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- Refuse to drop an index that is no longer the one that was judged.
do $judged$
declare
  p record;
  v_path text := current_setting('search_path');
begin
  -- Definitions are compared with every name written out in full.
  perform set_config('search_path', '', true);
  for p in
    select * from (values
      ('hts_rag.hts_rag_ruling_sentences_hash_idx', $def$CREATE INDEX hts_rag_ruling_sentences_hash_idx ON hts_rag.hts_rag_ruling_sentences USING btree (text_hash)$def$),
      ('hts_rag.hts_rag_rulings_subject_trgm_active_idx', $def$CREATE INDEX hts_rag_rulings_subject_trgm_active_idx ON hts_rag.hts_rag_rulings USING gin (lower(subject) extensions.gin_trgm_ops) WHERE (effective_status = 'active'::text)$def$),
      ('hts_rag.hts_rag_ruling_products_phrase_trgm_idx', $def$CREATE INDEX hts_rag_ruling_products_phrase_trgm_idx ON hts_rag.hts_rag_ruling_products USING gin (plain_phrase extensions.gin_trgm_ops) WHERE ((effective_status = 'active'::text) AND (review_state = 'trusted'::text))$def$),
      ('hts_rag.hts_rag_ruling_codes_code_role_idx', $def$CREATE INDEX hts_rag_ruling_codes_code_role_idx ON hts_rag.hts_rag_ruling_codes USING btree (code, role)$def$)
    ) as judged(index_name, definition)
    where to_regclass(judged.index_name) is not null
  loop
    if pg_get_indexdef(to_regclass(p.index_name)) <> p.definition then
      raise exception '#8161: % is not the index that was judged: %',
        p.index_name, pg_get_indexdef(to_regclass(p.index_name));
    end if;
  end loop;
  perform set_config('search_path', v_path, true);
end
$judged$;

drop index if exists hts_rag.hts_rag_ruling_sentences_hash_idx;
drop index if exists hts_rag.hts_rag_rulings_subject_trgm_active_idx;
drop index if exists hts_rag.hts_rag_ruling_products_phrase_trgm_idx;
drop index if exists hts_rag.hts_rag_ruling_codes_code_role_idx;

commit;
