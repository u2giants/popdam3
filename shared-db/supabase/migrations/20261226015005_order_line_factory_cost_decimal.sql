-- Claim #7934 (popcre/designflow-frontend#939, Task 8): ColdLion's factory cost on
-- an order line has up to 4 decimals (1.65). "ProdCost" was a whole-number column,
-- so a stored cost would be rounded. numeric keeps it exactly, as
-- coldlion.prod_detail.prod_cost already does.
-- dflow_prod is live DesignFlow; plm is DesignFlow sandbox and development.
-- The column is empty on live in both. No view, function or trigger uses it, and
-- no permission changes. Whole numbers convert exactly.
-- Rollback (forward fix): alter the column back to integer, which rounds the cents.
-- derived-from: none

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table dflow_prod."ProdOrderDetail" alter column "ProdCost" type numeric;
alter table plm."ProdOrderDetail" alter column "ProdCost" type numeric;

comment on column dflow_prod."ProdOrderDetail"."ProdCost" is
  'Factory cost per unit from ColdLion. Shown only to sourcing, Emma Li, Yuchen Zhou and administrators (docs/business-rules/rfq-pricing.md).';
comment on column plm."ProdOrderDetail"."ProdCost" is
  'Factory cost per unit from ColdLion. Shown only to sourcing, Emma Li, Yuchen Zhou and administrators (docs/business-rules/rfq-pricing.md).';

commit;
