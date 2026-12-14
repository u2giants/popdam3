-- Claim #7694 (second gap). Live "Send To Carlos" now fails with
-- "permission denied for table user_notification": designflow-item-master
-- (designflow_prod_item_master_runtime) notifies the approvers by inserting into
-- dflow_prod.user_notification. Grant SELECT, INSERT only; never UPDATE or DELETE.
-- id is GENERATED ALWAYS AS IDENTITY, so no sequence grant. No RLS on the table.
-- Guarded: dflow_prod exists only where DesignFlow runs.
-- derived-from: none

do $g$
begin
  if exists (select 1 from pg_roles where rolname = 'designflow_prod_item_master_grants')
     and to_regclass('dflow_prod.user_notification') is not null then
    grant select, insert on table dflow_prod.user_notification to designflow_prod_item_master_grants;

    if not (has_table_privilege('designflow_prod_item_master_runtime', 'dflow_prod.user_notification', 'select')
        and has_table_privilege('designflow_prod_item_master_runtime', 'dflow_prod.user_notification', 'insert')) then
      raise exception '#7694 post-check: item-master runtime cannot write dflow_prod.user_notification';
    end if;
    if has_table_privilege('designflow_prod_item_master_runtime', 'dflow_prod.user_notification', 'update')
       or has_table_privilege('designflow_prod_item_master_runtime', 'dflow_prod.user_notification', 'delete') then
      raise exception '#7694 post-check: item-master runtime must not UPDATE or DELETE dflow_prod.user_notification';
    end if;
  end if;
end
$g$;
