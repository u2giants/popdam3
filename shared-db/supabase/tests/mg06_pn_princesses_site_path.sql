-- CI wraps this test in a transaction. Run the migration against isolated fixtures.
\set migration `sed '/^--/d' supabase/migrations/20261225180000_mg06_pn_princesses_site_path.sql`
select set_config('test.pn_migration', replace(replace(:'migration', 'core.', 'pg_temp.'), 'plm.', 'pg_temp.'), true) as migration_sql
\gset

create temp table property (id uuid primary key, code text, submission_source text, submission_property_id text);
create temp table property_site_path (
  property_id uuid, licensor_site text, site_property_name text, site_property_id text,
  site_character_name text, site_character_id text, source_evidence text, is_current boolean
);
create unique index on property_site_path
  (property_id, licensor_site, site_property_name, coalesce(site_character_name, ''));
create temp table opa_property (licensed_property_id int, property_name text);
create temp table opa_property_character (licensed_property_id int, character_id int, character_name text);

insert into pg_temp.property values ('00000000-0000-0000-0000-000000000001', 'PN', 'disney_opa', '52');
insert into pg_temp.property_site_path
  values ('00000000-0000-0000-0000-000000000001', 'disney_opa', 'Disney Princess', '52',
          'Princess - Other', '999', 'test fixture', true);
insert into pg_temp.opa_property values (52, 'Disney Princess');

do $test$
begin
  begin
    execute current_setting('test.pn_migration');
    raise exception 'PN migration accepted a missing Princesses scrape row';
  exception when raise_exception then
    if sqlerrm <> 'PN: expected one current Disney path, found 0' then
      raise;
    end if;
  end;

  if not exists (select 1 from pg_temp.property_site_path where site_character_id = '999' and is_current) then
    raise exception 'The original PN path was retired without a replacement';
  end if;
end
$test$;
