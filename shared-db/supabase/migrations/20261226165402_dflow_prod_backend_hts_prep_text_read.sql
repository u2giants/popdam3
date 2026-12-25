-- #8156: DesignFlow's live backend prepares customs-code searches from the text
-- of an art piece or style review, and could not read either table.
-- Read only, and only the columns the backend selects.
-- Approved by the owner 2026-12-24 (question Q76).
-- derived-from: none
-- Rollback (forward fix):
--   revoke select (id, art_description) on dflow_prod.art_piece from designflow_prod_backend_grants;
--   revoke select (id, description) on dflow_prod.style_review from designflow_prod_backend_grants;

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

grant select (id, art_description) on dflow_prod.art_piece to designflow_prod_backend_grants;
grant select (id, description) on dflow_prod.style_review to designflow_prod_backend_grants;

commit;
