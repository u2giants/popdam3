-- derived-from: none
-- #8162 step 4: drop six indexes whose columns are the first columns of a wider index that
-- does the same work. About 77 MB, 42 MB of it on public.asset_tags.
--
-- Measured on production December 25, 2026 (medians; the method and the seven overlaps that
-- stay are on the issue):
--   public.asset_tags        1,000 pictures' tags 58.8 -> 58.9 ms; first read of 300 fresh
--                            pictures 1,804 -> 1,863 ms. Plans and costs are unchanged with
--                            the index hidden on preview.
--   dcp property             the property reads already use the wider index; no use of this
--                            one since December 14.
--   dcp runs, pmt element,   one to three distinct values per snapshot table. Reads already
--   nbcu capture             use the wider index; no use since December 14.
-- Every foreign key on these columns stays covered by the wider index.
--
-- Transactional, not CONCURRENTLY, because of the migration runner (precedent
-- 20261225050100). asset_tags is the busy table, so it comes last.
--
-- ROLLBACK: a forward migration with these exact definitions.
--   CREATE INDEX idx_nbcu_asset_capture ON plm.nbcu_asset (capture_id);
--   CREATE INDEX idx_pmt_amv_element ON plm.pmt_asset_metadata_value (capture_id, metadata_element_id);
--   CREATE INDEX idx_dcp_asset_property_obs_run ON plm.dcp_asset_property_observation (metadata_run_id);
--   CREATE INDEX idx_dcp_asset_property_obs_property ON plm.dcp_asset_property_observation (dcp_property_id);
--   CREATE INDEX idx_dcp_asset_term_obs_run ON plm.dcp_asset_term_observation (metadata_run_id);
--   CREATE INDEX idx_asset_tags_asset_id ON public.asset_tags (asset_id);

begin;

set local lock_timeout = '5s';

-- Refuse to drop anything the named wider index does not fully cover.
do $covered$
declare
  p record;
begin
  for p in
    select * from (values
      ('plm.idx_nbcu_asset_capture', 'plm.nbcu_asset_pkey'),
      ('plm.idx_pmt_amv_element', 'plm.idx_pmt_amv_element_display'),
      ('plm.idx_dcp_asset_property_obs_run', 'plm.dcp_asset_property_obs_pkey'),
      ('plm.idx_dcp_asset_property_obs_property', 'plm.idx_dcp_asset_property_obs_property_asset'),
      ('plm.idx_dcp_asset_term_obs_run', 'plm.dcp_asset_term_obs_pkey'),
      ('public.idx_asset_tags_asset_id', 'public.asset_tags_asset_id_tag_key')
    ) as pairs(narrow_name, wide_name)
    where to_regclass(pairs.narrow_name) is not null
  loop
    if not exists (
      select 1
        from pg_index n
        join pg_class nc on nc.oid = n.indexrelid
        join pg_index w on w.indrelid = n.indrelid and w.indexrelid = to_regclass(p.wide_name)
        join pg_class wc on wc.oid = w.indexrelid
       where n.indexrelid = to_regclass(p.narrow_name)
         and not n.indisunique and n.indpred is null and n.indexprs is null
         and w.indisvalid and w.indisready and w.indpred is null and w.indexprs is null
         and wc.relam = nc.relam
         and w.indnkeyatts > n.indnkeyatts
         and not exists (
           select 1 from generate_series(0, n.indnkeyatts - 1) k
            where w.indkey[k] <> n.indkey[k] or w.indclass[k] <> n.indclass[k]
               or w.indcollation[k] <> n.indcollation[k] or w.indoption[k] <> n.indoption[k])
    ) then
      raise exception '#8162: % is not covered by a valid %', p.narrow_name, p.wide_name;
    end if;
  end loop;
end
$covered$;

drop index if exists plm.idx_nbcu_asset_capture;
drop index if exists plm.idx_pmt_amv_element;
drop index if exists plm.idx_dcp_asset_property_obs_run;
drop index if exists plm.idx_dcp_asset_property_obs_property;
drop index if exists plm.idx_dcp_asset_term_obs_run;
drop index if exists public.idx_asset_tags_asset_id;

commit;
