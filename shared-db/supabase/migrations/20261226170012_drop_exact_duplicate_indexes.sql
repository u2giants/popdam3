-- derived-from: none
-- #8162: drop twelve plain indexes that are exact copies of another index on the same table.
--
-- Each has a twin with the same method, columns, order, operator classes, collations,
-- expressions and predicate. The twin stays; nine of the twelve twins also enforce a unique
-- rule. Reads lose nothing, and every write maintains one index less.
--
-- Read on production December 25, 2026, 8:15 AM EST: all twelve pairs identical, all twins
-- valid, no foreign key depends on a dropped copy. About 6.4 MB.
--
-- The migration runner is transactional, so the drops are not CONCURRENTLY (precedent
-- 20261225050100). A drop is a catalog change that needs its table for a moment;
-- lock_timeout makes it give up rather than queue behind long work. The busiest tables
-- come last, so their locks are held for the shortest time.
--
-- dflow_prod.sample_import_row_job_idx is the name preview and rebuilt databases give to
-- production's sample_import_row_import_job_id_row_number_idx.
--
-- ROLLBACK: a forward migration with these exact definitions.
--   CREATE INDEX idx_itemlicenseimage_item ON dflow_prod."itemLicenseImage" (itemheader_id_fk);
--   CREATE INDEX idx_itemlicenseimage_item ON plm."itemLicenseImage" (itemheader_id_fk);
--   CREATE INDEX sample_import_row_import_job_id_row_number_idx ON dflow_prod.sample_import_row (import_job_id, row_number);
--   CREATE INDEX idx_sega_catalog_path ON plm.sega_catalog (capture_id, hierarchy_path);
--   CREATE INDEX idx_wwe_asset_folder_path ON plm.wwe_asset_folder (capture_id, folder_path);
--   CREATE INDEX idx_style_tracker_value_resolution_field_value ON plm.style_tracker_value_resolution (field_key, normalized_value);
--   CREATE INDEX coldlion_window_ledger_scope_idx ON coldlion.window_ledger (endpoint, company_code, division_code, stage_code, window_from);
--   CREATE INDEX idx_scanner_ai_ignores_path ON public.scanner_ai_ignores (relative_path);
--   CREATE INDEX idx_pdf_text_samples_asset_id ON public.pdf_text_samples (asset_id);
--   CREATE INDEX idx_style_tracker_item_bridge_row ON plm.style_tracker_item_bridge (style_tracker_row_id);
--   CREATE INDEX idx_style_groups_sku ON public.style_groups (sku);
--   CREATE INDEX idx_sgf_render_errored ON public.style_guide_files (id) WHERE is_active AND thumbnail_url IS NULL AND thumbnail_error IS NOT NULL;

begin;

set local lock_timeout = '5s';

-- Refuse to drop anything whose named twin is missing, invalid or different.
do $twins$
declare
  p record;
begin
  for p in
    select * from (values
      ('dflow_prod.idx_itemlicenseimage_item', 'dflow_prod."idx_itemLicenseImage_item"'),
      ('plm.idx_itemlicenseimage_item', 'plm."idx_itemLicenseImage_item"'),
      ('dflow_prod.sample_import_row_import_job_id_row_number_idx', 'dflow_prod.sample_import_row_import_job_id_row_number_key'),
      ('dflow_prod.sample_import_row_job_idx', 'dflow_prod.sample_import_row_import_job_id_row_number_key'),
      ('plm.idx_sega_catalog_path', 'plm.sega_catalog_path_uk'),
      ('plm.idx_wwe_asset_folder_path', 'plm.wwe_asset_folder_path_uk'),
      ('plm.idx_style_tracker_value_resolution_field_value', 'plm.style_tracker_value_resolution_unique'),
      ('coldlion.coldlion_window_ledger_scope_idx', 'coldlion.coldlion_window_ledger_identity_unique'),
      ('public.idx_scanner_ai_ignores_path', 'public.scanner_ai_ignores_relative_path_key'),
      ('public.idx_pdf_text_samples_asset_id', 'public.pdf_text_samples_asset_id_unique'),
      ('plm.idx_style_tracker_item_bridge_row', 'plm.style_tracker_item_bridge_row_unique'),
      ('public.idx_style_groups_sku', 'public.style_groups_sku_key'),
      ('public.idx_sgf_render_errored', 'public.idx_sgf_live_missing_error_ids')
    ) as pairs(copy_name, twin_name)
    where to_regclass(pairs.copy_name) is not null
  loop
    if not exists (
      select 1
        from pg_index d
        join pg_class dc on dc.oid = d.indexrelid
        join pg_index t on t.indrelid = d.indrelid and t.indexrelid = to_regclass(p.twin_name)
        join pg_class tc on tc.oid = t.indexrelid
       where d.indexrelid = to_regclass(p.copy_name)
         and not d.indisunique
         and t.indisvalid and t.indisready
         and tc.relam = dc.relam
         and t.indnkeyatts = d.indnkeyatts
         and t.indkey::text = d.indkey::text
         and t.indclass::text = d.indclass::text
         and t.indcollation::text = d.indcollation::text
         and t.indoption::text = d.indoption::text
         and pg_get_expr(t.indexprs, t.indrelid) is not distinct from pg_get_expr(d.indexprs, d.indrelid)
         and pg_get_expr(t.indpred, t.indrelid) is not distinct from pg_get_expr(d.indpred, d.indrelid)
    ) then
      raise exception '#8162: % is not an exact copy of a valid %', p.copy_name, p.twin_name;
    end if;
  end loop;
end
$twins$;

drop index if exists dflow_prod.idx_itemlicenseimage_item;
drop index if exists plm.idx_itemlicenseimage_item;
drop index if exists dflow_prod.sample_import_row_import_job_id_row_number_idx;
drop index if exists dflow_prod.sample_import_row_job_idx;
drop index if exists plm.idx_sega_catalog_path;
drop index if exists plm.idx_wwe_asset_folder_path;
drop index if exists plm.idx_style_tracker_value_resolution_field_value;
drop index if exists coldlion.coldlion_window_ledger_scope_idx;
drop index if exists public.idx_scanner_ai_ignores_path;
drop index if exists public.idx_pdf_text_samples_asset_id;
drop index if exists plm.idx_style_tracker_item_bridge_row;
drop index if exists public.idx_style_groups_sku;
drop index if exists public.idx_sgf_render_errored;

commit;
