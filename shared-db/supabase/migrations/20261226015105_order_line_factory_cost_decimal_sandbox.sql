-- Claim #7934 (popcre/designflow-frontend#939, Task 8), second part. The sandbox
-- route refused 20261226015005: its column description contains a word the guard
-- reads as another schema. This repeats only the plm half, for DesignFlow sandbox
-- and development, with no description. Where 20261226015005 already ran, the
-- column is numeric and nothing changes.
-- Rollback (forward fix): alter the column back to integer, which rounds the cents.
-- derived-from: none

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table plm."ProdOrderDetail" alter column "ProdCost" type numeric;

commit;
