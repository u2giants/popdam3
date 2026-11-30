-- Issue popcre/shared-db#2541: link active MG06 properties to exact licensor submission properties.
-- derived-from: 20261113183820
--
-- NO LICENSED VALUES ARE IN THIS FILE.
-- All submission labels are read inside the database from guarded plm.* capture tables via
-- opaque source IDs / SHA-256 keys recorded in the private 2026-10-15 mapping workbook
-- (u2giants/licensor-source-data, sha256 32917567f1f57c78346922361faf0792e4a1fc3142c1bb82747141f4278ee724)
-- and exact post-October-15 submission portal matches.
--
-- Also extends core.property.submission_source and core.submission_property_label() from the
-- initial two submission portals (disney_opa, paramount_trackerplus) to all 10 live submission
-- portals, and backfills core.property.submission_source / submission_property_id /
-- submission_property_name on active MG06 rows already linked in core.taxonomy_source_ref.
-- Idempotent and CI-safe (no-op when seeded catalog rows are absent).

set check_function_bodies = off;

alter table core.property
  drop constraint if exists property_submission_link_pair_ck;

alter table core.property
  add constraint property_submission_link_pair_ck check (
    (submission_source is null) = (submission_property_id is null)
    and (submission_source is null or submission_source = any (array[
      'disney_opa',
      'paramount_trackerplus',
      'warner_product_catalogue',
      'nbcu_caf',
      'coca_cola_brandcomply',
      'sega_submissions',
      'peanuts_submissions',
      'sesame_submissions',
      'wildbrain_submissions',
      'wwe_submissions'
    ]::text[]))
    and (submission_source is not null or submission_property_name is null)
  ) not valid;

alter table core.property
  validate constraint property_submission_link_pair_ck;

create or replace function core.submission_property_label(p_source text, p_id text)
returns text
language sql
stable
security definer
set search_path to 'pg_catalog'
as $function$
  select case p_source
    when 'disney_opa' then
      (select o.property_name
         from plm.opa_property o
        where p_id ~ '^-?[0-9]{1,18}$'
          and o.licensed_property_id = p_id::bigint)
    when 'paramount_trackerplus' then
      (select s.exact_label
         from plm.pmt_trackerplus_submission_property s
        where s.property_local_key = p_id
        order by s.exact_label
        limit 1)
    when 'warner_product_catalogue' then
      (select w.label
         from plm.wb_property w
        where w.source_namespace = 'warner_product_catalogue'
          and w.source_id = p_id
        order by w.label
        limit 1)
    when 'nbcu_caf' then
      (select c.choice_label
         from plm.caf_submission_choice c
        where c.field_kind = 'primary_property'
          and c.choice_value = p_id
        order by c.choice_label
        limit 1)
    when 'coca_cola_brandcomply' then
      (select cv.exact_label
         from plm.coke_vocabulary_value cv
        where cv.vocabulary_kind = 'brand'
          and cv.value_key = p_id
        order by cv.exact_label
        limit 1)
    when 'sega_submissions' then
      (select s.property_label
         from plm.sega_submission_property s
        where s.property_source_id = p_id
        order by s.property_label
        limit 1)
    when 'peanuts_submissions' then
      (select p.exact_label
         from plm.peanuts_submission_property_option p
        where p.option_key = p_id
        order by p.exact_label
        limit 1)
    when 'sesame_submissions' then
      (select s.exact_label
         from plm.sesame_submission_property_option s
        where s.option_key = p_id
        order by s.exact_label
        limit 1)
    when 'wildbrain_submissions' then
      (select w.exact_label
         from plm.wildbrain_submission_property_option w
        where w.option_key = p_id
        order by w.exact_label
        limit 1)
    when 'wwe_submissions' then
      (select w.property_label
         from plm.wwe_property w
        where w.property_source_id = p_id
        order by w.property_label
        limit 1)
  end
$function$;

revoke all on function core.submission_property_label(text, text) from public, anon, authenticated;

do $mg06_submission_links$
declare
  v_actor constant text := 'shared-db migration 20261225152403';
  v_reason constant text := '#2541 active MG06 submission link (2026-11-29)';
  r record;
  v_prop_id uuid;
  v_lic_id uuid;
  v_source_id text;
  v_label text;
  v_existing_ref_id uuid;
  v_existing_entity_id uuid;
  v_existing_lic_id uuid;
  v_existing_status text;
  v_existing_code text;
  v_map_table text;
  v_map_source_id text;
  v_missing_count integer := 0;
