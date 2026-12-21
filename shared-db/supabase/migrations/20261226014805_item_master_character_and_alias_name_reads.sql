-- Claim #7926: live DesignFlow product naming (designflow-item-master,
-- services/product-description.service.js licensingNames()) reads the character
-- names and the licensor, property and character aliases, and failed with
-- "permission denied for table character". core.licensor and core.property were
-- granted in 20261225180100; these are the other four tables of that query.
-- Column-scoped SELECT on exactly the one column read per table, plus the
-- SELECT policy each table's row security needs. No write.
-- Rollback (forward fix): drop the four dflow_prod_item_master_read policies
-- and revoke the four column grants.
-- derived-from: none

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

grant select (name) on core.character to designflow_prod_item_master_grants;
grant select (alias) on core.character_alias to designflow_prod_item_master_grants;
grant select (alias) on core.property_alias to designflow_prod_item_master_grants;

drop policy if exists dflow_prod_item_master_read on core.character;
create policy dflow_prod_item_master_read on core.character
  for select to designflow_prod_item_master_grants using (true);

drop policy if exists dflow_prod_item_master_read on core.character_alias;
create policy dflow_prod_item_master_read on core.character_alias
  for select to designflow_prod_item_master_grants using (true);

drop policy if exists dflow_prod_item_master_read on core.property_alias;
create policy dflow_prod_item_master_read on core.property_alias
  for select to designflow_prod_item_master_grants using (true);

-- core.licensor_alias is live in production, but its own migration cannot
-- replay on the empty CI database (it needs real licensors), so skip it there.
do $licensor_alias$
begin
  if to_regclass('core.licensor_alias') is null then
    raise notice '#7926: core.licensor_alias is not on this database; skipped';
    return;
  end if;
  grant select (alias) on core.licensor_alias to designflow_prod_item_master_grants;
  drop policy if exists dflow_prod_item_master_read on core.licensor_alias;
  create policy dflow_prod_item_master_read on core.licensor_alias
    for select to designflow_prod_item_master_grants using (true);
end
$licensor_alias$;

commit;
