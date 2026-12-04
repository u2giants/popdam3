-- Exercise the runtime boundary with synthetic source values.
select set_config('test.licensor_catalog_delta', $capture$
{
  "portal": "nbcu_caf",
  "family": "character_guide_facet",
  "capture_key": "synthetic-capture",
  "captured_at": "2026-01-01T10:00:00-05:00",
  "source_revision": "0123456789abcdef0123456789abcdef01234567",
  "source_sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "expected_count": 2,
  "rows": [
    {"subject_key":"synthetic-character-a","object_key":"synthetic-guide-a",
      "evidence_kind":"co_occurrence","source_count":157,"entitled_count":58},
    {"subject_key":"synthetic-character-b","object_key":"synthetic-guide-a",
      "evidence_kind":"co_occurrence"}
  ]
}
$capture$, true);

do $$
begin
  if has_function_privilege('anon', 'api.import_licensor_catalog_delta(jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'api.import_licensor_catalog_delta(jsonb)', 'EXECUTE')
    or has_table_privilege('authenticated', 'plm.licensor_catalog_delta_observation', 'SELECT')
    or has_table_privilege('service_role', 'plm.licensor_catalog_delta_observation', 'INSERT')
    or has_table_privilege('service_role', 'plm.licensor_catalog_delta_capture', 'UPDATE') then
    raise exception 'Catalog evidence privileges exceed the runtime contract';
  end if;
end;
$$;

set local role service_role;

do $$
declare
  payload jsonb := current_setting('test.licensor_catalog_delta')::jsonb;
  invalid jsonb;
  direct_payload jsonb;
begin
  foreach invalid in array array[
    null::jsonb,
    jsonb_set(payload, '{expected_count}', '3'),
    jsonb_set(payload, '{source_sha256}', '"not-a-checksum"'),
    jsonb_set(payload, '{captured_at}', '"2026-02-31T00:00:00Z"'),
    jsonb_set(payload, '{rows,0}', '42'),
    jsonb_set(payload, '{rows,0,evidence_kind}', '"direct_source_assertion"'),
    jsonb_set(payload, '{rows,0,object_key}', to_jsonb('fixture' || chr(64) || 'example.invalid')),
    jsonb_set(payload, '{rows,0,source_count}', '"157"'),
    jsonb_set(payload, '{rows,0,entitled_count}', '-1'),
    jsonb_set(payload, '{rows,0}', (payload->'rows'->0) || '{"extra":"fixture"}'),
    jsonb_set(payload, '{rows,1}', payload->'rows'->0)
  ] loop
    begin
      perform api.import_licensor_catalog_delta(invalid);
      raise exception 'Invalid observations were admitted';
    exception when invalid_parameter_value then null;
    end;
  end loop;

  if exists (select 1 from plm.licensor_catalog_delta_capture where capture_key = 'synthetic-capture') then
    raise exception 'A rejected capture left partial rows';
  end if;
  if api.import_licensor_catalog_delta(payload) <> '{"status":"imported","observation_count":2}'::jsonb
    or api.import_licensor_catalog_delta(payload) <> '{"status":"unchanged","observation_count":2}'::jsonb then
    raise exception 'Catalog import or retry disagreed with the manifest';
  end if;
  begin
    perform api.import_licensor_catalog_delta(jsonb_set(payload, '{rows,1,object_key}', '"changed"'));
    raise exception 'Changed retry replaced an existing capture';
  exception when invalid_parameter_value then null;
  end;

  direct_payload := payload || jsonb_build_object(
    'portal', 'marvel_dcp', 'family', 'guide_property', 'expected_count', 1,
    'rows', jsonb_build_array(jsonb_build_object(
      'subject_key', 'synthetic-guide-a', 'object_key', 'synthetic-property-a',
      'evidence_kind', 'direct_source_assertion')));
  if api.import_licensor_catalog_delta(direct_payload) <> '{"status":"imported","observation_count":1}'::jsonb then
    raise exception 'Direct studio-specific observations failed to import';
  end if;

  if (select count(*) from plm.licensor_catalog_delta_observation
      where portal = 'nbcu_caf' and capture_key = 'synthetic-capture' and evidence_kind = 'co_occurrence') <> 2
    or (select count(*) from plm.licensor_catalog_delta_observation
      where portal = 'marvel_dcp' and capture_key = 'synthetic-capture' and evidence_kind = 'direct_source_assertion') <> 1
    or not exists (select 1 from plm.licensor_catalog_delta_observation
      where portal = 'nbcu_caf' and capture_key = 'synthetic-capture' and source_count = 157 and entitled_count = 58) then
    raise exception 'Read-back did not preserve source, scope or counts';
  end if;
end;
$$;

reset role;
