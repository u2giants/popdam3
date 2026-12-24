-- Read-only. PDF and .ai records whose file was not at the recorded path on
-- their last read. Save as CSV and compare with an edgesynology1 file index; see
-- docs/KNOWN_QUIRKS.md "PDFs missing at their recorded path".
-- Both error channels are shown: either one may carry the ENOENT (#849).
select a.id as asset_id, a.file_type, a.filename, a.relative_path, a.file_size, a.modified_at, a.quick_hash,
       s.extraction_error, s.indra_rescan_error
from public.pdf_text_samples s
join public.assets a on a.id = s.asset_id
where coalesce(a.is_deleted, false) = false
  and (s.indra_rescan_error ilike 'ENOENT%' or s.extraction_error ilike 'ENOENT%')
order by a.file_type, a.relative_path;
