-- Issue #5447 (claim #7567): the HTS classification jobs run under the worker
-- logins, not the runtime logins, so they could not read the view added in
-- 20261225164103 (live proof 2026-12-09: "permission denied for view
-- pop_filed_customs_entry" as designflow_hts_alsand_worker). Read-only grant.
-- derived-from: none
grant select on hts_rag.pop_filed_customs_entry to designflow_hts_prod_worker, designflow_hts_alsand_worker;
