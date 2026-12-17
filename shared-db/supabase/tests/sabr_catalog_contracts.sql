-- Disposable database only. Every fixture name and file path is synthetic.
begin;

set local session_replication_role = replica;
insert into core.licensor (id,name,code) values
  ('77930000-0000-4000-8000-000000000001','Synthetic Brand','ZZ7793');
insert into core.property (id,licensor_id,name,code) values
  ('77930000-0000-4000-8000-000000000002','77930000-0000-4000-8000-000000000001','Synthetic Brand','ZZ7793');
set local session_replication_role = origin;

insert into core.style_guide (licensor_id,property_id,name,code,metadata) values
  ('77930000-0000-4000-8000-000000000001','77930000-0000-4000-8000-000000000002',
   'Synthetic 2026 Local Guide','synthetic-local-2026','{"local":true}');
insert into public.style_guide_tags (tag,normalized_tag,facet,display_name,is_active,is_system)
values ('synthetic character b','synthetic character b','other','Synthetic Character B',true,false);
insert into public.style_guide_files
  (id,root_label,relative_path,directory_path,filename,basename_no_ext,normalized_name,is_active)
values
  ('77930000-0000-4000-8000-000000000011','Synthetic Brand','Synthetic Brand/synthetic/character-a.png','Synthetic Brand/synthetic','character-a.png','character-a','character a',true),
  ('77930000-0000-4000-8000-000000000012','Synthetic Brand','Synthetic Brand/synthetic/character-b.png','Synthetic Brand/synthetic','character-b.png','character-b','character b',true);

select set_config('test.sabr_payload',$payload$
{
  "complete":true,"run_key":"synthetic-sabr-contract","source_version":"synthetic-1",
  "source_checksum":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "captured_at":"2026-12-17T12:00:00Z","nas_host":"synthetic-host","nas_root":"/synthetic/root",
  "popsg_licensor_folder":"Synthetic Brand","licensor_name":"Synthetic Brand","property_name":"Synthetic Brand",
  "style_guide_2027_rules":{"rule":"synthetic"},
  "expected_counts":{"folders":1,"style_guides":1,"style_guides_2027":1,"assets":2,
    "characters":2,"pdf_asserted_characters":1,"evidence":2,"character_style_guide_2027_pairs":2},
  "folders":[{"folder_path":"synthetic","era":"2027","category":"Synthetic","style_guide_group":"synthetic-guide",
    "direct_file_count":2,"recursive_file_count":2}],
  "style_guides":[{"style_guide_key":"synthetic-guide","era":"2027","style_guide_name":"Synthetic 2027 Guide",
    "season":"Synthetic Season","folder_path":"synthetic","file_count":2,"parsed_character_count":2,"unparsed_file_count":0}],
  "assets":[
    {"nas_relative_path":"synthetic/character-a.png","file_name":"character-a.png","extension":"png","size_bytes":10,
      "mtime_utc":"2026-01-01T00:00:00Z","era":"2027","category":"Synthetic","style_guide_group":"synthetic-guide",
      "art_style":"Synthetic Style","season":"Synthetic Season","parsed_character_name":"Synthetic Character A",
      "parse_status":"parsed_simple"},
    {"nas_relative_path":"synthetic/character-b.png","file_name":"character-b.png","extension":"png","size_bytes":11,
      "mtime_utc":"2026-01-02T00:00:00Z","era":"2027","category":"Synthetic","style_guide_group":"synthetic-guide",
      "art_style":"Synthetic Style","season":"Synthetic Season","parsed_character_name":"Synthetic Character B",
      "parse_status":"parsed_simple"}],
  "characters":[
    {"character_key":"synthetic-character-a","character_name":"Synthetic Character A","in_style_guide_2027_pdf":true,
      "engagement_rank_2026_12":1,"pdf_rarity_tier_example":"Synthetic Tier","has_2027_art":true,"art_styles_2027":"Synthetic Style",
      "seasons_2027":"Synthetic Season","asset_count_2027":1,"has_2026_art":false,"asset_count_2026":0,
      "total_asset_count":1,"strongest_evidence":"Synthetic PDF evidence"},
    {"character_key":"synthetic-character-b","character_name":"Synthetic Character B","in_style_guide_2027_pdf":false,
      "engagement_rank_2026_12":2,"has_2027_art":true,"art_styles_2027":"Synthetic Style","seasons_2027":"Synthetic Season",
      "asset_count_2027":1,"has_2026_art":false,"asset_count_2026":0,"total_asset_count":1,
      "strongest_evidence":"Synthetic filename evidence"}],
  "evidence":[
    {"character_key":"synthetic-character-a","evidence_source":"synthetic_pdf","evidence_detail":"Synthetic detail",
      "nas_relative_path":"synthetic/character-a.png"},
    {"character_key":"synthetic-character-b","evidence_source":"synthetic_filename","evidence_detail":"Synthetic detail",
      "nas_relative_path":"synthetic/character-b.png"}]
}
$payload$,true) is not null as synthetic_payload_loaded;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"77930000-0000-4000-8000-000000000091","role":"authenticated"}',true) is not null as authenticated_claims_set;
do $$
begin
  begin perform api.import_sabr_catalog(current_setting('test.sabr_payload')::jsonb); raise exception 'authenticated execution succeeded';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims','{"sub":"77930000-0000-4000-8000-000000000092","role":"authenticated","app_metadata":{"roles":["licensing"]}}',true);
  begin perform api.import_sabr_catalog(current_setting('test.sabr_payload')::jsonb); raise exception 'staff execution succeeded';
  exception when insufficient_privilege then null; end;
