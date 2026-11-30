-- Disposable database only. All IDs, filenames, guide names and article context are synthetic.
begin;

-- The fixture stands in for existing ColdLion master data. Suppress its sync-only
-- write trigger for these two test inserts, then restore triggers before importing.
set local session_replication_role = replica;
insert into core.licensor (id, name, code) values ('91007314-0000-4000-8000-000000000001', 'Paul Frank', 'ZZ7314');
insert into core.property (id, licensor_id, name, code)
values ('91007314-0000-4000-8000-000000000002', '91007314-0000-4000-8000-000000000001', 'Paul Frank', 'ZZ7314');
set local session_replication_role = origin;

insert into core.style_guide (licensor_id, property_id, name) values
('91007314-0000-4000-8000-000000000001', '91007314-0000-4000-8000-000000000002', 'Synthetic local A'),
('91007314-0000-4000-8000-000000000001', '91007314-0000-4000-8000-000000000002', 'Synthetic local B');

select set_config('test.paul_frank_character_count', (select count(*) from core.character)::text, true)
  is not null as character_baseline_recorded;

select set_config('test.paul_frank_payload', $payload$
{
  "complete": true, "run_key": "synthetic-catalog-7314", "source_version": "synthetic-1",
  "source_checksum": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "captured_at": "2024-01-01T01:00:00Z",
  "property_source_id": "source-property-stub", "property_source_label": "PAUL FRANK",
  "contract_source_id": "source-contract-stub", "contract_property_source_id": "source-property-stub",
  "style_guide_root_id": "styles", "character_root_id": "characters",
  "expected_counts": {"folders": 7, "guides": 2, "nested_guides": 1,
    "files": 4, "files_with_guide": 2, "files_without_guide": 2, "character_files": 2,
    "candidates": 1, "evidence": 2, "candidate_guide_pairs": 1,
    "filename_groups": 1, "filename_group_files": 2, "filename_guide_pairs": 1,
    "properties": 1, "contracts": 1, "articles": 1},
  "folders": [
    {"folder_id":"child","parent_folder_id":"bridge","label":"Synthetic Summer","section":"Styles","folder_path":"Root / Styles / Synthetic Spring / Subfolder / Synthetic Summer","is_guide":true},
    {"folder_id":"root","label":"Root","section":"Root","folder_path":"Root","is_guide":false},
    {"folder_id":"styles","parent_folder_id":"root","label":"Styles","section":"Styles","folder_path":"Root / Styles","is_guide":false},
    {"folder_id":"parent","parent_folder_id":"styles","label":"Synthetic Spring","section":"Styles","folder_path":"Root / Styles / Synthetic Spring","is_guide":true},
    {"folder_id":"bridge","parent_folder_id":"parent","label":"Subfolder","section":"Styles","folder_path":"Root / Styles / Synthetic Spring / Subfolder","is_guide":false},
    {"folder_id":"characters","parent_folder_id":"root","label":"Characters","section":"Characters","folder_path":"Root / Characters","is_guide":false},
    {"folder_id":"character-index","parent_folder_id":"characters","label":"Index","section":"Characters","folder_path":"Root / Characters / Index","is_guide":false}
  ],
  "files": [
    {"file_id":"001","filename":"Example.pdf","folder_id":"bridge","guide_id":"parent","extension":"pdf","uploaded_at_label":"synthetic date","size_label":"synthetic size"},
    {"file_id":"002","filename":"Example.pdf","folder_id":"child","guide_id":"child"},
    {"file_id":"003","filename":"Example.PNG","folder_id":"character-index"},
    {"file_id":"004","filename":"Unparsed.PNG","folder_id":"character-index"}
  ],
  "candidates": [{"candidate_id":"candidate-stub","label":"Synthetic candidate"}],
  "evidence": [
    {"candidate_id":"candidate-stub","file_id":"002","evidence_kind":"filename_mention"},
    {"candidate_id":"candidate-stub","file_id":"003","evidence_kind":"character_index_filename"}
  ],
  "articles": [{"article_source_id":"article-stub","contract_source_id":"source-contract-stub",
    "category":"Synthetic category","territory":"discarded example","term":"discarded example"}]
}
$payload$, true) is not null as fixture_loaded;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91007314-0000-4000-8000-000000000003","role":"authenticated","user_metadata":{"paul_frank_catalog_import":true}}', true) is not null as claims_set;

do $$
begin
  begin
    perform api.import_paul_frank_catalog(current_setting('test.paul_frank_payload')::jsonb);
    raise exception 'Ordinary authenticated role was able to write';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', '{"sub":"91007314-0000-4000-8000-000000000003","role":"authenticated","app_metadata":{"roles":["licensing"],"paul_frank_catalog_import":true}}', true);
  begin
    perform api.import_paul_frank_catalog(current_setting('test.paul_frank_payload')::jsonb);
    raise exception 'A staff account was able to execute the backend importer';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', '{"sub":"91007314-0000-4000-8000-000000000004","role":"authenticated","app_metadata":{"paul_frank_catalog_import":true}}', true);
  begin
    perform api.import_paul_frank_catalog(current_setting('test.paul_frank_payload')::jsonb);
    raise exception 'A standalone authenticated account was able to execute the backend importer';
  exception when insufficient_privilege then null;
  end;
