-- CI wraps this test in a transaction. Run the migration against isolated fixtures.
\set migration `sed '/^--/d' supabase/migrations/20261225193500_disney_opa_same_name_character_more.sql`
select set_config('test.same_name_migration', replace(replace(:'migration', 'core.', 'pg_temp.'), 'plm.', 'pg_temp.'), true) as migration_sql
\gset

create temp table licensor (id uuid primary key, code text);
create temp table property (id uuid primary key, code text, licensor_id uuid);
create temp table property_site_path (
  id uuid primary key, property_id uuid, licensor_site text, site_property_name text, site_property_id text,
  site_character_name text, site_character_id text, source_evidence text, is_current boolean
);
create temp table opa_property_character (licensed_property_id int, character_id int, character_name text);
create temp table opa_character (character_id int primary key, character_name text);

insert into pg_temp.licensor values ('20000000-0000-0000-0000-000000000001', 'SW');
insert into pg_temp.property values
  ('00000000-0000-0000-0000-000000000001', 'PH', '20000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002', 'WP', '20000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000003', 'MV', '20000000-0000-0000-0000-000000000001');
insert into pg_temp.property_site_path values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'disney_opa', 'Sample Racers', '177', null, null, 'fixture', true),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', 'disney_opa', 'Sample Bear', '494', null, null, 'fixture', true),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000003', 'disney_opa', 'Sample Heroes', '634', null, null, 'fixture', true);
insert into pg_temp.opa_property_character values
  (177, 801, null), (177, 802, null), (494, 901, null), (634, 951, 'Sample Heroes');
insert into pg_temp.opa_character values
  (801, 'Sample Racers'), (802, 'Sample Racers - Hero alone'),
  (901, 'Sample Bear'),             -- outside the named scope
  (951, 'Sample Heroes - Team');    -- the link still has the old name

do $test$
begin
  execute current_setting('test.same_name_migration');
  execute current_setting('test.same_name_migration');  -- idempotent

  if not exists (select 1 from pg_temp.property_site_path
                  where id = '10000000-0000-0000-0000-000000000001'
                    and site_character_name = 'Sample Racers' and site_character_id = '801'
                    and source_evidence = 'fixture | same-name character #7782') then
    raise exception 'PH path did not get its same-name character exactly once';
  end if;
  if exists (select 1 from pg_temp.property_site_path
              where id <> '10000000-0000-0000-0000-000000000001' and site_character_name is not null) then
    raise exception 'Out-of-scope or unmatched path was changed';
  end if;
end
$test$;
