-- Issue popcre/shared-db#7232: contract tests for 2026-11-29 plm.* landing tables,
-- RLS/privilege boundaries, and public.popsg_file_scrape_characters Sesame/Marvel arms.
-- Synthetic invented values only; zero licensed data.

begin;

do $$
declare
  v_tables text[] := array[
    'dcp_tile_style_guide_capture',
    'dcp_tile_style_guide_link',
    'wb_starlabs2_delta_capture',
    'wb_starlabs2_property_style_guide',
    'wb_starlabs2_property_character',
    'wb_starlabs2_submission_property',
    'caf_taxonomy_capture',
    'caf_submission_choice',
    'caf_tag',
    'pmt_facet_delta_capture',
    'pmt_facet_delta_entity',
    'pmt_facet_delta_pair'
  ];
  v_t text;
  v_rls boolean;
  v_cid uuid;
  v_res jsonb;
begin
  foreach v_t in array v_tables loop
    select c.relrowsecurity into v_rls
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'plm' and c.relname = v_t;

    if v_rls is distinct from true then
      raise exception 'RLS not enabled on plm.%', v_t;
    end if;

    if has_table_privilege('anon', format('plm.%I', v_t), 'SELECT')
       or has_table_privilege('public', format('plm.%I', v_t), 'SELECT')
       or has_table_privilege('authenticated', format('plm.%I', v_t), 'INSERT')
       or has_table_privilege('authenticated', format('plm.%I', v_t), 'UPDATE')
       or has_table_privilege('authenticated', format('plm.%I', v_t), 'DELETE') then
      raise exception 'plm.% exposed beyond SELECT-only to anon/public/authenticated', v_t;
    end if;

    if not has_table_privilege('authenticated', format('plm.%I', v_t), 'SELECT') then
      raise exception 'authenticated lacks SELECT on plm.%', v_t;
    end if;

    if not has_table_privilege('service_role', format('plm.%I', v_t), 'SELECT') then
      raise exception 'service_role lacks SELECT on plm.%', v_t;
    end if;

    if exists (
      select 1 from pg_policies p
      where p.schemaname = 'plm' and p.tablename = v_t
        and (p.qual is null or btrim(lower(p.qual)) in ('true', '(true)'))
    ) then
      raise exception 'plm.% has a permissive RLS policy', v_t;
    end if;
  end loop;

  -- Per-licensor service_role immutability contract check
  if has_table_privilege('service_role', 'plm.dcp_tile_style_guide_link', 'UPDATE')
     or has_table_privilege('service_role', 'plm.dcp_tile_style_guide_link', 'DELETE') then
    raise exception 'service_role must not hold UPDATE/DELETE on plm.dcp_tile_style_guide_link';
  end if;
  if has_table_privilege('service_role', 'plm.wb_starlabs2_property_character', 'INSERT')
     or has_table_privilege('service_role', 'plm.wb_starlabs2_property_character', 'UPDATE') then
    raise exception 'service_role must hold SELECT only on plm.wb_starlabs2_*';
  end if;
  if has_table_privilege('service_role', 'plm.caf_taxonomy_capture', 'INSERT') then
    raise exception 'service_role must not insert directly into plm.caf_taxonomy_capture';
  end if;
  foreach v_t in array array['caf_taxonomy_capture', 'caf_submission_choice', 'caf_tag'] loop
    if has_table_privilege('service_role', format('plm.%I', v_t), 'UPDATE')
       or has_table_privilege('service_role', format('plm.%I', v_t), 'DELETE')
       or has_table_privilege('service_role', format('plm.%I', v_t), 'TRUNCATE')
       or has_table_privilege('service_role', format('plm.%I', v_t), 'MAINTAIN') then
      raise exception 'service_role holds mutating/admin privilege on plm.%', v_t;
    end if;
  end loop;

  -- NBCU CAF taxonomy capture lifecycle (security definer begin/finalize)
  v_cid := plm.begin_caf_taxonomy_capture(
    'zztest-nbcu-tax-1', 'u2giants/licensor-source-data', repeat('a', 40), repeat('b', 64),
    '2026-11-29T00:00:00Z'::timestamptz, 1, 1, 'contract-test'
  );
  insert into plm.caf_submission_choice (capture_id, field_kind, choice_value, choice_label, source_row_sha256)
  values (v_cid, 'primary_property', '999999', 'ZZTest NBCU Prop', repeat('c', 64));
  insert into plm.caf_tag (capture_id, tag_kind, tag_id, tag_title, raw, source_row_sha256)
  values (v_cid, 'character', 'caf-tags:character/zz/zztest', 'ZZTest Char', '{}'::jsonb, repeat('d', 64));
  v_res := plm.finalize_caf_taxonomy_capture(v_cid);
  if v_res ->> 'status' <> 'complete' then
    raise exception 'finalize_caf_taxonomy_capture failed: %', v_res;
  end if;

  -- public.popsg_file_scrape_characters remains executable only by service_role
  if has_function_privilege('anon', 'public.popsg_file_scrape_characters(uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.popsg_file_scrape_characters(uuid[])', 'EXECUTE') then
    raise exception 'public.popsg_file_scrape_characters exposed to anon/authenticated';
  end if;
  if not has_function_privilege('service_role', 'public.popsg_file_scrape_characters(uuid[])', 'EXECUTE') then
    raise exception 'service_role lacks EXECUTE on public.popsg_file_scrape_characters';
  end if;

  -- Calling with empty array returns 0 rows cleanly
  if exists (select 1 from public.popsg_file_scrape_characters('{}'::uuid[])) then
    raise exception 'empty array returned rows';
  end if;
end $$;

rollback;
