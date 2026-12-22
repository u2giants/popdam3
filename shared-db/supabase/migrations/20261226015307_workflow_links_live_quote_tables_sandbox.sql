-- derived-from: none
-- Claim #7948 (popcre/designflow-backend#1044): point the workflow owner and history
-- tables at the live quote and step tables. DesignFlow NON-PRODUCTION project only
-- (sandbox and develop share it); never shared preview or production, which have
-- no dflow copies of these tables.
--
-- Why: 20260904143518 did this and is in the sandbox ledger, but read live
-- (read-only, 2026-12-21) the four links still name the old dflow copies. Quotes
-- made since exist only in plm, so handing one to a team fails on the link.
--
-- NOT VALID: 444 of 524 owner rows and 323 of 343 history rows belong to old
-- quotes that are only in the dflow copy. They are kept as they are.
-- No row changes. Re-running gives the same result.
-- Rollback (forward fix): repeat the block with dflow."RFQItem" / dflow."RFQStep".

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7948/20261226015307 self-check: schema dflow_prod exists here; DesignFlow non-production only'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table dflow.item_user_assignment
  drop constraint if exists item_user_assignment_rfq_item_id_fkey,
  add constraint item_user_assignment_rfq_item_id_fkey
    foreign key (rfq_item_id) references plm."RFQItem"("rfqItem_id")
    on delete cascade not valid;

alter table dflow.item_workflow_action
  drop constraint if exists item_workflow_action_rfq_item_id_fkey,
  drop constraint if exists item_workflow_action_prior_step_id_fkey,
  drop constraint if exists item_workflow_action_new_step_id_fkey,
  add constraint item_workflow_action_rfq_item_id_fkey
    foreign key (rfq_item_id) references plm."RFQItem"("rfqItem_id")
    on delete restrict not valid,
  add constraint item_workflow_action_prior_step_id_fkey
    foreign key (prior_step_id) references plm."RFQStep"("RFQStep_id") not valid,
  add constraint item_workflow_action_new_step_id_fkey
    foreign key (new_step_id) references plm."RFQStep"("RFQStep_id") not valid;

commit;
