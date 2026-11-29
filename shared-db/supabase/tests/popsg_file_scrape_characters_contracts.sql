-- popdam3#1505 Phase 2: public.popsg_file_scrape_characters(uuid[]) contracts.
-- Synthetic fixture rows only; rolled back at end.
begin;

do $t$
declare
  v_fn regprocedure := to_regprocedure('public.popsg_file_scrape_characters(uuid[])');
  v_lic_a uuid;
  v_lic_b uuid;
  v_char_dcp uuid;
  v_char_wb uuid;
  v_char_pmt uuid;
  v_char_arch uuid;
  v_crawl uuid := '15050000-0000-4000-8000-000000000001';
  v_meta uuid := '15050000-0000-4000-8000-000000000002';
  v_sg uuid := '15050000-0000-4000-8000-000000000003';
  v_dcp_asset uuid := '15050000-0000-4000-8000-000000000004';
  v_dcp_char_active uuid := '15050000-0000-4000-8000-000000000005';
  v_dcp_char_arch uuid := '15050000-0000-4000-8000-000000000006';
  v_wb_cap uuid := '15050000-0000-4000-8000-000000000007';
  v_wb_asset uuid := '15050000-0000-4000-8000-000000000008';
  v_wb_char uuid := '15050000-0000-4000-8000-000000000009';
  v_pmt_cap uuid := '15050000-0000-4000-8000-000000000010';
  v_file_dcp uuid := '15050000-0000-4000-8000-000000000011';
  v_file_wb uuid := '15050000-0000-4000-8000-000000000012';
  v_file_pmt uuid := '15050000-0000-4000-8000-000000000013';
  v_file_inactive uuid := '15050000-0000-4000-8000-000000000014';
  v_file_nomatch uuid := '15050000-0000-4000-8000-000000000015';
  v_got uuid[];