begin
  if not exists (select 1 from core.property where status = 'active' and code is not null) then
    raise notice '#2541: no active coded properties in this database; skipping backfill';
    return;
  end if;

  -- Part A: link all 135 ready active MG06 properties across 10 submission portals.
  for r in
    select *
      from (values
      ('122a01c7-010f-4eac-bc5c-1e70a451b8ae'::uuid, 'CC', 'CCC', 'coca_cola_brandcomply', 'plm.coke_vocabulary_value', 'exact-label-sha256:9973fc7a69c59d31246f0166fb40c30f22ccdc7b4bd359f5a09161c317c93301', 'direct', 'oct15_workbook'),
      ('c8ee8ddc-25c2-4835-a3dd-fc5fac4c962b'::uuid, 'CC', 'CCZ', 'coca_cola_brandcomply', 'plm.coke_vocabulary_value', 'exact-label-sha256:cb38592213d6987715d3e6e7fcb4338ba095d1ccd72ff351b2e20b0d7473e014', 'direct', 'oct15_workbook'),
      ('f8d43f7d-3e49-402e-8fa4-09638bd56c69'::uuid, 'CC', 'CDC', 'coca_cola_brandcomply', 'plm.coke_vocabulary_value', 'exact-label-sha256:152125ebefd425f7e6157e0fa1ac221a496597aa2c419a7167153a4cd95a17fb', 'direct', 'oct15_workbook'),
      ('4ef79bdc-7766-4d12-9c4b-3a2ac45f1b4a'::uuid, 'CC', 'CKC', 'coca_cola_brandcomply', 'plm.coke_vocabulary_value', 'exact-label-sha256:84e299e99dd60eba2a5e4c8445212cc3c71ca73e3626d960d4b9444f98ea2710', 'direct', 'oct15_workbook'),
      ('9d8aae5e-7603-4360-9fed-9e2746ec271c'::uuid, 'DY', 'BU', 'disney_opa', 'plm.opa_property', '176', 'direct', 'oct15_workbook'),
      ('048df4ac-fc96-4fe3-974a-46efa6f19793'::uuid, 'DY', 'DY', 'disney_opa', 'plm.opa_property', '38', 'direct', 'oct15_workbook'),
      ('2baa138b-bd0f-411a-88ae-f0e7653366d3'::uuid, 'DY', 'F2', 'disney_opa', 'plm.opa_property', '1159075393', 'direct', 'oct15_workbook'),
      ('07cf2941-abf3-4394-a7cb-c804c524b9e1'::uuid, 'DY', 'HM', 'disney_opa', 'plm.opa_property', '397', 'direct', 'oct15_workbook'),
      ('2a83c3d9-794d-41cc-8467-f53a27ddb625'::uuid, 'DY', 'LS', 'disney_opa', 'plm.opa_property', '137', 'direct', 'oct15_workbook'),
      ('46be5003-d83b-4bec-9143-ee9632f1b688'::uuid, 'DY', 'LSL', 'disney_opa', 'plm.opa_property', '1159151809', 'direct', 'oct15_workbook'),
      ('c2add690-3f96-4649-adea-556f19f0a8df'::uuid, 'DY', 'MS', 'disney_opa', 'plm.opa_property', '180', 'direct', 'oct15_workbook'),
      ('d794c6fb-9227-47fc-90ef-55d7569ef495'::uuid, 'DY', 'NG', 'disney_opa', 'plm.opa_property', '1159074933', 'direct', 'oct15_workbook'),
      ('213ed67d-438f-4f5f-bb24-44f79b770704'::uuid, 'DY', 'PN', 'disney_opa', 'plm.opa_property', '52', 'direct', 'oct15_workbook'),
      ('b6c39c03-6f34-43f3-b84e-87aba615ac45'::uuid, 'DY', 'PX', 'disney_opa', 'plm.opa_property', '944', 'direct', 'oct15_workbook'),
      ('ac30920a-ed79-4f75-8dfa-7fd206dff05b'::uuid, 'DY', 'UP', 'disney_opa', 'plm.opa_property', '499', 'direct', 'oct15_workbook'),
      ('2be6ea98-3bb8-452a-bcc6-30d51b8beea8'::uuid, 'MV', 'AV', 'disney_opa', 'plm.opa_property', '709', 'direct', 'oct15_workbook'),
      ('ceeec50b-3b5a-4ea4-9f0f-81640908f939'::uuid, 'MV', 'CM', 'disney_opa', 'plm.opa_property', '1071', 'direct', 'oct15_workbook'),
      ('a5e1bf0e-637a-4dfa-b876-736fa6c160a9'::uuid, 'MV', 'DP', 'disney_opa', 'plm.opa_property', '1108', 'direct', 'oct15_workbook'),
      ('aed914ed-2d23-496b-88e7-97e7202d5e82'::uuid, 'MV', 'FFF', 'disney_opa', 'plm.opa_property', '1159142150', 'direct', 'oct15_workbook'),
      ('324c7dff-f984-495b-8c48-500a024757b2'::uuid, 'MV', 'GM', 'disney_opa', 'plm.opa_property', '1094', 'direct', 'oct15_workbook'),
      ('bafff40f-dfaa-43de-a5d9-8a002cf89464'::uuid, 'MV', 'MG', 'disney_opa', 'plm.opa_property', '629', 'direct', 'oct15_workbook'),
      ('ba64e119-517e-41c2-9679-650e62ca4287'::uuid, 'MV', 'MV', 'disney_opa', 'plm.opa_property', '634', 'direct', 'oct15_workbook'),
      ('7d31f38b-f65a-4558-b225-4cf2fe6219d2'::uuid, 'MV', 'PU', 'disney_opa', 'plm.opa_property', '1111', 'direct', 'oct15_workbook'),
      ('9a46a47f-8223-44d9-bcd3-e5cb67858af4'::uuid, 'MV', 'SX', 'disney_opa', 'plm.opa_property', '1159114229', 'direct', 'oct15_workbook'),
      ('980f2116-9f7c-4196-abe7-47bd6d607bf7'::uuid, 'NB', '55', 'nbcu_caf', 'plm.caf_submission_choice', '7206', 'direct', 'oct15_workbook'),
      ('8140b36b-82d2-4289-b56f-d2cdfbcd1905'::uuid, 'NB', 'BK', 'nbcu_caf', 'plm.caf_submission_choice', '1527', 'direct', 'oct15_workbook'),
      ('9db1ae70-8bdb-40a3-a8a8-66e54b1edced'::uuid, 'NB', 'BTF', 'nbcu_caf', 'plm.caf_submission_choice', '3463', 'direct', 'oct15_workbook'),
      ('9e7ff2c4-4986-48ac-a68c-05bb5f6a647b'::uuid, 'NB', 'CE', 'nbcu_caf', 'plm.caf_submission_choice', '1055', 'direct', 'oct15_workbook'),
      ('6bb79348-9704-4fba-94e5-48bdef01c3ad'::uuid, 'NB', 'CG', 'nbcu_caf', 'plm.caf_submission_choice', '1752', 'direct', 'oct15_workbook'),
      ('41fef4a7-4cd8-43ab-949f-fb19747fd328'::uuid, 'NB', 'CK', 'nbcu_caf', 'plm.caf_submission_choice', '3464', 'direct', 'oct15_workbook'),
      ('3cd6ee16-8828-49aa-ab13-ca926d156d5c'::uuid, 'NB', 'DZ', 'nbcu_caf', 'plm.caf_submission_choice', '1553', 'direct', 'oct15_workbook'),
      ('bb6b117f-dbf7-4261-9680-84bff7e214bc'::uuid, 'NB', 'ET', 'nbcu_caf', 'plm.caf_submission_choice', '1211', 'direct', 'oct15_workbook'),
      ('a28c4295-29dd-4728-be2c-50a39a0eadfb'::uuid, 'NB', 'FC', 'nbcu_caf', 'plm.caf_submission_choice', '2084', 'direct', 'oct15_workbook'),
      ('f98b536b-8227-4c40-96eb-20be20019221'::uuid, 'NB', 'FD', 'nbcu_caf', 'plm.caf_submission_choice', '1216', 'direct', 'oct15_workbook'),
      ('cc45c29a-9e47-42cf-b0ba-91dbe37bd24d'::uuid, 'NB', 'FF', 'nbcu_caf', 'plm.caf_submission_choice', '1345', 'direct', 'oct15_workbook'),
      ('b62f91c3-d0fb-43f6-97a1-49a41519bb82'::uuid, 'NB', 'FX', 'nbcu_caf', 'plm.caf_submission_choice', '5184', 'direct', 'oct15_workbook'),
      ('1619b3fc-b831-4ec4-86bf-456d6213132d'::uuid, 'NB', 'G5', 'nbcu_caf', 'plm.caf_submission_choice', '3753', 'direct', 'exact_submission_name'),
      ('79dd7c7b-f654-47f4-8319-8d1d5a594020'::uuid, 'NB', 'GB', 'nbcu_caf', 'plm.caf_submission_choice', '3768', 'direct', 'oct15_workbook'),
      ('dabdc9d7-1556-4d96-abbd-7c6036bc8f2a'::uuid, 'NB', 'GD', 'nbcu_caf', 'plm.caf_submission_choice', '4818', 'direct', 'oct15_workbook'),
      ('dc0c8af7-53cd-4d74-b4a4-6aed3ee80cfc'::uuid, 'NB', 'GDL', 'nbcu_caf', 'plm.caf_submission_choice', '7006', 'direct', 'oct15_workbook'),
      ('7164dc50-4c3a-42a1-90a1-9f9af1e8c0de'::uuid, 'NB', 'HB', 'nbcu_caf', 'plm.caf_submission_choice', '2115', 'direct', 'oct15_workbook'),
      ('b5592e78-7782-41b5-8298-8ec5a93059a7'::uuid, 'NB', 'HD', 'nbcu_caf', 'plm.caf_submission_choice', '3422', 'direct', 'oct15_workbook'),
      ('3c45b8c1-fa01-4da2-a66f-8bb28b80bd09'::uuid, 'NB', 'HDL', 'nbcu_caf', 'plm.caf_submission_choice', '6607', 'direct', 'oct15_workbook'),
      ('9359cb30-a6b7-47ce-8915-7ada4cc8ad21'::uuid, 'NB', 'HG', 'nbcu_caf', 'plm.caf_submission_choice', '1251', 'direct', 'oct15_workbook'),
      ('3d6fe703-af55-4ef8-8739-1bb940850853'::uuid, 'NB', 'HH', 'nbcu_caf', 'plm.caf_submission_choice', '2240', 'direct', 'oct15_workbook'),
      ('132676c7-6d22-4f76-a8cb-be1928e43979'::uuid, 'NB', 'HN', 'nbcu_caf', 'plm.caf_submission_choice', '1829', 'direct', 'oct15_workbook'),
      ('6988a57b-bd47-486f-996c-6831e93598d6'::uuid, 'NB', 'JD', 'nbcu_caf', 'plm.caf_submission_choice', '1837', 'direct', 'exact_submission_name'),
      ('d99503fb-53e7-4d2c-8866-13d5be94bd56'::uuid, 'NB', 'JR', 'nbcu_caf', 'plm.caf_submission_choice', '3460', 'direct', 'oct15_workbook'),
      ('8f723630-2d55-4a46-a9bd-abaa91d70d40'::uuid, 'NB', 'JW', 'nbcu_caf', 'plm.caf_submission_choice', '1217', 'direct', 'oct15_workbook'),
      ('5419699d-6dcf-4ed2-b1df-cf2f68591836'::uuid, 'NB', 'KP', 'nbcu_caf', 'plm.caf_submission_choice', '3469', 'direct', 'oct15_workbook'),
      ('eb50f543-5d10-4cc5-bb7e-824b8ad212b5'::uuid, 'NB', 'MN', 'nbcu_caf', 'plm.caf_submission_choice', '2576', 'direct', 'oct15_workbook'),
      ('b07cda08-51e3-4a9a-bd78-80306f4fb093'::uuid, 'NB', 'MY', 'nbcu_caf', 'plm.caf_submission_choice', '1312', 'direct', 'exact_submission_name'),
      ('f77381a2-41db-4c21-a4a3-e588e982010c'::uuid, 'NB', 'MYF', 'nbcu_caf', 'plm.caf_submission_choice', '3465', 'direct', 'exact_submission_name'),
      ('923af469-f81f-48ec-ae6c-d0c18bf85414'::uuid, 'NB', 'SF', 'nbcu_caf', 'plm.caf_submission_choice', '1088', 'direct', 'oct15_workbook'),
      ('7865b410-afb6-4307-9560-4dfa2e5c3165'::uuid, 'NB', 'SH', 'nbcu_caf', 'plm.caf_submission_choice', '3475', 'direct', 'oct15_workbook'),
      ('4529860c-f033-417a-b230-86b25db19d27'::uuid, 'NB', 'SZ', 'nbcu_caf', 'plm.caf_submission_choice', '3647', 'direct', 'oct15_workbook'),
      ('64660cdc-0134-48a0-bd28-d325572e7ea1'::uuid, 'NB', 'TR', 'nbcu_caf', 'plm.caf_submission_choice', '4090', 'direct', 'oct15_workbook'),
      ('6198a8d7-e000-4025-a042-d42481af6756'::uuid, 'NB', 'W1', 'nbcu_caf', 'plm.caf_submission_choice', '5128', 'direct', 'oct15_workbook'),
      ('9c8f531f-32ab-4e23-a701-8ee73d92cef0'::uuid, 'NB', 'W2', 'nbcu_caf', 'plm.caf_submission_choice', '6367', 'direct', 'oct15_workbook'),
      ('89a72f5f-798b-4902-9aab-4f01204720aa'::uuid, 'NB', 'WA', 'nbcu_caf', 'plm.caf_submission_choice', '3799', 'direct', 'oct15_workbook'),
      ('bb313a7c-9cad-42fd-b6f5-5ce3b1f1f231'::uuid, 'PN', 'CBR', 'peanuts_submissions', 'plm.peanuts_submission_property_option', '830289a7f240add97d0d8be4436c14851eb1a27463b99d1e027a6fff6d573c77', 'sha256', 'exact_submission_name'),
      ('4a9b6b9b-7f12-45fa-b901-5cc274a6e4b0'::uuid, 'PN', 'UT', 'peanuts_submissions', 'plm.peanuts_submission_property_option', '00c8d1e2ced84533bbb82b931e2cfd0864dda099d2601b9ac74bb9e5327144ae', 'sha256', 'oct15_workbook'),
      ('30414503-8d60-4bd9-bf40-80378d2f518d'::uuid, 'SE', 'GA', 'sega_submissions', 'plm.sega_submission_property', '141', 'direct', 'oct15_workbook'),
      ('35cc5a57-b5e6-4c98-8a66-f2785fb68dce'::uuid, 'SE', 'SC', 'sega_submissions', 'plm.sega_submission_property', '126', 'direct', 'oct15_workbook'),
      ('b2d6def6-62bf-4303-9f94-220e03c3071b'::uuid, 'SE', 'SR', 'sega_submissions', 'plm.sega_submission_property', '127', 'direct', 'oct15_workbook'),
      ('6467088e-535e-4356-af94-a5e942f8063e'::uuid, 'SM', 'ES', 'sesame_submissions', 'plm.sesame_submission_property_option', '6f101119-6043-45b2-be4c-f4d42e65022c', 'direct', 'oct15_workbook'),
      ('c3110bab-f308-43b5-bcd2-025fe978650a'::uuid, 'SS', 'SSH', 'wildbrain_submissions', 'plm.wildbrain_submission_property_option', 'e608bfe3-a3e2-439a-899d-dc88a59e9b58', 'direct', 'oct15_workbook'),
      ('91806e1c-ea24-4a90-a037-cc3a4b990189'::uuid, 'VM', 'NT', 'paramount_trackerplus', 'plm.pmt_trackerplus_submission_property', 'b0e25444e346e2a0d69c32cf74bd9745f8848fc29164a87bf7dda03fb58b7147', 'direct', 'oct15_workbook'),
      ('0c1fc67f-9e9c-4811-8d4c-5e5a0abda596'::uuid, 'WB', 'ADT', 'warner_product_catalogue', 'plm.wb_property', 'e6ca2efa-4086-43c7-9885-fe092cdb8523', 'direct', 'oct15_workbook'),
      ('7536e022-4b0c-4975-9ceb-203e4ac428e6'::uuid, 'WB', 'AQ', 'warner_product_catalogue', 'plm.wb_property', '75d12b11-29d8-4387-9342-f6276a4386d4', 'direct', 'oct15_workbook'),
      ('3083bfc5-3c2c-463b-b91c-ee95e3fa415c'::uuid, 'WB', 'BA', 'warner_product_catalogue', 'plm.wb_property', '582035ee-5850-4df7-aa59-1f858212f025', 'direct', 'oct15_workbook'),
      ('fe333f34-e6e9-4b13-af25-358a1d7f7d27'::uuid, 'WB', 'BC', 'warner_product_catalogue', 'plm.wb_property', '39b04e21-452f-4e5f-838a-7a9b2ce9935f', 'direct', 'exact_submission_name'),
      ('4e41dcdf-a2cb-4ddd-ad03-f447ab73615a'::uuid, 'WB', 'BJ', 'warner_product_catalogue', 'plm.wb_property', 'df1d2e6a-1d20-49e9-b6b9-26d7c0fd9a5d', 'direct', 'oct15_workbook'),
      ('3559b3bc-6081-453a-b7de-abccd75e744e'::uuid, 'WB', 'BM', 'warner_product_catalogue', 'plm.wb_property', 'd34589c0-3a64-4f1a-9937-a79a1490e7d4', 'direct', 'oct15_workbook'),
      ('f3633fcf-6356-481f-892c-7cbd71986c05'::uuid, 'WB', 'BV', 'warner_product_catalogue', 'plm.wb_property', 'a1874fa3-57f5-43be-8c50-ee099738c488', 'direct', 'exact_submission_name'),
      ('3f0cef0d-488b-4cc3-ab72-0cf273b2c1c8'::uuid, 'WB', 'C1', 'warner_product_catalogue', 'plm.wb_property', '3a8f262d-2865-40f8-8607-71a2e07716c6', 'direct', 'oct15_workbook'),
      ('773831f5-6395-4734-9633-69a1fb300725'::uuid, 'WB', 'C3', 'warner_product_catalogue', 'plm.wb_property', '79c6d511-c7e4-4f32-9958-c9e05b933b82', 'direct', 'oct15_workbook'),
      ('dc025c07-afd4-44b3-b810-9cc35b1fc280'::uuid, 'WB', 'C6', 'warner_product_catalogue', 'plm.wb_property', '5920496d-31d2-4487-a584-7ecb941aee91', 'direct', 'oct15_workbook'),
      ('01e61839-32ad-4eaf-b9e4-14b97cbd86b1'::uuid, 'WB', 'CD', 'warner_product_catalogue', 'plm.wb_property', 'd6b6656e-8f28-4431-a955-d74762ee1105', 'direct', 'oct15_workbook'),
      ('1c75f413-582a-4ea0-87a1-3f5f3027c1ac'::uuid, 'WB', 'CS', 'warner_product_catalogue', 'plm.wb_property', '62381740-679e-4f18-8dda-d37123ac794e', 'direct', 'oct15_workbook'),
      ('a265ad05-0b9e-4cc7-8cb4-1b5e8f7c5ed1'::uuid, 'WB', 'DH', 'warner_product_catalogue', 'plm.wb_property', '65efa063-7947-422b-9d68-6cc8bd983bcc', 'direct', 'oct15_workbook'),
      ('4250d524-16a2-4037-99c9-c7a64cd84d23'::uuid, 'WB', 'DK1', 'warner_product_catalogue', 'plm.wb_property', 'b87f25be-728f-4c44-9142-a0830a1526c1', 'direct', 'exact_submission_name'),
      ('9e357291-72e3-4431-b3f6-836241a1ff62'::uuid, 'WB', 'DK2', 'warner_product_catalogue', 'plm.wb_property', 'e905b4c6-6937-417b-916b-b422f4ee5fb4', 'direct', 'exact_submission_name'),
      ('0d390b7e-9fdb-4386-8a1b-b5e68ca37ff7'::uuid, 'WB', 'EF', 'warner_product_catalogue', 'plm.wb_property', 'd9ce0e26-f9c8-4919-a190-876124d654c6', 'direct', 'oct15_workbook'),
      ('09ea2689-40d5-4a5b-90ee-4b44c5453f69'::uuid, 'WB', 'FJ', 'warner_product_catalogue', 'plm.wb_property', '47b51c4c-7932-49fb-9841-3688ec1c1750', 'direct', 'oct15_workbook'),
      ('81d51de1-6ad8-45f2-889f-6b27a10faece'::uuid, 'WB', 'FM', 'warner_product_catalogue', 'plm.wb_property', 'a81bbbdb-4c1d-407c-af82-0f8486196d0f', 'direct', 'oct15_workbook'),
      ('95c1c2a5-da7b-4e69-b275-bc57e0298396'::uuid, 'WB', 'FN', 'warner_product_catalogue', 'plm.wb_property', '1f8bfaa9-24bc-4234-9340-df435aed6759', 'direct', 'oct15_workbook'),
      ('51c0a7eb-64ab-498a-90d0-6d620dbce0c3'::uuid, 'WB', 'FS', 'warner_product_catalogue', 'plm.wb_property', 'a96c2415-05f6-43be-96d1-a2a723d69596', 'direct', 'oct15_workbook'),
      ('3577f4c0-e900-45e8-aecc-89d4eac0bd6f'::uuid, 'WB', 'FT', 'warner_product_catalogue', 'plm.wb_property', 'cd620d1a-57a0-43c5-961d-a267017b0e45', 'direct', 'oct15_workbook'),
      ('2c84cfcb-a66b-4ccf-b2db-c59f202b1084'::uuid, 'WB', 'G0', 'warner_product_catalogue', 'plm.wb_property', 'cc4322bf-7c55-4d48-ae4e-237bd762b9a5', 'direct', 'exact_submission_name'),
      ('c8d1dd59-7c9a-4a58-ac46-63789df04286'::uuid, 'WB', 'GGS', 'warner_product_catalogue', 'plm.wb_property', 'da499469-a4d3-42a7-9916-77a9bb6f06bd', 'direct', 'oct15_workbook'),
      ('05017d26-20b7-445b-b747-4233599479c8'::uuid, 'WB', 'GN', 'warner_product_catalogue', 'plm.wb_property', 'ac2ac2e8-f392-4d8e-a085-d58e6d8d415e', 'direct', 'oct15_workbook'),
      ('cb0e8c79-3642-4c2a-8f3f-90514ef596b2'::uuid, 'WB', 'GN1', 'warner_product_catalogue', 'plm.wb_property', '5727fc93-bdf9-4a99-a776-0a1b05129422', 'direct', 'exact_submission_name'),
      ('6055985e-85fc-4417-af89-eeda96036e47'::uuid, 'WB', 'GN2', 'warner_product_catalogue', 'plm.wb_property', '8f237a4f-1db7-45c1-9d66-269c3a5f5d70', 'direct', 'exact_submission_name'),
      ('6894b647-b4b0-45b3-8f5f-8490044c9221'::uuid, 'WB', 'GS', 'warner_product_catalogue', 'plm.wb_property', '80c13597-3a4e-40c3-a3f0-6383c0e2103d', 'direct', 'oct15_workbook'),
      ('be51fe30-87a9-409e-bf62-43d5c18e039f'::uuid, 'WB', 'GT', 'warner_product_catalogue', 'plm.wb_property', '90b93c4e-93c7-46ab-a127-99cf146f87ab', 'direct', 'oct15_workbook'),
      ('11fbb138-f95b-4dfb-a219-7d8fde689c3a'::uuid, 'WB', 'H1', 'warner_product_catalogue', 'plm.wb_property', 'fec78022-d386-4129-b817-205c57e20fdf', 'direct', 'exact_submission_name'),
      ('921fe41b-2550-46d4-8480-a80a109a6fdc'::uuid, 'WB', 'H2', 'warner_product_catalogue', 'plm.wb_property', 'eedf2e9e-3557-43a8-b7fd-7b9eade2f724', 'direct', 'exact_submission_name'),
      ('5c3926e5-2287-4ee1-9c7e-37bcf4cdd4b1'::uuid, 'WB', 'H3', 'warner_product_catalogue', 'plm.wb_property', 'c9cd6357-afc8-4ae0-9046-75eccf5625a5', 'direct', 'exact_submission_name'),
      ('af2690d5-9cbc-4fc0-9c14-3361c2ad35f6'::uuid, 'WB', 'H4', 'warner_product_catalogue', 'plm.wb_property', 'b27e1d9e-6c78-48f2-aaea-17db29521142', 'direct', 'exact_submission_name'),
      ('789d452a-c928-4930-81fd-34806051de39'::uuid, 'WB', 'H5', 'warner_product_catalogue', 'plm.wb_property', '9aa62e28-ef77-4812-ae03-c3e07d9e502c', 'direct', 'exact_submission_name'),
      ('88bbf618-68aa-4442-a0f1-ce04932a6dbd'::uuid, 'WB', 'H6', 'warner_product_catalogue', 'plm.wb_property', 'ff5dc36a-031f-48e6-ac57-9bcf06608b4c', 'direct', 'exact_submission_name'),
      ('8ae9acd3-fdfb-4935-981f-90c91f13fb43'::uuid, 'WB', 'H7', 'warner_product_catalogue', 'plm.wb_property', '4b2fecfa-9a92-4b0b-83d4-99789d6bcdc9', 'direct', 'exact_submission_name'),
      ('462b92c4-070f-4cd5-9f44-9cbd3e5fb27e'::uuid, 'WB', 'H8', 'warner_product_catalogue', 'plm.wb_property', '4f9ff209-95f6-494b-a646-ee75b8829d80', 'direct', 'exact_submission_name'),
      ('41d6ce7c-f996-4d24-ba8c-a4b96d0ba010'::uuid, 'WB', 'H9', 'warner_product_catalogue', 'plm.wb_property', 'a062d1fb-3e76-499c-9c2a-4f32d1dbc4d0', 'direct', 'exact_submission_name'),
      ('891c552f-0875-4a90-9b3b-7543331f6f7c'::uuid, 'WB', 'JG', 'warner_product_catalogue', 'plm.wb_property', 'acead133-c8da-4d20-8762-f7b0ee5a9b2f', 'direct', 'oct15_workbook'),
      ('e2d05ba9-0c5e-47e1-a22b-5acf17f51683'::uuid, 'WB', 'L1', 'warner_product_catalogue', 'plm.wb_property', 'f9958913-3e87-427c-9676-6e907725f9bc', 'direct', 'exact_submission_name'),
      ('c648a082-f22e-48e3-a0a7-3fbf37a08d4a'::uuid, 'WB', 'L2', 'warner_product_catalogue', 'plm.wb_property', 'd4baea62-d098-4319-9878-d34130d93af4', 'direct', 'exact_submission_name'),
      ('ef57a210-8b28-4d65-becb-2bb625416aa2'::uuid, 'WB', 'LB', 'warner_product_catalogue', 'plm.wb_property', 'cc51835c-d14c-4193-a32c-059a3cb1ab02', 'direct', 'exact_submission_name'),
      ('abf71e62-7598-4b34-b07f-364eea7cac07'::uuid, 'WB', 'LR', 'warner_product_catalogue', 'plm.wb_property', '37f3b962-aa5d-40d5-b6fd-5471875e64ce', 'direct', 'oct15_workbook'),
      ('b2bf31a7-f69a-46c8-8819-eda0605dc07a'::uuid, 'WB', 'LT', 'warner_product_catalogue', 'plm.wb_property', '4e9997e0-0951-409d-81a8-24acf671d7d7', 'direct', 'oct15_workbook'),
      ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, 'WB', 'MB', 'warner_product_catalogue', 'plm.wb_property', 'e620b231-1d1c-4196-b0d1-47d51c013be4', 'direct', 'oct15_workbook'),
      ('22bb7058-20ff-481e-8374-83534a42289a'::uuid, 'WB', 'N2', 'warner_product_catalogue', 'plm.wb_property', 'c9fa32d1-03cd-4998-ab93-b0d76d1a3974', 'direct', 'exact_submission_name'),
      ('46a2193f-c29a-424e-813a-8e173f38cb27'::uuid, 'WB', 'N3', 'warner_product_catalogue', 'plm.wb_property', 'bc4be871-167e-4e2d-adf9-8e848b8f1111', 'direct', 'oct15_workbook'),
      ('3e4d0960-fbb8-4e20-add8-88cebf8d4af5'::uuid, 'WB', 'N8', 'warner_product_catalogue', 'plm.wb_property', 'f6d0612b-f351-40c7-9dff-cf09ab73c381', 'direct', 'oct15_workbook'),
      ('82f92fab-9620-478e-b33a-83db2a95c9b5'::uuid, 'WB', 'NE', 'warner_product_catalogue', 'plm.wb_property', 'f40337ea-c052-4185-96a7-29e1d6f0ac2c', 'direct', 'oct15_workbook'),
      ('7bdd3e50-e0bb-470e-9479-28f2ace5fe88'::uuid, 'WB', 'OGW', 'warner_product_catalogue', 'plm.wb_property', '5c56e057-3c94-4fdb-9bc4-8203eed27ce2', 'direct', 'oct15_workbook'),
      ('89fae816-2cd6-462f-ab11-c3853ec141fb'::uuid, 'WB', 'PW', 'warner_product_catalogue', 'plm.wb_property', '1775f9b3-94c0-4013-a7bc-7cfce115ed09', 'direct', 'oct15_workbook'),
      ('789246d1-d721-40fb-97b6-ecfc73c3e2a3'::uuid, 'WB', 'RK', 'warner_product_catalogue', 'plm.wb_property', 'ff8802e7-88b4-4719-b1a7-255e87aa643f', 'direct', 'oct15_workbook'),
      ('9e37d341-ecaf-42ae-b990-788d8c02e72e'::uuid, 'WB', 'RS', 'warner_product_catalogue', 'plm.wb_property', 'd28daf47-ff35-4d5a-84fe-232c9b141ba3', 'direct', 'oct15_workbook'),
      ('72e026f2-e0ca-4fe8-b96d-4090519e47c6'::uuid, 'WB', 'SFS', 'warner_product_catalogue', 'plm.wb_property', 'dea50cdb-27d0-4083-a51b-bd1cf906365c', 'direct', 'oct15_workbook'),
      ('a2fd8bd6-2db3-4648-ba6d-03b26c951904'::uuid, 'WB', 'SG', 'warner_product_catalogue', 'plm.wb_property', '92aaa08b-377a-4ff0-853b-fe95e2f4ddde', 'direct', 'oct15_workbook'),
      ('0e91fc60-b4a5-4d27-aed7-1c65aaa075f8'::uuid, 'WB', 'SGT', 'warner_product_catalogue', 'plm.wb_property', '32abfd9e-09cc-4261-a96f-b905be158fd3', 'direct', 'exact_submission_name'),
      ('8218937e-1417-4416-9e3f-8987f04f09b9'::uuid, 'WB', 'SM', 'warner_product_catalogue', 'plm.wb_property', '8bc77ac3-ffe7-4884-984e-7becf71a4775', 'direct', 'oct15_workbook'),
      ('9981838d-f7b5-491a-bf4b-7b994ba3ef41'::uuid, 'WB', 'SN', 'warner_product_catalogue', 'plm.wb_property', 'a2770883-f58b-4735-a41e-b816ad17b914', 'direct', 'oct15_workbook'),
      ('8e23f07e-2e09-4303-b451-8326654a3224'::uuid, 'WB', 'T0', 'warner_product_catalogue', 'plm.wb_property', '415c6fe7-e5a7-4505-a1e8-e2b91abb423c', 'direct', 'oct15_workbook'),
      ('99e3b4f5-f7ec-4d7a-b56a-9b71b374b61c'::uuid, 'WB', 'TB', 'warner_product_catalogue', 'plm.wb_property', 'e79d02f4-8698-4f81-b49c-3b3ba732bbb7', 'direct', 'oct15_workbook'),
      ('158e853d-81e3-4061-a72b-5f885e278163'::uuid, 'WB', 'TJ', 'warner_product_catalogue', 'plm.wb_property', '7ad5ffb3-acb6-4cec-a8c2-e02b651c40b8', 'direct', 'oct15_workbook'),
      ('6035073f-3993-45b1-baa9-594db3b634da'::uuid, 'WB', 'TL', 'warner_product_catalogue', 'plm.wb_property', 'e38f70b8-0226-4ae4-81d2-7ea11f5e74de', 'direct', 'oct15_workbook'),
      ('7461672c-05ff-4291-8eed-2a06d8be38eb'::uuid, 'WB', 'WD', 'warner_product_catalogue', 'plm.wb_property', 'dfd25b62-95d4-48e8-bfe0-b9adcb74501a', 'direct', 'oct15_workbook'),
      ('387bd16b-3cfe-4aec-b2d6-0550e7a3a54c'::uuid, 'WB', 'WT', 'warner_product_catalogue', 'plm.wb_property', '0d6d83de-3d34-4971-bd0e-2ad8f6b0052c', 'direct', 'oct15_workbook'),
      ('5a4a88ac-5064-4b36-863f-666c56849ead'::uuid, 'WB', 'WW', 'warner_product_catalogue', 'plm.wb_property', '243bca35-e435-4a7d-b18f-7e54f9d56c6d', 'direct', 'oct15_workbook'),
      ('1ed0a814-bc1e-4874-9850-9d6dcf297ad6'::uuid, 'WB', 'WZ', 'warner_product_catalogue', 'plm.wb_property', '99afa4da-ee2f-49b0-bb0a-9c0b88b70d5e', 'direct', 'oct15_workbook'),
      ('d4b67e8e-4376-4dc7-ad97-0336d0b1a609'::uuid, 'WB', 'XP', 'warner_product_catalogue', 'plm.wb_property', '74047c90-9b91-4502-b175-70bbdd30f472', 'direct', 'oct15_workbook'),
      ('b25b7831-0bff-47b4-b827-af1b596de623'::uuid, 'WW', 'WNX', 'wwe_submissions', 'plm.wwe_property', '9000001-0', 'direct', 'oct15_workbook')
      ) as t(prop_id, lic_code, mg06_code, submission_source, source_table, opaque_key, key_mode, origin)
  loop
    select p.id, p.licensor_id
      into v_prop_id, v_lic_id
      from core.property p
      join core.licensor l on l.id = p.licensor_id
     where p.id = r.prop_id
       and l.code = r.lic_code
       and p.code = r.mg06_code
       and p.status = 'active';
    if v_prop_id is null then
      continue;
    end if;

    v_source_id := null;
    v_label := null;
    case r.submission_source
      when 'disney_opa' then
        select o.licensed_property_id::text, o.property_name
          into v_source_id, v_label
          from plm.opa_property o
         where r.opaque_key ~ '^-?[0-9]{1,18}$'
           and o.licensed_property_id = r.opaque_key::bigint;
      when 'paramount_trackerplus' then
        select s.property_local_key, s.exact_label
          into v_source_id, v_label
          from plm.pmt_trackerplus_submission_property s
         where s.property_local_key = r.opaque_key
         order by s.exact_label
         limit 1;
      when 'warner_product_catalogue' then
        select w.source_id, w.label
          into v_source_id, v_label
          from plm.wb_property w
         where w.source_namespace = 'warner_product_catalogue'
           and w.source_id = r.opaque_key
         order by w.label
         limit 1;
      when 'nbcu_caf' then
        select c.choice_value, c.choice_label
          into v_source_id, v_label
          from plm.caf_submission_choice c
         where c.field_kind = 'primary_property'
           and c.choice_value = r.opaque_key
         order by c.choice_label
         limit 1;
      when 'coca_cola_brandcomply' then
        select cv.value_key, cv.exact_label
          into v_source_id, v_label
          from plm.coke_vocabulary_value cv
         where cv.vocabulary_kind = 'brand'
           and cv.value_key = r.opaque_key
         order by cv.exact_label
         limit 1;
      when 'sega_submissions' then
        select s.property_source_id, s.property_label
          into v_source_id, v_label
          from plm.sega_submission_property s
         where s.property_source_id = r.opaque_key
         order by s.property_label
         limit 1;
      when 'peanuts_submissions' then
        select p.option_key, p.exact_label
          into v_source_id, v_label
          from plm.peanuts_submission_property_option p
         where (r.key_mode = 'sha256' and encode(extensions.digest(p.option_key, 'sha256'), 'hex') = r.opaque_key)
            or (r.key_mode <> 'sha256' and p.option_key = r.opaque_key)
         order by p.exact_label
         limit 1;
      when 'sesame_submissions' then
        select s.option_key, s.exact_label
          into v_source_id, v_label
          from plm.sesame_submission_property_option s
         where s.option_key = r.opaque_key
         order by s.exact_label
         limit 1;
      when 'wildbrain_submissions' then
        select w.option_key, w.exact_label
          into v_source_id, v_label
          from plm.wildbrain_submission_property_option w
         where w.option_key = r.opaque_key
         order by w.exact_label
         limit 1;
      when 'wwe_submissions' then
        select w.property_source_id, w.property_label
          into v_source_id, v_label
          from plm.wwe_property w
         where w.property_source_id = r.opaque_key
         order by w.property_label
         limit 1;
    end case;

    if v_source_id is null or v_label is null then
      continue;
    end if;

    -- Upsert portal submission ref in core.taxonomy_source_ref, moving any duplicate
    -- same-licensor potential/inactive ref onto the active MG06 row.
    v_existing_ref_id := null;
    v_existing_entity_id := null;
    select t.id, t.entity_id, p.licensor_id, p.status::text, p.code
      into v_existing_ref_id, v_existing_entity_id, v_existing_lic_id, v_existing_status, v_existing_code
      from core.taxonomy_source_ref t
      left join core.property p on p.id = t.entity_id
     where t.source_system = r.submission_source
       and t.source_table = r.source_table
       and t.source_id = v_source_id;

    if v_existing_ref_id is null then
      insert into core.taxonomy_source_ref (
        entity_schema, entity_table, entity_id,
        source_system, source_table, source_id,
        source_code, source_name, confidence, raw
      )
      values (
        'core', 'property', v_prop_id,
        r.submission_source, r.source_table, v_source_id,
        null, v_label, 'verified',
        jsonb_build_object(
          'authorising_issue', 2541,
          'origin', r.origin,
          'owner_instruction_date', '2026-11-29'
        )
      );
    elsif v_existing_entity_id <> v_prop_id
          and v_existing_lic_id = v_lic_id
          and (v_existing_status <> 'active' or v_existing_code is null) then
      update core.taxonomy_source_ref
         set entity_id = v_prop_id,
             source_name = v_label,
             missing_since = null,
             last_seen_at = now()
       where id = v_existing_ref_id;

      if r.submission_source = 'disney_opa' then
        update plm.source_resolution
           set core_property_id = v_prop_id,
               resolved_at = now(),
               resolved_by = v_actor,
               resolution_reason = v_reason
         where source_system = 'disney_opa'
           and entity_kind = 'property'
           and source_id = v_source_id
           and core_property_id = v_existing_entity_id;
      end if;
    end if;

    -- Record reviewed MG06 mapping provenance.
    v_map_table := case
      when r.origin = 'oct15_workbook' then 'mg06-to-submissions-mapping-20261015'
      else 'mg06-exact-submission-match-20261129'
    end;
    v_map_source_id := r.lic_code || '/' || r.mg06_code;

    v_existing_ref_id := null;
    v_existing_entity_id := null;
    select t.id, t.entity_id, p.licensor_id
      into v_existing_ref_id, v_existing_entity_id, v_existing_lic_id
      from core.taxonomy_source_ref t
      left join core.property p on p.id = t.entity_id
     where t.source_system = 'licensing_mg06_submission_mapping'
       and t.source_table = v_map_table
       and t.source_id = v_map_source_id;

    if v_existing_ref_id is null then
      insert into core.taxonomy_source_ref (
        entity_schema, entity_table, entity_id,
        source_system, source_table, source_id,
        source_code, source_name, confidence, raw
      )
      values (
        'core', 'property', v_prop_id,
        'licensing_mg06_submission_mapping', v_map_table, v_map_source_id,
        r.mg06_code, v_label, 'verified',
        jsonb_build_object(
          'authorising_issue', 2541,
          'submission_source', r.submission_source,
          'submission_source_id', v_source_id
        )
      );
    elsif v_existing_entity_id <> v_prop_id and v_existing_lic_id = v_lic_id then
      update core.taxonomy_source_ref
         set entity_id = v_prop_id,
             source_name = v_label,
             missing_since = null,
             last_seen_at = now()
       where id = v_existing_ref_id;
    end if;

    -- Populate direct submission link columns on active MG06 row (trigger fills submission_property_name).
    -- Clear any uncoded/inactive duplicate row holding the same (submission_source, submission_property_id) first.
    update core.property dup
       set submission_source = null,
           submission_property_id = null
     where dup.submission_source = r.submission_source
       and dup.submission_property_id = v_source_id
       and dup.id <> v_prop_id
       and dup.licensor_id = v_lic_id
       and (dup.status <> 'active' or dup.code is null);

    update core.property p
       set submission_source = r.submission_source,
           submission_property_id = v_source_id
     where p.id = v_prop_id
       and (p.submission_source is distinct from r.submission_source
            or p.submission_property_id is distinct from v_source_id)
       and not exists (
         select 1
           from core.property o
          where o.submission_source = r.submission_source
            and o.submission_property_id = v_source_id
            and o.id <> v_prop_id
       );
  end loop;

  -- Part B: backfill direct submission_source / submission_property_id on already-linked active MG06 rows.
  for r in
    select p.id as prop_id,
           t.source_system as submission_source,
           t.source_id as sub_id
      from core.property p
      join core.taxonomy_source_ref t
        on t.entity_table = 'property'
       and t.entity_id = p.id
       and t.missing_since is null
       and t.source_system in ('disney_opa', 'paramount_trackerplus', 'warner_product_catalogue')
     where p.status = 'active'
       and p.code is not null
       and p.submission_property_id is null
     order by p.id, t.source_system
  loop
    update core.property dup
       set submission_source = null,
           submission_property_id = null
     where dup.submission_source = r.submission_source
       and dup.submission_property_id = r.sub_id
       and dup.id <> r.prop_id
       and dup.licensor_id = (select licensor_id from core.property where id = r.prop_id)
       and (dup.status <> 'active' or dup.code is null);

    update core.property p
       set submission_source = r.submission_source,
           submission_property_id = r.sub_id
     where p.id = r.prop_id
       and p.submission_property_id is null
       and core.submission_property_label(r.submission_source, r.sub_id) is not null
       and not exists (
         select 1
           from core.property o
          where o.submission_source = r.submission_source
            and o.submission_property_id = r.sub_id
            and o.id <> r.prop_id
       );
  end loop;

  -- Post-condition: verify every matched pair in this database populated submission_property_id & name.
  select count(*)
    into v_missing_count
    from (values
      ('122a01c7-010f-4eac-bc5c-1e70a451b8ae'::uuid, 'CC', 'CCC', 'coca_cola_brandcomply', 'plm.coke_vocabulary_value', 'exact-label-sha256:9973fc7a69c59d31246f0166fb40c30f22ccdc7b4bd359f5a09161c317c93301', 'direct', 'oct15_workbook'),
      ('c8ee8ddc-25c2-4835-a3dd-fc5fac4c962b'::uuid, 'CC', 'CCZ', 'coca_cola_brandcomply', 'plm.coke_vocabulary_value', 'exact-label-sha256:cb38592213d6987715d3e6e7fcb4338ba095d1ccd72ff351b2e20b0d7473e014', 'direct', 'oct15_workbook'),
      ('f8d43f7d-3e49-402e-8fa4-09638bd56c69'::uuid, 'CC', 'CDC', 'coca_cola_brandcomply', 'plm.coke_vocabulary_value', 'exact-label-sha256:152125ebefd425f7e6157e0fa1ac221a496597aa2c419a7167153a4cd95a17fb', 'direct', 'oct15_workbook'),
      ('4ef79bdc-7766-4d12-9c4b-3a2ac45f1b4a'::uuid, 'CC', 'CKC', 'coca_cola_brandcomply', 'plm.coke_vocabulary_value', 'exact-label-sha256:84e299e99dd60eba2a5e4c8445212cc3c71ca73e3626d960d4b9444f98ea2710', 'direct', 'oct15_workbook'),
      ('9d8aae5e-7603-4360-9fed-9e2746ec271c'::uuid, 'DY', 'BU', 'disney_opa', 'plm.opa_property', '176', 'direct', 'oct15_workbook'),
      ('048df4ac-fc96-4fe3-974a-46efa6f19793'::uuid, 'DY', 'DY', 'disney_opa', 'plm.opa_property', '38', 'direct', 'oct15_workbook'),
      ('2baa138b-bd0f-411a-88ae-f0e7653366d3'::uuid, 'DY', 'F2', 'disney_opa', 'plm.opa_property', '1159075393', 'direct', 'oct15_workbook'),
      ('07cf2941-abf3-4394-a7cb-c804c524b9e1'::uuid, 'DY', 'HM', 'disney_opa', 'plm.opa_property', '397', 'direct', 'oct15_workbook'),
      ('2a83c3d9-794d-41cc-8467-f53a27ddb625'::uuid, 'DY', 'LS', 'disney_opa', 'plm.opa_property', '137', 'direct', 'oct15_workbook'),
      ('46be5003-d83b-4bec-9143-ee9632f1b688'::uuid, 'DY', 'LSL', 'disney_opa', 'plm.opa_property', '1159151809', 'direct', 'oct15_workbook'),
      ('c2add690-3f96-4649-adea-556f19f0a8df'::uuid, 'DY', 'MS', 'disney_opa', 'plm.opa_property', '180', 'direct', 'oct15_workbook'),
      ('d794c6fb-9227-47fc-90ef-55d7569ef495'::uuid, 'DY', 'NG', 'disney_opa', 'plm.opa_property', '1159074933', 'direct', 'oct15_workbook'),
      ('213ed67d-438f-4f5f-bb24-44f79b770704'::uuid, 'DY', 'PN', 'disney_opa', 'plm.opa_property', '52', 'direct', 'oct15_workbook'),
      ('b6c39c03-6f34-43f3-b84e-87aba615ac45'::uuid, 'DY', 'PX', 'disney_opa', 'plm.opa_property', '944', 'direct', 'oct15_workbook'),
      ('ac30920a-ed79-4f75-8dfa-7fd206dff05b'::uuid, 'DY', 'UP', 'disney_opa', 'plm.opa_property', '499', 'direct', 'oct15_workbook'),
      ('2be6ea98-3bb8-452a-bcc6-30d51b8beea8'::uuid, 'MV', 'AV', 'disney_opa', 'plm.opa_property', '709', 'direct', 'oct15_workbook'),
      ('ceeec50b-3b5a-4ea4-9f0f-81640908f939'::uuid, 'MV', 'CM', 'disney_opa', 'plm.opa_property', '1071', 'direct', 'oct15_workbook'),
      ('a5e1bf0e-637a-4dfa-b876-736fa6c160a9'::uuid, 'MV', 'DP', 'disney_opa', 'plm.opa_property', '1108', 'direct', 'oct15_workbook'),
      ('aed914ed-2d23-496b-88e7-97e7202d5e82'::uuid, 'MV', 'FFF', 'disney_opa', 'plm.opa_property', '1159142150', 'direct', 'oct15_workbook'),
      ('324c7dff-f984-495b-8c48-500a024757b2'::uuid, 'MV', 'GM', 'disney_opa', 'plm.opa_property', '1094', 'direct', 'oct15_workbook'),
      ('bafff40f-dfaa-43de-a5d9-8a002cf89464'::uuid, 'MV', 'MG', 'disney_opa', 'plm.opa_property', '629', 'direct', 'oct15_workbook'),
      ('ba64e119-517e-41c2-9679-650e62ca4287'::uuid, 'MV', 'MV', 'disney_opa', 'plm.opa_property', '634', 'direct', 'oct15_workbook'),
      ('7d31f38b-f65a-4558-b225-4cf2fe6219d2'::uuid, 'MV', 'PU', 'disney_opa', 'plm.opa_property', '1111', 'direct', 'oct15_workbook'),
      ('9a46a47f-8223-44d9-bcd3-e5cb67858af4'::uuid, 'MV', 'SX', 'disney_opa', 'plm.opa_property', '1159114229', 'direct', 'oct15_workbook'),
      ('980f2116-9f7c-4196-abe7-47bd6d607bf7'::uuid, 'NB', '55', 'nbcu_caf', 'plm.caf_submission_choice', '7206', 'direct', 'oct15_workbook'),
      ('8140b36b-82d2-4289-b56f-d2cdfbcd1905'::uuid, 'NB', 'BK', 'nbcu_caf', 'plm.caf_submission_choice', '1527', 'direct', 'oct15_workbook'),
      ('9db1ae70-8bdb-40a3-a8a8-66e54b1edced'::uuid, 'NB', 'BTF', 'nbcu_caf', 'plm.caf_submission_choice', '3463', 'direct', 'oct15_workbook'),
      ('9e7ff2c4-4986-48ac-a68c-05bb5f6a647b'::uuid, 'NB', 'CE', 'nbcu_caf', 'plm.caf_submission_choice', '1055', 'direct', 'oct15_workbook'),
      ('6bb79348-9704-4fba-94e5-48bdef01c3ad'::uuid, 'NB', 'CG', 'nbcu_caf', 'plm.caf_submission_choice', '1752', 'direct', 'oct15_workbook'),
      ('41fef4a7-4cd8-43ab-949f-fb19747fd328'::uuid, 'NB', 'CK', 'nbcu_caf', 'plm.caf_submission_choice', '3464', 'direct', 'oct15_workbook'),
      ('3cd6ee16-8828-49aa-ab13-ca926d156d5c'::uuid, 'NB', 'DZ', 'nbcu_caf', 'plm.caf_submission_choice', '1553', 'direct', 'oct15_workbook'),
      ('bb6b117f-dbf7-4261-9680-84bff7e214bc'::uuid, 'NB', 'ET', 'nbcu_caf', 'plm.caf_submission_choice', '1211', 'direct', 'oct15_workbook'),
      ('a28c4295-29dd-4728-be2c-50a39a0eadfb'::uuid, 'NB', 'FC', 'nbcu_caf', 'plm.caf_submission_choice', '2084', 'direct', 'oct15_workbook'),
      ('f98b536b-8227-4c40-96eb-20be20019221'::uuid, 'NB', 'FD', 'nbcu_caf', 'plm.caf_submission_choice', '1216', 'direct', 'oct15_workbook'),
      ('cc45c29a-9e47-42cf-b0ba-91dbe37bd24d'::uuid, 'NB', 'FF', 'nbcu_caf', 'plm.caf_submission_choice', '1345', 'direct', 'oct15_workbook'),
      ('b62f91c3-d0fb-43f6-97a1-49a41519bb82'::uuid, 'NB', 'FX', 'nbcu_caf', 'plm.caf_submission_choice', '5184', 'direct', 'oct15_workbook'),
      ('1619b3fc-b831-4ec4-86bf-456d6213132d'::uuid, 'NB', 'G5', 'nbcu_caf', 'plm.caf_submission_choice', '3753', 'direct', 'exact_submission_name'),
      ('79dd7c7b-f654-47f4-8319-8d1d5a594020'::uuid, 'NB', 'GB', 'nbcu_caf', 'plm.caf_submission_choice', '3768', 'direct', 'oct15_workbook'),
      ('dabdc9d7-1556-4d96-abbd-7c6036bc8f2a'::uuid, 'NB', 'GD', 'nbcu_caf', 'plm.caf_submission_choice', '4818', 'direct', 'oct15_workbook'),
      ('dc0c8af7-53cd-4d74-b4a4-6aed3ee80cfc'::uuid, 'NB', 'GDL', 'nbcu_caf', 'plm.caf_submission_choice', '7006', 'direct', 'oct15_workbook'),
      ('7164dc50-4c3a-42a1-90a1-9f9af1e8c0de'::uuid, 'NB', 'HB', 'nbcu_caf', 'plm.caf_submission_choice', '2115', 'direct', 'oct15_workbook'),
      ('b5592e78-7782-41b5-8298-8ec5a93059a7'::uuid, 'NB', 'HD', 'nbcu_caf', 'plm.caf_submission_choice', '3422', 'direct', 'oct15_workbook'),
      ('3c45b8c1-fa01-4da2-a66f-8bb28b80bd09'::uuid, 'NB', 'HDL', 'nbcu_caf', 'plm.caf_submission_choice', '6607', 'direct', 'oct15_workbook'),
      ('9359cb30-a6b7-47ce-8915-7ada4cc8ad21'::uuid, 'NB', 'HG', 'nbcu_caf', 'plm.caf_submission_choice', '1251', 'direct', 'oct15_workbook'),
      ('3d6fe703-af55-4ef8-8739-1bb940850853'::uuid, 'NB', 'HH', 'nbcu_caf', 'plm.caf_submission_choice', '2240', 'direct', 'oct15_workbook'),
      ('132676c7-6d22-4f76-a8cb-be1928e43979'::uuid, 'NB', 'HN', 'nbcu_caf', 'plm.caf_submission_choice', '1829', 'direct', 'oct15_workbook'),
      ('6988a57b-bd47-486f-996c-6831e93598d6'::uuid, 'NB', 'JD', 'nbcu_caf', 'plm.caf_submission_choice', '1837', 'direct', 'exact_submission_name'),
      ('d99503fb-53e7-4d2c-8866-13d5be94bd56'::uuid, 'NB', 'JR', 'nbcu_caf', 'plm.caf_submission_choice', '3460', 'direct', 'oct15_workbook'),
      ('8f723630-2d55-4a46-a9bd-abaa91d70d40'::uuid, 'NB', 'JW', 'nbcu_caf', 'plm.caf_submission_choice', '1217', 'direct', 'oct15_workbook'),
      ('5419699d-6dcf-4ed2-b1df-cf2f68591836'::uuid, 'NB', 'KP', 'nbcu_caf', 'plm.caf_submission_choice', '3469', 'direct', 'oct15_workbook'),
      ('eb50f543-5d10-4cc5-bb7e-824b8ad212b5'::uuid, 'NB', 'MN', 'nbcu_caf', 'plm.caf_submission_choice', '2576', 'direct', 'oct15_workbook'),
      ('b07cda08-51e3-4a9a-bd78-80306f4fb093'::uuid, 'NB', 'MY', 'nbcu_caf', 'plm.caf_submission_choice', '1312', 'direct', 'exact_submission_name'),
      ('f77381a2-41db-4c21-a4a3-e588e982010c'::uuid, 'NB', 'MYF', 'nbcu_caf', 'plm.caf_submission_choice', '3465', 'direct', 'exact_submission_name'),
      ('923af469-f81f-48ec-ae6c-d0c18bf85414'::uuid, 'NB', 'SF', 'nbcu_caf', 'plm.caf_submission_choice', '1088', 'direct', 'oct15_workbook'),
      ('7865b410-afb6-4307-9560-4dfa2e5c3165'::uuid, 'NB', 'SH', 'nbcu_caf', 'plm.caf_submission_choice', '3475', 'direct', 'oct15_workbook'),
      ('4529860c-f033-417a-b230-86b25db19d27'::uuid, 'NB', 'SZ', 'nbcu_caf', 'plm.caf_submission_choice', '3647', 'direct', 'oct15_workbook'),
      ('64660cdc-0134-48a0-bd28-d325572e7ea1'::uuid, 'NB', 'TR', 'nbcu_caf', 'plm.caf_submission_choice', '4090', 'direct', 'oct15_workbook'),
      ('6198a8d7-e000-4025-a042-d42481af6756'::uuid, 'NB', 'W1', 'nbcu_caf', 'plm.caf_submission_choice', '5128', 'direct', 'oct15_workbook'),
      ('9c8f531f-32ab-4e23-a701-8ee73d92cef0'::uuid, 'NB', 'W2', 'nbcu_caf', 'plm.caf_submission_choice', '6367', 'direct', 'oct15_workbook'),
      ('89a72f5f-798b-4902-9aab-4f01204720aa'::uuid, 'NB', 'WA', 'nbcu_caf', 'plm.caf_submission_choice', '3799', 'direct', 'oct15_workbook'),
      ('bb313a7c-9cad-42fd-b6f5-5ce3b1f1f231'::uuid, 'PN', 'CBR', 'peanuts_submissions', 'plm.peanuts_submission_property_option', '830289a7f240add97d0d8be4436c14851eb1a27463b99d1e027a6fff6d573c77', 'sha256', 'exact_submission_name'),
      ('4a9b6b9b-7f12-45fa-b901-5cc274a6e4b0'::uuid, 'PN', 'UT', 'peanuts_submissions', 'plm.peanuts_submission_property_option', '00c8d1e2ced84533bbb82b931e2cfd0864dda099d2601b9ac74bb9e5327144ae', 'sha256', 'oct15_workbook'),
      ('30414503-8d60-4bd9-bf40-80378d2f518d'::uuid, 'SE', 'GA', 'sega_submissions', 'plm.sega_submission_property', '141', 'direct', 'oct15_workbook'),
      ('35cc5a57-b5e6-4c98-8a66-f2785fb68dce'::uuid, 'SE', 'SC', 'sega_submissions', 'plm.sega_submission_property', '126', 'direct', 'oct15_workbook'),
      ('b2d6def6-62bf-4303-9f94-220e03c3071b'::uuid, 'SE', 'SR', 'sega_submissions', 'plm.sega_submission_property', '127', 'direct', 'oct15_workbook'),
      ('6467088e-535e-4356-af94-a5e942f8063e'::uuid, 'SM', 'ES', 'sesame_submissions', 'plm.sesame_submission_property_option', '6f101119-6043-45b2-be4c-f4d42e65022c', 'direct', 'oct15_workbook'),
      ('c3110bab-f308-43b5-bcd2-025fe978650a'::uuid, 'SS', 'SSH', 'wildbrain_submissions', 'plm.wildbrain_submission_property_option', 'e608bfe3-a3e2-439a-899d-dc88a59e9b58', 'direct', 'oct15_workbook'),
      ('91806e1c-ea24-4a90-a037-cc3a4b990189'::uuid, 'VM', 'NT', 'paramount_trackerplus', 'plm.pmt_trackerplus_submission_property', 'b0e25444e346e2a0d69c32cf74bd9745f8848fc29164a87bf7dda03fb58b7147', 'direct', 'oct15_workbook'),
      ('0c1fc67f-9e9c-4811-8d4c-5e5a0abda596'::uuid, 'WB', 'ADT', 'warner_product_catalogue', 'plm.wb_property', 'e6ca2efa-4086-43c7-9885-fe092cdb8523', 'direct', 'oct15_workbook'),
      ('7536e022-4b0c-4975-9ceb-203e4ac428e6'::uuid, 'WB', 'AQ', 'warner_product_catalogue', 'plm.wb_property', '75d12b11-29d8-4387-9342-f6276a4386d4', 'direct', 'oct15_workbook'),
      ('3083bfc5-3c2c-463b-b91c-ee95e3fa415c'::uuid, 'WB', 'BA', 'warner_product_catalogue', 'plm.wb_property', '582035ee-5850-4df7-aa59-1f858212f025', 'direct', 'oct15_workbook'),
      ('fe333f34-e6e9-4b13-af25-358a1d7f7d27'::uuid, 'WB', 'BC', 'warner_product_catalogue', 'plm.wb_property', '39b04e21-452f-4e5f-838a-7a9b2ce9935f', 'direct', 'exact_submission_name'),
      ('4e41dcdf-a2cb-4ddd-ad03-f447ab73615a'::uuid, 'WB', 'BJ', 'warner_product_catalogue', 'plm.wb_property', 'df1d2e6a-1d20-49e9-b6b9-26d7c0fd9a5d', 'direct', 'oct15_workbook'),
      ('3559b3bc-6081-453a-b7de-abccd75e744e'::uuid, 'WB', 'BM', 'warner_product_catalogue', 'plm.wb_property', 'd34589c0-3a64-4f1a-9937-a79a1490e7d4', 'direct', 'oct15_workbook'),
      ('f3633fcf-6356-481f-892c-7cbd71986c05'::uuid, 'WB', 'BV', 'warner_product_catalogue', 'plm.wb_property', 'a1874fa3-57f5-43be-8c50-ee099738c488', 'direct', 'exact_submission_name'),
      ('3f0cef0d-488b-4cc3-ab72-0cf273b2c1c8'::uuid, 'WB', 'C1', 'warner_product_catalogue', 'plm.wb_property', '3a8f262d-2865-40f8-8607-71a2e07716c6', 'direct', 'oct15_workbook'),
      ('773831f5-6395-4734-9633-69a1fb300725'::uuid, 'WB', 'C3', 'warner_product_catalogue', 'plm.wb_property', '79c6d511-c7e4-4f32-9958-c9e05b933b82', 'direct', 'oct15_workbook'),
      ('dc025c07-afd4-44b3-b810-9cc35b1fc280'::uuid, 'WB', 'C6', 'warner_product_catalogue', 'plm.wb_property', '5920496d-31d2-4487-a584-7ecb941aee91', 'direct', 'oct15_workbook'),
      ('01e61839-32ad-4eaf-b9e4-14b97cbd86b1'::uuid, 'WB', 'CD', 'warner_product_catalogue', 'plm.wb_property', 'd6b6656e-8f28-4431-a955-d74762ee1105', 'direct', 'oct15_workbook'),
      ('1c75f413-582a-4ea0-87a1-3f5f3027c1ac'::uuid, 'WB', 'CS', 'warner_product_catalogue', 'plm.wb_property', '62381740-679e-4f18-8dda-d37123ac794e', 'direct', 'oct15_workbook'),
      ('a265ad05-0b9e-4cc7-8cb4-1b5e8f7c5ed1'::uuid, 'WB', 'DH', 'warner_product_catalogue', 'plm.wb_property', '65efa063-7947-422b-9d68-6cc8bd983bcc', 'direct', 'oct15_workbook'),
      ('4250d524-16a2-4037-99c9-c7a64cd84d23'::uuid, 'WB', 'DK1', 'warner_product_catalogue', 'plm.wb_property', 'b87f25be-728f-4c44-9142-a0830a1526c1', 'direct', 'exact_submission_name'),
      ('9e357291-72e3-4431-b3f6-836241a1ff62'::uuid, 'WB', 'DK2', 'warner_product_catalogue', 'plm.wb_property', 'e905b4c6-6937-417b-916b-b422f4ee5fb4', 'direct', 'exact_submission_name'),
      ('0d390b7e-9fdb-4386-8a1b-b5e68ca37ff7'::uuid, 'WB', 'EF', 'warner_product_catalogue', 'plm.wb_property', 'd9ce0e26-f9c8-4919-a190-876124d654c6', 'direct', 'oct15_workbook'),
      ('09ea2689-40d5-4a5b-90ee-4b44c5453f69'::uuid, 'WB', 'FJ', 'warner_product_catalogue', 'plm.wb_property', '47b51c4c-7932-49fb-9841-3688ec1c1750', 'direct', 'oct15_workbook'),
      ('81d51de1-6ad8-45f2-889f-6b27a10faece'::uuid, 'WB', 'FM', 'warner_product_catalogue', 'plm.wb_property', 'a81bbbdb-4c1d-407c-af82-0f8486196d0f', 'direct', 'oct15_workbook'),
      ('95c1c2a5-da7b-4e69-b275-bc57e0298396'::uuid, 'WB', 'FN', 'warner_product_catalogue', 'plm.wb_property', '1f8bfaa9-24bc-4234-9340-df435aed6759', 'direct', 'oct15_workbook'),
      ('51c0a7eb-64ab-498a-90d0-6d620dbce0c3'::uuid, 'WB', 'FS', 'warner_product_catalogue', 'plm.wb_property', 'a96c2415-05f6-43be-96d1-a2a723d69596', 'direct', 'oct15_workbook'),
      ('3577f4c0-e900-45e8-aecc-89d4eac0bd6f'::uuid, 'WB', 'FT', 'warner_product_catalogue', 'plm.wb_property', 'cd620d1a-57a0-43c5-961d-a267017b0e45', 'direct', 'oct15_workbook'),
      ('2c84cfcb-a66b-4ccf-b2db-c59f202b1084'::uuid, 'WB', 'G0', 'warner_product_catalogue', 'plm.wb_property', 'cc4322bf-7c55-4d48-ae4e-237bd762b9a5', 'direct', 'exact_submission_name'),
      ('c8d1dd59-7c9a-4a58-ac46-63789df04286'::uuid, 'WB', 'GGS', 'warner_product_catalogue', 'plm.wb_property', 'da499469-a4d3-42a7-9916-77a9bb6f06bd', 'direct', 'oct15_workbook'),
      ('05017d26-20b7-445b-b747-4233599479c8'::uuid, 'WB', 'GN', 'warner_product_catalogue', 'plm.wb_property', 'ac2ac2e8-f392-4d8e-a085-d58e6d8d415e', 'direct', 'oct15_workbook'),
      ('cb0e8c79-3642-4c2a-8f3f-90514ef596b2'::uuid, 'WB', 'GN1', 'warner_product_catalogue', 'plm.wb_property', '5727fc93-bdf9-4a99-a776-0a1b05129422', 'direct', 'exact_submission_name'),
      ('6055985e-85fc-4417-af89-eeda96036e47'::uuid, 'WB', 'GN2', 'warner_product_catalogue', 'plm.wb_property', '8f237a4f-1db7-45c1-9d66-269c3a5f5d70', 'direct', 'exact_submission_name'),
      ('6894b647-b4b0-45b3-8f5f-8490044c9221'::uuid, 'WB', 'GS', 'warner_product_catalogue', 'plm.wb_property', '80c13597-3a4e-40c3-a3f0-6383c0e2103d', 'direct', 'oct15_workbook'),
      ('be51fe30-87a9-409e-bf62-43d5c18e039f'::uuid, 'WB', 'GT', 'warner_product_catalogue', 'plm.wb_property', '90b93c4e-93c7-46ab-a127-99cf146f87ab', 'direct', 'oct15_workbook'),
      ('11fbb138-f95b-4dfb-a219-7d8fde689c3a'::uuid, 'WB', 'H1', 'warner_product_catalogue', 'plm.wb_property', 'fec78022-d386-4129-b817-205c57e20fdf', 'direct', 'exact_submission_name'),
      ('921fe41b-2550-46d4-8480-a80a109a6fdc'::uuid, 'WB', 'H2', 'warner_product_catalogue', 'plm.wb_property', 'eedf2e9e-3557-43a8-b7fd-7b9eade2f724', 'direct', 'exact_submission_name'),
      ('5c3926e5-2287-4ee1-9c7e-37bcf4cdd4b1'::uuid, 'WB', 'H3', 'warner_product_catalogue', 'plm.wb_property', 'c9cd6357-afc8-4ae0-9046-75eccf5625a5', 'direct', 'exact_submission_name'),
      ('af2690d5-9cbc-4fc0-9c14-3361c2ad35f6'::uuid, 'WB', 'H4', 'warner_product_catalogue', 'plm.wb_property', 'b27e1d9e-6c78-48f2-aaea-17db29521142', 'direct', 'exact_submission_name'),
      ('789d452a-c928-4930-81fd-34806051de39'::uuid, 'WB', 'H5', 'warner_product_catalogue', 'plm.wb_property', '9aa62e28-ef77-4812-ae03-c3e07d9e502c', 'direct', 'exact_submission_name'),
      ('88bbf618-68aa-4442-a0f1-ce04932a6dbd'::uuid, 'WB', 'H6', 'warner_product_catalogue', 'plm.wb_property', 'ff5dc36a-031f-48e6-ac57-9bcf06608b4c', 'direct', 'exact_submission_name'),
      ('8ae9acd3-fdfb-4935-981f-90c91f13fb43'::uuid, 'WB', 'H7', 'warner_product_catalogue', 'plm.wb_property', '4b2fecfa-9a92-4b0b-83d4-99789d6bcdc9', 'direct', 'exact_submission_name'),
      ('462b92c4-070f-4cd5-9f44-9cbd3e5fb27e'::uuid, 'WB', 'H8', 'warner_product_catalogue', 'plm.wb_property', '4f9ff209-95f6-494b-a646-ee75b8829d80', 'direct', 'exact_submission_name'),
      ('41d6ce7c-f996-4d24-ba8c-a4b96d0ba010'::uuid, 'WB', 'H9', 'warner_product_catalogue', 'plm.wb_property', 'a062d1fb-3e76-499c-9c2a-4f32d1dbc4d0', 'direct', 'exact_submission_name'),
      ('891c552f-0875-4a90-9b3b-7543331f6f7c'::uuid, 'WB', 'JG', 'warner_product_catalogue', 'plm.wb_property', 'acead133-c8da-4d20-8762-f7b0ee5a9b2f', 'direct', 'oct15_workbook'),
      ('e2d05ba9-0c5e-47e1-a22b-5acf17f51683'::uuid, 'WB', 'L1', 'warner_product_catalogue', 'plm.wb_property', 'f9958913-3e87-427c-9676-6e907725f9bc', 'direct', 'exact_submission_name'),
      ('c648a082-f22e-48e3-a0a7-3fbf37a08d4a'::uuid, 'WB', 'L2', 'warner_product_catalogue', 'plm.wb_property', 'd4baea62-d098-4319-9878-d34130d93af4', 'direct', 'exact_submission_name'),
      ('ef57a210-8b28-4d65-becb-2bb625416aa2'::uuid, 'WB', 'LB', 'warner_product_catalogue', 'plm.wb_property', 'cc51835c-d14c-4193-a32c-059a3cb1ab02', 'direct', 'exact_submission_name'),
      ('abf71e62-7598-4b34-b07f-364eea7cac07'::uuid, 'WB', 'LR', 'warner_product_catalogue', 'plm.wb_property', '37f3b962-aa5d-40d5-b6fd-5471875e64ce', 'direct', 'oct15_workbook'),
      ('b2bf31a7-f69a-46c8-8819-eda0605dc07a'::uuid, 'WB', 'LT', 'warner_product_catalogue', 'plm.wb_property', '4e9997e0-0951-409d-81a8-24acf671d7d7', 'direct', 'oct15_workbook'),
      ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, 'WB', 'MB', 'warner_product_catalogue', 'plm.wb_property', 'e620b231-1d1c-4196-b0d1-47d51c013be4', 'direct', 'oct15_workbook'),
      ('22bb7058-20ff-481e-8374-83534a42289a'::uuid, 'WB', 'N2', 'warner_product_catalogue', 'plm.wb_property', 'c9fa32d1-03cd-4998-ab93-b0d76d1a3974', 'direct', 'exact_submission_name'),
      ('46a2193f-c29a-424e-813a-8e173f38cb27'::uuid, 'WB', 'N3', 'warner_product_catalogue', 'plm.wb_property', 'bc4be871-167e-4e2d-adf9-8e848b8f1111', 'direct', 'oct15_workbook'),
      ('3e4d0960-fbb8-4e20-add8-88cebf8d4af5'::uuid, 'WB', 'N8', 'warner_product_catalogue', 'plm.wb_property', 'f6d0612b-f351-40c7-9dff-cf09ab73c381', 'direct', 'oct15_workbook'),
      ('82f92fab-9620-478e-b33a-83db2a95c9b5'::uuid, 'WB', 'NE', 'warner_product_catalogue', 'plm.wb_property', 'f40337ea-c052-4185-96a7-29e1d6f0ac2c', 'direct', 'oct15_workbook'),
      ('7bdd3e50-e0bb-470e-9479-28f2ace5fe88'::uuid, 'WB', 'OGW', 'warner_product_catalogue', 'plm.wb_property', '5c56e057-3c94-4fdb-9bc4-8203eed27ce2', 'direct', 'oct15_workbook'),
      ('89fae816-2cd6-462f-ab11-c3853ec141fb'::uuid, 'WB', 'PW', 'warner_product_catalogue', 'plm.wb_property', '1775f9b3-94c0-4013-a7bc-7cfce115ed09', 'direct', 'oct15_workbook'),
      ('789246d1-d721-40fb-97b6-ecfc73c3e2a3'::uuid, 'WB', 'RK', 'warner_product_catalogue', 'plm.wb_property', 'ff8802e7-88b4-4719-b1a7-255e87aa643f', 'direct', 'oct15_workbook'),
      ('9e37d341-ecaf-42ae-b990-788d8c02e72e'::uuid, 'WB', 'RS', 'warner_product_catalogue', 'plm.wb_property', 'd28daf47-ff35-4d5a-84fe-232c9b141ba3', 'direct', 'oct15_workbook'),
      ('72e026f2-e0ca-4fe8-b96d-4090519e47c6'::uuid, 'WB', 'SFS', 'warner_product_catalogue', 'plm.wb_property', 'dea50cdb-27d0-4083-a51b-bd1cf906365c', 'direct', 'oct15_workbook'),
      ('a2fd8bd6-2db3-4648-ba6d-03b26c951904'::uuid, 'WB', 'SG', 'warner_product_catalogue', 'plm.wb_property', '92aaa08b-377a-4ff0-853b-fe95e2f4ddde', 'direct', 'oct15_workbook'),
      ('0e91fc60-b4a5-4d27-aed7-1c65aaa075f8'::uuid, 'WB', 'SGT', 'warner_product_catalogue', 'plm.wb_property', '32abfd9e-09cc-4261-a96f-b905be158fd3', 'direct', 'exact_submission_name'),
      ('8218937e-1417-4416-9e3f-8987f04f09b9'::uuid, 'WB', 'SM', 'warner_product_catalogue', 'plm.wb_property', '8bc77ac3-ffe7-4884-984e-7becf71a4775', 'direct', 'oct15_workbook'),
      ('9981838d-f7b5-491a-bf4b-7b994ba3ef41'::uuid, 'WB', 'SN', 'warner_product_catalogue', 'plm.wb_property', 'a2770883-f58b-4735-a41e-b816ad17b914', 'direct', 'oct15_workbook'),
      ('8e23f07e-2e09-4303-b451-8326654a3224'::uuid, 'WB', 'T0', 'warner_product_catalogue', 'plm.wb_property', '415c6fe7-e5a7-4505-a1e8-e2b91abb423c', 'direct', 'oct15_workbook'),
      ('99e3b4f5-f7ec-4d7a-b56a-9b71b374b61c'::uuid, 'WB', 'TB', 'warner_product_catalogue', 'plm.wb_property', 'e79d02f4-8698-4f81-b49c-3b3ba732bbb7', 'direct', 'oct15_workbook'),
      ('158e853d-81e3-4061-a72b-5f885e278163'::uuid, 'WB', 'TJ', 'warner_product_catalogue', 'plm.wb_property', '7ad5ffb3-acb6-4cec-a8c2-e02b651c40b8', 'direct', 'oct15_workbook'),
      ('6035073f-3993-45b1-baa9-594db3b634da'::uuid, 'WB', 'TL', 'warner_product_catalogue', 'plm.wb_property', 'e38f70b8-0226-4ae4-81d2-7ea11f5e74de', 'direct', 'oct15_workbook'),
      ('7461672c-05ff-4291-8eed-2a06d8be38eb'::uuid, 'WB', 'WD', 'warner_product_catalogue', 'plm.wb_property', 'dfd25b62-95d4-48e8-bfe0-b9adcb74501a', 'direct', 'oct15_workbook'),
      ('387bd16b-3cfe-4aec-b2d6-0550e7a3a54c'::uuid, 'WB', 'WT', 'warner_product_catalogue', 'plm.wb_property', '0d6d83de-3d34-4971-bd0e-2ad8f6b0052c', 'direct', 'oct15_workbook'),
      ('5a4a88ac-5064-4b36-863f-666c56849ead'::uuid, 'WB', 'WW', 'warner_product_catalogue', 'plm.wb_property', '243bca35-e435-4a7d-b18f-7e54f9d56c6d', 'direct', 'oct15_workbook'),
      ('1ed0a814-bc1e-4874-9850-9d6dcf297ad6'::uuid, 'WB', 'WZ', 'warner_product_catalogue', 'plm.wb_property', '99afa4da-ee2f-49b0-bb0a-9c0b88b70d5e', 'direct', 'oct15_workbook'),
      ('d4b67e8e-4376-4dc7-ad97-0336d0b1a609'::uuid, 'WB', 'XP', 'warner_product_catalogue', 'plm.wb_property', '74047c90-9b91-4502-b175-70bbdd30f472', 'direct', 'oct15_workbook'),
      ('b25b7831-0bff-47b4-b827-af1b596de623'::uuid, 'WW', 'WNX', 'wwe_submissions', 'plm.wwe_property', '9000001-0', 'direct', 'oct15_workbook')
    ) as t(prop_id, lic_code, mg06_code, submission_source, source_table, opaque_key, key_mode, origin)
    join core.property p on p.id = t.prop_id and p.status = 'active' and p.code = t.mg06_code
    where core.submission_property_label(t.submission_source,
            case
              when t.key_mode = 'sha256' then (
                select po.option_key
                  from plm.peanuts_submission_property_option po
                 where encode(extensions.digest(po.option_key, 'sha256'), 'hex') = t.opaque_key
                 limit 1
              )
              else t.opaque_key
            end) is not null
      and (p.submission_property_id is null or p.submission_property_name is null);

  if v_missing_count > 0 then
    raise exception '#2541 post-condition: % matched active MG06 rows still missing submission link or name', v_missing_count;
  end if;
end
$mg06_submission_links$;
