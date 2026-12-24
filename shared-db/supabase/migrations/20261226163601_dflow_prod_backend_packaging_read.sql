-- #4253 (popcre/designflow-data-syncing#356, phase 2 item 4): DesignFlow's live
-- backend reads the one shared packaging list. Until now it served a fixed copy
-- of 25 names, so "PVC Boxes", added 2026-12-02, could not be picked.
-- Read only, and only the two columns the backend selects.
-- derived-from: none
-- Rollback (forward fix):
--   drop policy if exists dflow_prod_backend_read on core.packaging_type;
--   revoke select (name, status) on core.packaging_type from designflow_prod_backend_grants;

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

grant select (name, status) on core.packaging_type to designflow_prod_backend_grants;

drop policy if exists dflow_prod_backend_read on core.packaging_type;
create policy dflow_prod_backend_read on core.packaging_type
  for select to designflow_prod_backend_grants using (true);

commit;
