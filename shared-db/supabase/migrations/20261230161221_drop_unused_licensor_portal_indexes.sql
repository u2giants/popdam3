-- derived-from: none
-- #8161: drop 4 plm indexes that nothing uses. About 100 MB.
--
-- Proof, read on production December 30, 2026, 10:23 AM EST: 0 uses from December 14, 5:42 PM
-- to December 25, 2:01 AM EST and 0 from December 26, 6:30 PM EST on, 14 days in all. None
-- enforces a unique rule or serves a foreign key. No production function, view or access rule,
-- and no query in the application repositories, can use them:
--   nbcu_asset.raw                    the loader writes it; no query searches inside it.
--   nbcu_asset.file_name              file names are matched on sku_sg_file_key, which has its own
--   dcp_asset lower(file_name)        index on both tables.
--   dcp_metadata_asset                (dcp_asset_id, normalized_hash): nothing compares hashes, and
--                                     idx_dcp_metadata_asset_asset still finds an asset's runs.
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
      ('plm.idx_nbcu_asset_raw_gin', $def$CREATE INDEX idx_nbcu_asset_raw_gin ON plm.nbcu_asset USING gin (raw)$def$),
      ('plm.idx_nbcu_asset_file_name', $def$CREATE INDEX idx_nbcu_asset_file_name ON plm.nbcu_asset USING btree (file_name)$def$),
      ('plm.idx_dcp_metadata_asset_normalized_hash', $def$CREATE INDEX idx_dcp_metadata_asset_normalized_hash ON plm.dcp_metadata_asset USING btree (dcp_asset_id, normalized_hash) WHERE (normalized_hash IS NOT NULL)$def$),
      ('plm.idx_dcp_asset_file_name_lower', $def$CREATE INDEX idx_dcp_asset_file_name_lower ON plm.dcp_asset USING btree (lower(file_name))$def$)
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

drop index if exists plm.idx_nbcu_asset_raw_gin;
drop index if exists plm.idx_nbcu_asset_file_name;
drop index if exists plm.idx_dcp_metadata_asset_normalized_hash;
drop index if exists plm.idx_dcp_asset_file_name_lower;

commit;