begin
  if v_fn is null
     or not has_function_privilege('service_role', v_fn, 'execute')
     or has_function_privilege('authenticated', v_fn, 'execute')
     or has_function_privilege('anon', v_fn, 'execute')
     or has_function_privilege('public', v_fn, 'execute') then
    raise exception 'Expected worker-only execute privileges on popsg_file_scrape_characters(uuid[])';
  end if;

  if (select count(*) from public.popsg_file_scrape_characters(null)) <> 0
     or (select count(*) from public.popsg_file_scrape_characters('{}'::uuid[])) <> 0 then
    raise exception 'Expected 0 rows for null/empty p_file_ids';
  end if;

  -- Synthetic licensors authorized via transaction-bound licensing_write_authorization.
  insert into plm.licensing_write_authorization (
    backend_pid, transaction_id, target_table, write_kind, plan_id, plan_hash,
    actor, protected_columns, expires_at
  ) values (
    pg_backend_pid(), txid_current(), 'core.licensor', 'licensing_review_create',
    '15050000-0000-4000-8000-000000000101', repeat('a', 64),
    'popdam3-1505 phase2 contract', array['name','code','status'],
    clock_timestamp() + interval '1 minute'
  );
  insert into core.licensor (name, code, status)
  values ('ZZ1505 Studio Alpha', 'ZZ1505-A', 'active') returning id into v_lic_a;

  insert into plm.licensing_write_authorization (
    backend_pid, transaction_id, target_table, write_kind, plan_id, plan_hash,
    actor, protected_columns, expires_at
  ) values (
    pg_backend_pid(), txid_current(), 'core.licensor', 'licensing_review_create',
    '15050000-0000-4000-8000-000000000102', repeat('b', 64),
    'popdam3-1505 phase2 contract', array['name','code','status'],
    clock_timestamp() + interval '1 minute'
  );
  insert into core.licensor (name, code, status)
  values ('ZZ1505 Studio Beta', 'ZZ1505-B', 'active') returning id into v_lic_b;

  insert into core.character (licensor_id, name, code, status)
  values (v_lic_a, 'ZZ1505 Hero One', 'ZZ1505-H1', 'active') returning id into v_char_dcp;
  insert into core.character (licensor_id, name, code, status)
  values (v_lic_a, 'ZZ1505 Hero Archived', 'ZZ1505-HA', 'archived') returning id into v_char_arch;
  insert into core.character (licensor_id, name, code, status)
  values (v_lic_b, 'ZZ1505 Hero Two', 'ZZ1505-H2', 'active') returning id into v_char_wb;
  insert into core.character (licensor_id, name, code, status)
  values (v_lic_b, 'ZZ1505 Hero Three', 'ZZ1505-H3', 'active') returning id into v_char_pmt;

  insert into core.taxonomy_source_ref (
    entity_schema, entity_table, entity_id, source_system, source_table, source_id, source_name, source_licensor_id
  ) values
    ('core', 'character', v_char_dcp, 'disney_dcpvault', 'plm.dcp_character', 'zz1505_dcp_1', 'ZZ1505 Hero One', v_lic_a),
    ('core', 'character', v_char_arch, 'disney_dcpvault', 'plm.dcp_character', 'zz1505_dcp_arch', 'ZZ1505 Hero Archived', v_lic_a),
    ('core', 'character', v_char_wb, 'warner_starlabs', 'plm.wb_character_normalized', 'zz1505ns:zz1505_wb_1', 'ZZ1505 Hero Two', v_lic_b),
    ('core', 'character', v_char_pmt, 'paramount_creative_library', 'plm.pmt_character', '1505003', 'ZZ1505 Hero Three', v_lic_b);

  -- 1) Disney DCP Vault fixture
  insert into plm.dcp_crawl (
    crawl_id, captured_on, portal_base_url, crawler_version, account_scope, line_of_business,
    started_at, captured_by, private_source_commit, source_system, status, run_kind
  ) values (
    v_crawl, '2026-11-29', 'https://example.invalid', 'test-1', 'zz1505', 'test',
    now(), 'contract-test', repeat('0', 40), 'disney_dcpvault', 'running', 'full'
  );
  insert into plm.dcp_style_guide (
    id, source_system, source_path, folder_name, region, year_segment
  ) values (
    v_sg, 'disney_dcpvault', '/zz1505/guide', 'ZZ1505 Guide', 'NA', '2026'
  );
  insert into plm.dcp_asset (
    id, source_system, source_path, style_guide_id, file_name
  ) values (
    v_dcp_asset, 'disney_dcpvault', '/zz1505/guide/ZZ1505_Art_01.PSD', v_sg, 'ZZ1505_Art_01.PSD'
  );
  insert into plm.dcp_asset_crawl (
    crawl_id, dcp_asset_id, observed_row_hash
  ) values (
    v_crawl, v_dcp_asset, repeat('0', 64)
  );
  insert into plm.dcp_metadata_run (
    metadata_run_id, source_crawl_id, captured_on, endpoint_suffix, crawler_version,
    captured_by, private_source_commit, assets_expected, status, started_at
  ) values (
    v_meta, v_crawl, '2026-11-29', '/zz1505', 'test-1',
    'contract-test', repeat('0', 40), 1, 'running', now()
  );
  insert into plm.dcp_metadata_asset (
    metadata_run_id, source_crawl_id, dcp_asset_id, fetch_status, retrieved_at, source_hash, raw_metadata
  ) values (
    v_meta, v_crawl, v_dcp_asset, 'success', now(), repeat('a', 64), '{}'::jsonb
  );
  insert into plm.dcp_character (id, source_system, source_id, display_name)
  values
    (v_dcp_char_active, 'disney_dcpvault', 'zz1505_dcp_1', 'ZZ1505 Hero One'),
    (v_dcp_char_arch, 'disney_dcpvault', 'zz1505_dcp_arch', 'ZZ1505 Hero Archived');
  insert into plm.dcp_asset_character_observation (metadata_run_id, dcp_asset_id, dcp_character_id, fetch_status)
  values
    (v_meta, v_dcp_asset, v_dcp_char_active, 'success'),
    (v_meta, v_dcp_asset, v_dcp_char_arch, 'success');

  -- 2) Warner STARLABS normalized fixture
  insert into plm.wb_capture (
    capture_id, chunk_number, target, status, captured_at, private_source_commit,
    snapshot_sha256, expected_row_count, captured_by, source_url, started_at
  ) values (
    v_wb_cap, 0, 'wb_asset_normalized', 'loading', now(), repeat('1', 40),
    repeat('b', 64), 1, 'contract-test', 'https://example.invalid', now()
  );
  insert into plm.wb_asset_normalized (
    id, source_namespace, source_id, file_name, source_path, capture_id, capture_chunk, source_url, raw, source_hash
  ) values (
    v_wb_asset, 'zz1505ns', 'wb_a_1', 'zz1505_wb_art.eps', '/zz1505/wb', v_wb_cap, 0, 'https://example.invalid', '{}'::jsonb, repeat('c', 64)
  );
  insert into plm.wb_character_normalized (
    id, source_namespace, source_id, label, identity_method, capture_id, capture_chunk, source_url, raw, source_hash
  ) values (
    v_wb_char, 'zz1505ns', 'zz1505_wb_1', 'ZZ1505 Hero Two', 'source_id', v_wb_cap, 0, 'https://example.invalid', '{}'::jsonb, repeat('d', 64)
  );
  insert into plm.wb_asset_character_normalized (
    asset_id, character_id, capture_id, capture_chunk, source_url, raw, source_hash
  ) values (
    v_wb_asset, v_wb_char, v_wb_cap, 0, 'https://example.invalid', '{}'::jsonb, repeat('e', 64)
  );

  -- 3) Paramount Creative Library fixture
  insert into plm.pmt_capture (
    capture_id, capture_kind, source_url, library_name, started_at, captured_by,
    private_source_commit, manifest_sha256, portal_global_asset_count,
    licensed_title_count, licensed_property_selection_count, property_result_row_count,
    unique_asset_count, metadata_batch_count, status
  ) values (
    v_pmt_cap, 'test', 'https://example.invalid', 'zz1505', now(), 'contract-test',
    repeat('2', 40), repeat('f', 64), 1, 1, 1, 1, 1, 1, 'loading'
  );
  insert into plm.pmt_asset (
    capture_id, asset_id, asset_name, content_size_bytes, content_type, mime_type, asset_version, source_hash
  ) values (
    v_pmt_cap, repeat('9', 40), 'ZZ1505_PMT_File.AI', 100, 'image', 'application/postscript', 1, repeat('1', 64)
  );
  insert into plm.pmt_character (
    capture_id, character_source_id, character_name, source_hash
  ) values (
    v_pmt_cap, '1505003', 'ZZ1505 Hero Three', repeat('2', 64)
  );
  insert into plm.pmt_asset_character (
    capture_id, asset_id, character_source_id, source_evidence, source_hash
  ) values (
    v_pmt_cap, repeat('9', 40), '1505003', 'full_asset_metadata', repeat('3', 64)
  );

  -- PopSG style_guide_files rows
  insert into public.style_guide_files
    (id, root_label, relative_path, directory_path, filename, basename_no_ext,
     file_extension, normalized_name, property_folder, style_guide_folder,
     size_bytes, modified_at, is_active, thumbnail_url)
  values
    (v_file_dcp, 'ZZ1505', 'ZZ1505/Guide/zz1505_art_01.jpg', 'Guide', 'zz1505_art_01.jpg', 'zz1505_art_01', 'jpg', 'zz1505_art_01', 'Prop', 'Guide', 100, now(), true, 'https://example.invalid/1.jpg'),
    (v_file_wb,  'ZZ1505', 'ZZ1505/Guide/ZZ1505_WB_ART.PNG', 'Guide', 'ZZ1505_WB_ART.PNG', 'zz1505_wb_art', 'png', 'zz1505_wb_art', 'Prop', 'Guide', 100, now(), true, 'https://example.invalid/2.jpg'),
    (v_file_pmt, 'ZZ1505', 'ZZ1505/Guide/zz1505_pmt_file.pdf', 'Guide', 'zz1505_pmt_file.pdf', 'zz1505_pmt_file', 'pdf', 'zz1505_pmt_file', 'Prop', 'Guide', 100, now(), true, 'https://example.invalid/3.jpg'),
    (v_file_inactive, 'ZZ1505', 'ZZ1505/Guide/inactive_zz1505_art_01.jpg', 'Guide', 'zz1505_art_01.jpg', 'zz1505_art_01', 'jpg', 'zz1505_art_01', 'Prop', 'Guide', 100, now(), false, 'https://example.invalid/4.jpg'),
    (v_file_nomatch,  'ZZ1505', 'ZZ1505/Guide/zz1505_unmatched.png', 'Guide', 'zz1505_unmatched.png', 'zz1505_unmatched', 'png', 'zz1505_unmatched', 'Prop', 'Guide', 100, now(), true, 'https://example.invalid/5.jpg');

  -- DCP match: active character returned, archived character excluded
  select coalesce(array_agg(character_id order by character_id), '{}'::uuid[])
    into v_got
    from public.popsg_file_scrape_characters(array[v_file_dcp, v_file_inactive, v_file_nomatch]);
  if v_got <> array[v_char_dcp] then
    raise exception 'Expected DCP active character only (%), got %', array[v_char_dcp], v_got;
  end if;

  -- WB + Paramount matches
  select coalesce(array_agg(character_id order by character_id), '{}'::uuid[])
    into v_got
    from public.popsg_file_scrape_characters(array[v_file_wb, v_file_pmt]);
  if (select count(*) from unnest(v_got) u where u = any(array[v_char_wb, v_char_pmt])) <> 2
     or cardinality(v_got) <> 2 then
    raise exception 'Expected WB and Paramount characters, got %', v_got;
  end if;
end
$t$;

rollback;
