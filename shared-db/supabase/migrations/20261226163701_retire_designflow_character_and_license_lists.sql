-- derived-from: none
-- Retire DesignFlow's old character and licensor lists (#4253,
-- popcre/designflow-data-syncing#356 step 2.5).
-- core.character, core.property and core.licensor are the shared lists. Nothing
-- reads these copies: the last DesignFlow code left with designflow-backend#1172
-- and #1176, designflow-frontend#1065 and designflow-data-syncing#477, and none
-- of their rows has changed since 2026-05-26.
--
-- Rollback: every row is kept in archive.*_356. The item character links stay
-- readable there with their names.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

-- Hold every write first, so no row can arrive between the copy and the drop.
lock table dflow_prod.item_character_associations, dflow_prod.property_character_associations,
           dflow_prod.properties_and_characters, dflow_prod."licenseList", core."licenseList"
  in access exclusive mode;

-- Stop if somebody started using a copy again.
do $pre$
begin
  if exists (select 1 from dflow_prod.item_character_associations where updated_at >= '2026-05-27')
     or exists (select 1 from dflow_prod.property_character_associations where updated_at >= '2026-05-27')
     or exists (select 1 from dflow_prod.properties_and_characters where updated_at >= '2026-05-27')
     or exists (select 1 from dflow_prod."licenseList" where "licenseList_airbyte_emitted_at" >= '2026-05-27')
     or exists (select 1 from core."licenseList" where "licenseList_airbyte_emitted_at" >= '2026-05-27') then
    raise exception '#4253: an old DesignFlow list changed after it was frozen; review before retiring';
  end if;
end $pre$;

create table archive.designflow_item_character_356 as
select a.*, p.name as character_name, p.type as character_type
  from dflow_prod.item_character_associations a
  left join dflow_prod.properties_and_characters p on p.id = a.character_id;
create table archive.designflow_property_character_356 as table dflow_prod.property_character_associations;
create table archive.designflow_properties_and_characters_356 as table dflow_prod.properties_and_characters;
create table archive.designflow_license_list_356 as table dflow_prod."licenseList";
create table archive.core_license_list_356 as table core."licenseList";
revoke all on archive.designflow_item_character_356, archive.designflow_property_character_356,
              archive.designflow_properties_and_characters_356, archive.designflow_license_list_356,
              archive.core_license_list_356
  from public, anon, authenticated, service_role;
comment on table archive.designflow_item_character_356 is
  'Recoverable copy of dflow_prod.item_character_associations with names, retired 2026-12 (#4253).';
comment on table archive.designflow_property_character_356 is
  'Recoverable copy of dflow_prod.property_character_associations, retired 2026-12 (#4253).';
comment on table archive.designflow_properties_and_characters_356 is
  'Recoverable copy of dflow_prod.properties_and_characters, retired 2026-12 (#4253).';
comment on table archive.designflow_license_list_356 is
  'Recoverable copy of dflow_prod."licenseList", retired 2026-12 (#4253).';
comment on table archive.core_license_list_356 is
  'Recoverable copy of core."licenseList", retired 2026-12 (#4253).';

-- A replayed database still has the pre-cutover dflow schema, whose tables point here.
alter table if exists dflow.properties_and_characters
  drop constraint if exists properties_and_characters_licensor_id_fkey;
alter table if exists dflow.property_character_associations
  drop constraint if exists property_character_associations_licensor_id_fkey;

-- No cascade: anything still depending on a copy stops the change.
drop table dflow_prod.item_character_associations;
drop table dflow_prod.property_character_associations;
drop table dflow_prod.properties_and_characters;
drop table dflow_prod."licenseList";
drop table core."licenseList";

commit;
