-- derived-from: none
-- #8161: drop 10 public indexes that nothing uses. About 171 MB.
--
-- Proof, read on production December 30, 2026, 10:23 AM EST: 0 uses from December 14, 5:42 PM
-- to December 25, 2:01 AM EST and 0 from December 26, 6:30 PM EST on, 14 days in all. None
-- enforces a unique rule or serves a foreign key. No production function, view or access rule,
-- and no query in the application repositories, can use them:
--   style_guide_search_documents (4)  the retry state they index moved to the jobs table in
--                                     20261106153730; the claim now uses
--                                     idx_sg_search_documents_image_claim.
--   style_guide_files (2)             tag and name columns that are written and shown, never
--                                     searched here: search reads style_guide_search_documents.
--                                     No update of this table is HOT, so each of its 732,000
--                                     updates in 3.7 days also wrote both of these.
--   pdf_text_samples, style_groups    the old 'simple' word search. Its functions now call
--                                     search_dam_documents (same case as 20261225050100).
--   style_tracker_rows                no query searches inside row_data by containment.
--   style_guide_tags                  no query matches display_name by pattern.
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
      ('public.idx_sg_search_documents_claim_pending', $def$CREATE INDEX idx_sg_search_documents_claim_pending ON public.style_guide_search_documents USING btree (document_updated_at, style_guide_file_id) INCLUDE (thumbnail_url, embedding_next_retry_at, embedding_lease_expires_at) WHERE (is_active AND (content_sha256 IS NOT NULL) AND (embedding IS NULL) AND (embedding_attempts < embedding_max_attempts) AND (embedding_error_category IS DISTINCT FROM 'permanent'::text))$def$),
      ('public.idx_sg_search_documents_meter_pending', $def$CREATE INDEX idx_sg_search_documents_meter_pending ON public.style_guide_search_documents USING btree (document_updated_at, style_guide_file_id) WHERE (is_active AND (content_sha256 IS NOT NULL) AND (embedding IS NULL) AND (embedding_attempts < embedding_max_attempts) AND (embedding_error_category IS DISTINCT FROM 'permanent'::text))$def$),
      ('public.idx_sg_search_documents_meter_errored', $def$CREATE INDEX idx_sg_search_documents_meter_errored ON public.style_guide_search_documents USING btree (style_guide_file_id) WHERE (embedding_error IS NOT NULL)$def$),
      ('public.idx_sg_search_documents_meter_exhausted', $def$CREATE INDEX idx_sg_search_documents_meter_exhausted ON public.style_guide_search_documents USING btree (style_guide_file_id) WHERE ((embedding IS NULL) AND ((embedding_attempts >= embedding_max_attempts) OR (embedding_error_category = 'permanent'::text)))$def$),
      ('public.idx_pdf_text_samples_extracted_text_search', $def$CREATE INDEX idx_pdf_text_samples_extracted_text_search ON public.pdf_text_samples USING gin (to_tsvector('simple'::regconfig, COALESCE(extracted_text, ''::text))) WHERE (extracted_text IS NOT NULL)$def$),
      ('public.idx_style_tracker_rows_row_data_gin', $def$CREATE INDEX idx_style_tracker_rows_row_data_gin ON public.style_tracker_rows USING gin (row_data)$def$),
      ('public.idx_style_groups_full_text_search', $def$CREATE INDEX idx_style_groups_full_text_search ON public.style_groups USING gin (to_tsvector('simple'::regconfig, ((((((((((((((COALESCE(sku, ''::text) || ' '::text) || COALESCE(folder_path, ''::text)) || ' '::text) || COALESCE(cover_description, ''::text)) || ' '::text) || COALESCE(customer, ''::text)) || ' '::text) || COALESCE(program, ''::text)) || ' '::text) || COALESCE(licensor_name, ''::text)) || ' '::text) || COALESCE(property_name, ''::text)) || ' '::text) || COALESCE(product_category, ''::text))))$def$),
      ('public.idx_style_guide_tags_display_trgm', $def$CREATE INDEX idx_style_guide_tags_display_trgm ON public.style_guide_tags USING gin (display_name extensions.gin_trgm_ops)$def$),
      ('public.idx_style_guide_files_tag_names', $def$CREATE INDEX idx_style_guide_files_tag_names ON public.style_guide_files USING gin (tag_names)$def$),
      ('public.idx_sgf_normalized_name', $def$CREATE INDEX idx_sgf_normalized_name ON public.style_guide_files USING btree (normalized_name)$def$)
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

drop index if exists public.idx_sg_search_documents_claim_pending;
drop index if exists public.idx_sg_search_documents_meter_pending;
drop index if exists public.idx_sg_search_documents_meter_errored;
drop index if exists public.idx_sg_search_documents_meter_exhausted;
drop index if exists public.idx_pdf_text_samples_extracted_text_search;
drop index if exists public.idx_style_tracker_rows_row_data_gin;
drop index if exists public.idx_style_groups_full_text_search;
drop index if exists public.idx_style_guide_tags_display_trgm;
drop index if exists public.idx_style_guide_files_tag_names;
drop index if exists public.idx_sgf_normalized_name;

commit;
