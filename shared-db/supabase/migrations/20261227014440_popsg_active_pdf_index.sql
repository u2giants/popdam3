-- derived-from: none
-- u2giants/popdam3#2634: public.claim_style_guide_pdf_text looks for active PDFs
-- without an extraction row. Only about 4,400 of 310,000 rows are active PDFs, but
-- no index says which, so every claim reads the whole table in id order. Once the
-- table has left memory the claim passes its 8-second limit (four of four calls
-- failed on 2026-12-26 between 8:10 and 8:12 PM EST).
-- The predicate repeats the function's own expression, so the planner can use it.
-- Rollback: a new migration with `drop index if exists public.idx_sgf_active_pdf_ids;`
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

create index if not exists idx_sgf_active_pdf_ids
  on public.style_guide_files using btree (id)
  where is_active and lower(coalesce(file_extension, '')) in ('pdf', '.pdf');

commit;
