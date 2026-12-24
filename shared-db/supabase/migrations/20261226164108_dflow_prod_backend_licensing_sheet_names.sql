-- Claim #8177. Work issue popcre/designflow-backend#845: staff attach licensing
-- sheets to licensing feedback, so the live backend (the only service that can
-- read a PDF) needs that entry's files, and stores the art file names it reads
-- on the file's own element of the attachments array.
-- Owner approval (GATEKEEPER rule 1): Albert Hazan, 2026-12-24, "do what you both
-- agree on", for the change agreed with GLM and recorded on that issue.
-- Adds one permission: update of attachments. The backend already reads this table's
-- columns (20261225120302). No row security on this table, no data written.
-- derived-from: none
-- Rollback (forward fix):
--   revoke update (attachments) on dflow_prod."licensingStatus" from designflow_prod_backend_grants;

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

grant update (attachments)
  on dflow_prod."licensingStatus" to designflow_prod_backend_grants;

commit;
