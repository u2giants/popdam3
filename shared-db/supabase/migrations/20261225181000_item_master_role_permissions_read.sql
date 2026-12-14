-- Claim #7694. Live Item Library "Send To Carlos" fails with
-- "permission denied for table RolePermissions" (SYS-SR-03): designflow-item-master
-- runs as designflow_prod_item_master_runtime and reads approvers and per-user
-- feature permissions from dflow_prod."RolePermissions" JOIN dflow_prod."UIElements".
-- Grant SELECT only; never INSERT, UPDATE or DELETE.
-- Guarded: dflow_prod exists only where DesignFlow runs.
-- derived-from: none

do $g$
begin
  if exists (select 1 from pg_roles where rolname = 'designflow_prod_item_master_grants')
     and to_regclass('dflow_prod."RolePermissions"') is not null
     and to_regclass('dflow_prod."UIElements"') is not null then
    grant select on table dflow_prod."RolePermissions" to designflow_prod_item_master_grants;
    grant select on table dflow_prod."UIElements" to designflow_prod_item_master_grants;

    if not (has_table_privilege('designflow_prod_item_master_runtime', 'dflow_prod."RolePermissions"', 'select')
        and has_table_privilege('designflow_prod_item_master_runtime', 'dflow_prod."UIElements"', 'select')) then
      raise exception '#7694 post-check: item-master runtime cannot read RolePermissions/UIElements';
    end if;
    if has_table_privilege('designflow_prod_item_master_runtime', 'dflow_prod."RolePermissions"', 'insert')
       or has_table_privilege('designflow_prod_item_master_runtime', 'dflow_prod."RolePermissions"', 'update')
       or has_table_privilege('designflow_prod_item_master_runtime', 'dflow_prod."RolePermissions"', 'delete') then
      raise exception '#7694 post-check: item-master runtime must not write RolePermissions';
    end if;
  end if;
end
$g$;
