-- Synthetic fixture for #7262. Run with psql against the disposable CI database.
begin;

-- Use the migration's MV mapping so the property ref must be created as well.
select set_config('app.core_licensor_writer', 'mg05_feed', true);
insert into plm.licensing_write_authorization
  (backend_pid, transaction_id, target_table, write_kind, plan_id, plan_hash,
   actor, protected_columns, expires_at)
select pg_backend_pid(), txid_current(), target::regclass, 'scrape_consolidation',
       gen_random_uuid(), repeat('7',64), '7262-contract', cols, now() + interval '5 minutes'
from (values ('core.licensor', array['name','code','status']),
             ('core.property', array['licensor_id','name','code','status'])) as grants(target, cols);

insert into core.licensor(name, code, status)
select 'Synthetic 7262 studio', 'MV', 'active'
where not exists (select 1 from core.licensor where code = 'MV');
insert into core.property(id, licensor_id, name, code, status)
select '2be6ea98-3bb8-452a-bcc6-30d51b8beea8', id, 'Synthetic 7262 property', 'T7262', 'potential'
from core.licensor where code = 'MV';
insert into plm.opa_property(licensed_property_id, property_name)
values (709, 'Synthetic 7262 property');
insert into plm.opa_character(character_id, character_name)
values (72620001, 'Synthetic 7262 character');
insert into plm.opa_property_character
  (licensed_property_id, character_id, property_name, character_name, brand_property_id,
   option_source_id, captured_at, source_url, raw, source_hash)
values (709, 72620001, 'Synthetic 7262 property', ' Synthetic 7262 character ',
        7262, 1007, current_date, 'https://example.invalid/7262', '{}', repeat('7',64));

create function pg_temp.check_catalog_edge() returns trigger language plpgsql as $$
begin
  if exists (select from core.licensor where id = new.licensor_id and code in ('PN','SM','SS')) then
    raise exception 'Unexpected PN/SM/SS relationship in %', tg_table_name;
  end if;
  return new;
end $$;
create trigger catalog_exclusions before insert on core.property_character_source_edge
for each row execute function pg_temp.check_catalog_edge();
create trigger catalog_exclusions before insert on core.property_style_guide_source_edge
for each row execute function pg_temp.check_catalog_edge();
create trigger catalog_exclusions before insert on core.style_guide_character_source_edge
for each row execute function pg_temp.check_catalog_edge();

\ir ../migrations/20261225152303_popsg_20261129_core_catalog_promotion_reissue.sql

do $$
begin
  if (select count(*) from core.character c
      join core.taxonomy_source_ref r on r.entity_id = c.id and r.entity_table = 'character'
      join core.property_character_source_edge e on e.character_id = c.id and e.licensor_id = c.licensor_id
      join core.taxonomy_source_ref p on p.entity_id = e.property_id and p.entity_table = 'property'
      join core.property_character_associations a on a.property_id = e.property_id and a.character_id = c.id
      where c.name = 'Synthetic 7262 character' and r.source_id = '72620001'
        and r.source_system = 'disney_opa' and r.source_table = 'plm.opa_character'
        and p.source_id = '709' and p.source_table = 'plm.opa_property'
        and e.source_system = 'disney_opa' and e.source_id = '709:72620001'
        and e.evidence_kind = 'direct_source_assertion' and e.is_current and a.is_current) <> 1 then
    raise exception 'Expected one connected OPA character, source refs, edge and association';
  end if;
end $$;

set constraints all immediate;

-- A second execution must perform zero row writes on every section 2 destination.
create function pg_temp.reject_catalog_write() returns trigger language plpgsql as $$
begin
  raise exception 'Repeat promotion attempted % on %', tg_op, tg_table_name;
end $$;
do $$
declare target regclass;
begin
  foreach target in array array['core.character'::regclass, 'core.taxonomy_source_ref'::regclass,
      'core.property_character_source_edge'::regclass, 'core.property_character_associations'::regclass]
  loop
    execute format('create trigger reject_repeat before insert or update or delete on %s
                    for each row execute function pg_temp.reject_catalog_write()', target);
  end loop;
end $$;

\ir ../migrations/20261225152303_popsg_20261129_core_catalog_promotion_reissue.sql
set constraints all immediate;
rollback;