end $$;

set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true) is not null as service_claims_set;
do $$
declare p jsonb := current_setting('test.sabr_payload')::jsonb; bad jsonb;
begin
  foreach bad in array array[
    jsonb_set(p,'{complete}','false'),
    jsonb_set(p,'{expected_counts,assets}','99'),
    jsonb_set(p,'{evidence,0,nas_relative_path}','"synthetic/missing.png"'),
    jsonb_set(p,'{evidence}','[]'),
    jsonb_set(p,'{evidence}','[{"character_key":"synthetic-character-a","evidence_source":"synthetic_pdf","nas_relative_path":"synthetic/character-a.png"}]'),
    jsonb_set(p,'{characters,1}','{}'),
    jsonb_set(p,'{characters,1,character_key}','"synthetic-character-a"')
  ] loop
    begin perform api.import_sabr_catalog(bad); raise exception 'invalid payload was accepted' using errcode='XX000';
    exception when raise_exception then null; end;
    if exists (select 1 from plm.sabr_capture where run_key='synthetic-sabr-contract') then
      raise exception 'invalid payload left a partial capture';
    end if;
  end loop;
  if api.import_sabr_catalog(p) is distinct from (p->'expected_counts')
     or api.import_sabr_catalog(p) is distinct from (p->'expected_counts') then
    raise exception 'import or identical replay failed';
  end if;
  begin perform api.import_sabr_catalog(jsonb_set(p,'{assets,0,file_name}','"changed.png"'));
    raise exception 'changed payload reused a run key' using errcode='XX000';
  exception when raise_exception then null; end;
end $$;

reset role;
select set_config('request.jwt.claims','',true) is not null as claims_cleared;
do $$
begin
  if (select count(*) from core.style_guide where property_id='77930000-0000-4000-8000-000000000002')<>2
     or not exists (select 1 from core.style_guide where property_id='77930000-0000-4000-8000-000000000002'
       and name='Synthetic 2026 Local Guide' and code='synthetic-local-2026')
     or (select count(*) from core.character where licensor_id='77930000-0000-4000-8000-000000000001'
       and status='active')<>2
     or (select count(*) from core.taxonomy_source_ref where source_system='sabr_style_guide'
       and source_table='character' and source_id like 'synthetic-character-%')<>2 then
    raise exception 'master data publication or 2026 guide preservation failed';
  end if;
  if not exists (select 1 from core.property_character_source_edge e join core.taxonomy_source_ref r
       on r.entity_id=e.character_id where r.source_id='synthetic-character-a'
       and e.evidence_kind='direct_source_assertion' and e.is_direct_source_relationship)
     or not exists (select 1 from core.property_character_associations a join core.taxonomy_source_ref r
       on r.entity_id=a.character_id where r.source_id='synthetic-character-a')
     or not exists (select 1 from core.property_character_source_edge e join core.taxonomy_source_ref r
       on r.entity_id=e.character_id where r.source_id='synthetic-character-b'
       and e.evidence_kind='inferred' and not e.is_direct_source_relationship)
     or exists (select 1 from core.property_character_associations a join core.taxonomy_source_ref r
       on r.entity_id=a.character_id where r.source_id='synthetic-character-b') then
    raise exception 'direct and inferred character evidence was not kept distinct';
  end if;
  if not exists (select 1 from core.style_guide_character_source_edge where source_system='sabr_style_guide'
       and evidence_kind='inferred' and observation_count=1)
     or (select count(*) from public.style_guide_file_tags where source='filename' and facet='character'
       and status='accepted' and rule_version='sabr-catalog-v1')<>2
     or not exists (select 1 from public.style_guide_files where id='77930000-0000-4000-8000-000000000011'
       and 'synthetic character a'=any(tag_names))
     or not exists (select 1 from public.style_guide_files where id='77930000-0000-4000-8000-000000000012'
       and 'synthetic character b'=any(tag_names))
     or not exists (select 1 from public.style_guide_tags where tag='synthetic character b' and facet='other') then
    raise exception 'style guide evidence or synthetic file tags failed';
  end if;
  if (select count(*) from api.sabr_catalog_characters where run_key='synthetic-sabr-contract')<>2
     or (select count(*) from api.sabr_catalog_files where run_key='synthetic-sabr-contract')<>2
     or (select count(*) from api.sabr_style_guide_rules where run_key='synthetic-sabr-contract')<>1 then
    raise exception 'reader views did not expose expected synthetic rows';
  end if;
  if has_function_privilege('anon','api.import_sabr_catalog(jsonb)','EXECUTE')
     or has_function_privilege('authenticated','api.import_sabr_catalog(jsonb)','EXECUTE')
     or not has_function_privilege('service_role','api.import_sabr_catalog(jsonb)','EXECUTE') then
    raise exception 'unexpected importer execute grants';
  end if;
end $$;

rollback;