end
$$;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) is not null as service_claims_set;

do $$
declare
  payload jsonb := current_setting('test.paul_frank_payload')::jsonb;
  bad_payload jsonb;
begin
  foreach bad_payload in array array[
    jsonb_set(payload, '{complete}', 'false'),
    jsonb_set(payload, '{expected_counts,files}', '999'),
    jsonb_set(payload, '{folders,3,parent_folder_id}', '"child"'),
    jsonb_set(payload, '{files,0,guide_id}', '"child"'),
    jsonb_set(payload, '{files,1,file_id}', '"001"'),
    jsonb_set(payload, '{files,0,folder_id}', '"missing-folder"'),
    jsonb_set(payload, '{evidence,0,file_id}', '"unseen-file"'),
    jsonb_set(payload, '{articles,0,contract_source_id}', '"unseen-contract"'),
    jsonb_set(jsonb_set(payload, '{articles}', '[]'), '{expected_counts,articles}', '0')
  ] loop
    begin
      perform api.import_paul_frank_catalog(bad_payload);
      raise exception 'Invalid capture was able to publish' using errcode = 'XX000';
    exception when raise_exception then null;
    end;
  end loop;
  if api.import_paul_frank_catalog(payload) is distinct from (payload -> 'expected_counts')
     or api.import_paul_frank_catalog(payload) is distinct from (payload -> 'expected_counts') then
    raise exception 'Import or identical retry did not reconcile';
  end if;
  begin
    perform api.import_paul_frank_catalog(jsonb_set(payload, '{files,0,filename}', '"changed.pdf"'));
    raise exception 'Same run key accepted changed payload' using errcode = 'XX000';
  exception when raise_exception then null;
  end;
end
$$;

reset role;
select set_config('request.jwt.claims', '', true) is not null as backend_claims_cleared;

do $$
begin
  if api.import_paul_frank_catalog(current_setting('test.paul_frank_payload')::jsonb)
     is distinct from (current_setting('test.paul_frank_payload')::jsonb -> 'expected_counts') then
    raise exception 'Backend owner session retry did not reconcile';
  end if;
end
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91007314-0000-4000-8000-000000000004","role":"authenticated"}', true) is not null as empty_claims_set;

do $$
begin
  if exists (select 1 from api.paul_frank_catalog_files) then
    raise exception 'Role-free authenticated caller unexpectedly saw catalog files';
  end if;
end
$$;

select set_config('request.jwt.claims', '{"sub":"91007314-0000-4000-8000-000000000005","role":"authenticated","app_metadata":{"roles":["licensing"]}}', true) is not null as claims_set;

do $$
begin
  if (select count(*) from api.paul_frank_catalog_files where run_key = 'synthetic-catalog-7314') <> 4
     or (select count(*) from api.paul_frank_catalog_character_evidence
         where run_key = 'synthetic-catalog-7314' and status = 'provisional') <> 2
     or (select file_ids from plm.paul_frank_filename_reuse where run_key = 'synthetic-catalog-7314')
        is distinct from array['001', '002']::text[]
     or (select count(*) from plm.paul_frank_filename_guide_pair where run_key = 'synthetic-catalog-7314') <> 1 then
    raise exception 'Authorized catalog reader could not reconcile the published evidence';
  end if;
end
$$;

reset role;
select set_config('request.jwt.claims', '', true) is not null as reset_claims_cleared;

do $$
begin
  if (select count(*) from plm.paul_frank_capture where run_key = 'synthetic-catalog-7314'
      and completed_at is not null and not ((article_context -> 0) ?| array['territory','term'])) <> 1
     or (select count(*) from core.style_guide where licensor_id = '91007314-0000-4000-8000-000000000001') <> 4
     or (select count(*) from core.style_guide where licensor_id = '91007314-0000-4000-8000-000000000001'
         and parent_style_guide_id is not null) <> 1
     or (select count(*) from core.property_style_guide where property_id = '91007314-0000-4000-8000-000000000002'
         and is_current) <> 2
     or (select count(*) from dam.style_guide_file where source_system = 'paul_frank_portal'
         and property_id = '91007314-0000-4000-8000-000000000002' and file_object_id is null) <> 4
     or (select count(*) from dam.style_guide_file where source_system = 'paul_frank_portal'
         and property_id = '91007314-0000-4000-8000-000000000002' and style_guide_id is null) <> 2
     or (select count(*) from core.character) <> current_setting('test.paul_frank_character_count')::bigint
     or exists (select 1 from core.style_guide_character c join core.style_guide g on g.id = c.style_guide_id
         where g.licensor_id = '91007314-0000-4000-8000-000000000001') then
    raise exception 'Catalog publication violated source counts or preservation';
  end if;
  if has_function_privilege('anon', 'api.import_paul_frank_catalog(jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'api.import_paul_frank_catalog(jsonb)', 'EXECUTE')
     or not has_function_privilege('service_role', 'api.import_paul_frank_catalog(jsonb)', 'EXECUTE')
     or has_table_privilege('authenticated', 'plm.paul_frank_file', 'INSERT')
     or has_table_privilege('anon', 'api.paul_frank_catalog_files', 'SELECT') then
    raise exception 'Unexpected Paul Frank import privileges';
  end if;
end
$$;

rollback;
