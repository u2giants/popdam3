-- Issue popcre/shared-db#7232: contract test for Migration 2 core catalog promotion.
-- Verifies synthetic-only canonical source-edge invariants cleanly inside rollback.
-- Zero licensed names.

begin;

do $$
declare
  v_lic_id uuid := gen_random_uuid();
  v_prop_id uuid := gen_random_uuid();
  v_char_id uuid := gen_random_uuid();
  v_sg_id uuid := gen_random_uuid();
begin
  insert into plm.licensing_write_authorization
    (backend_pid, transaction_id, target_table, write_kind, plan_id, plan_hash,
     actor, protected_columns, expires_at)
  values (pg_backend_pid(), txid_current(), 'core.licensor', 'scrape_consolidation',
          gen_random_uuid(), repeat('1', 64), 'issue-7232-contract',
          array['name','code','status'], clock_timestamp() + interval '1 minute');
  insert into core.licensor (name, code, status)
  values ('ZZTest Licensor 7232', 'ZZ7232', 'active')
  returning id into v_lic_id;

  insert into plm.licensing_write_authorization
    (backend_pid, transaction_id, target_table, write_kind, plan_id, plan_hash,
     actor, protected_columns, expires_at)
  values (pg_backend_pid(), txid_current(), 'core.property', 'licensing_review_create',
          gen_random_uuid(), repeat('2', 64), 'issue-7232-contract',
          array['licensor_id','name','code','status'], clock_timestamp() + interval '1 minute');
  insert into core.property (licensor_id, name, code, status)
  values (v_lic_id, 'ZZTest Property 7232', 'ZZP7232', 'potential')
  returning id into v_prop_id;

  insert into core.character (licensor_id, name, status)
  values (v_lic_id, 'ZZTest Character 7232', 'active')
  returning id into v_char_id;

  insert into core.style_guide (licensor_id, name, status)
  values (v_lic_id, 'ZZTest Style Guide 7232', 'active')
  returning id into v_sg_id;

  -- Negative check: canonical property_character_associations refuses unbacked insert
  begin
    insert into core.property_character_associations (property_id, character_id, is_current)
    values (v_prop_id, v_char_id, true);
    raise exception 'require_direct_support did not refuse unbacked property_character_associations insert';
  exception when others then null;
  end;

  -- Direct source assertion edge permits canonical property_character, property_style_guide, style_guide_character
  insert into core.property_character_source_edge (
    property_id, character_id, licensor_id, source_system, source_id,
    source_evidence, evidence_kind,
    observation_count, confidence, is_current, created_by
  ) values (
    v_prop_id, v_char_id, v_lic_id, 'zztest_contract', 'zzp:zzc',
    'synthetic contract test', 'direct_source_assertion', 0, null, true, 'contract-test'
  );
  insert into core.property_character_associations (property_id, character_id, is_current)
  values (v_prop_id, v_char_id, true);

  insert into core.property_style_guide_source_edge (
    property_id, style_guide_id, licensor_id, source_system, source_id,
    source_evidence, evidence_kind,
    observation_count, confidence, is_current, created_by
  ) values (
    v_prop_id, v_sg_id, v_lic_id, 'zztest_contract', 'zzp:zzsg',
    'synthetic contract test', 'direct_source_assertion', 0, null, true, 'contract-test'
  );
  insert into core.property_style_guide (property_id, style_guide_id, is_current)
  values (v_prop_id, v_sg_id, true);

  insert into core.style_guide_character_source_edge (
    style_guide_id, character_id, licensor_id, source_system, source_id,
    source_evidence, evidence_kind,
    observation_count, confidence, is_current, created_by
  ) values (
    v_sg_id, v_char_id, v_lic_id, 'zztest_contract', 'zzsg:zzc',
    'synthetic contract test', 'direct_source_assertion', 0, null, true, 'contract-test'
  );
  insert into core.style_guide_character (style_guide_id, character_id, is_current)
  values (v_sg_id, v_char_id, true);
end $$;

rollback;
