-- #7112: isolate the sandbox table names inside the caller's rollback.
do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    alter schema dflow_prod rename to fixture_7112_prod;
  end if;
  if to_regnamespace('dflow') is not null then
    alter schema dflow rename to fixture_7112_dflow;
  end if;
  if to_regnamespace('plm') is not null then
    alter schema plm rename to fixture_7112_plm;
  end if;
end $$;
create schema dflow;
create schema plm;
create table dflow."itemHeader" (item_id_pk integer primary key);
create table plm."itemHeader" (item_id_pk integer primary key);
create table dflow.item_description_parts (
  item_fk integer references dflow."itemHeader"(item_id_pk) on delete cascade
);

insert into dflow."itemHeader" values (1);
insert into plm."itemHeader" values (2);
insert into dflow.item_description_parts values (1);

savepoint populated;
\set ON_ERROR_STOP off
\i supabase/migrations/20261225130904_dflow_item_description_parts_item_fk_plm.sql
\set refused_state :SQLSTATE
\set ON_ERROR_STOP on
rollback to populated;
select 1 / (:'refused_state' = '0A000')::integer;
do $$
begin
  if not exists (select from dflow.item_description_parts where item_fk = 1)
     or not exists (select from pg_constraint
                    where conrelid = 'dflow.item_description_parts'::regclass
                      and confrelid = 'dflow."itemHeader"'::regclass) then
    raise exception 'Refused repoint lost the stored row or its old parent';
  end if;
end $$;

delete from dflow."itemHeader" where item_id_pk = 1;
\i supabase/migrations/20261225130904_dflow_item_description_parts_item_fk_plm.sql
insert into dflow.item_description_parts values (2);
\i supabase/migrations/20261225130904_dflow_item_description_parts_item_fk_plm.sql

do $$
begin
  if not exists (select from dflow.item_description_parts where item_fk = 2) then
    raise exception 'Reapplying lost the stored row';
  end if;
  insert into dflow."itemHeader" values (1);
  begin
    insert into dflow.item_description_parts values (1);
    raise exception 'Accepted an item held only by the old parent';
  exception when foreign_key_violation then null;
  end;
  delete from plm."itemHeader" where item_id_pk = 2;
  if exists (select from dflow.item_description_parts) then
    raise exception 'Deleting the new parent did not cascade';
  end if;
end $$;
