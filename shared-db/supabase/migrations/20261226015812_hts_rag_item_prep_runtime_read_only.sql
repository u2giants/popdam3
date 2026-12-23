-- #7914 (review finding on #7913): 20261226014704 let the two HTS web runtime
-- logins, which are read-only everywhere else in hts_rag, insert and update the
-- item prep caches and the maintenance leases and corpus generation clock.
-- Every real write to these three tables is made by the HTS worker logins, so
-- only the runtime write grants are removed. Reads, the workers, service_role,
-- ai_readonly_reader and the row-security policies are unchanged.
-- derived-from: none
set lock_timeout = '5s';

revoke insert, update on table
  hts_rag.hts_item_observations,
  hts_rag.hts_item_candidate_cache,
  hts_rag.hts_maintenance_jobs
  from designflow_hts_alsand_runtime, designflow_hts_prod_runtime;
