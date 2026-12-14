-- Contract for migration 20261225181100 (popcre/designflow-backend#842,
-- claim popcre/shared-db#7697): Disney DEI review tables and the per-SKU
-- read function. Runs inside the usual rolled-back transaction.

do $contract$
declare
  v_def text;
  v_n int;
begin
  if to_regclass('plm.disney_dei_character_class') is null
     or to_regclass('plm.disney_dei_property_class') is null then
    raise exception 'disney_dei review tables are missing';
  end if;

  if not (select relrowsecurity from pg_class where oid = 'plm.disney_dei_character_class'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'plm.disney_dei_property_class'::regclass) then
    raise exception 'disney_dei review tables must have RLS enabled';
  end if;

  if has_table_privilege('anon', 'plm.disney_dei_character_class', 'select')
     or has_table_privilege('authenticated', 'plm.disney_dei_character_class', 'select')
     or has_table_privilege('anon', 'plm.disney_dei_property_class', 'select')
     or has_table_privilege('authenticated', 'plm.disney_dei_property_class', 'select') then
    raise exception 'anon/authenticated must not read disney_dei review tables';
  end if;

  if has_function_privilege('anon', 'plm.disney_dei_classes_for_sku(text, uuid)', 'execute')
     or has_function_privilege('authenticated', 'plm.disney_dei_classes_for_sku(text, uuid)', 'execute') then
    raise exception 'anon/authenticated must not execute plm.disney_dei_classes_for_sku';
  end if;

  if not exists (
    select 1 from pg_proc
    where oid = 'plm.disney_dei_classes_for_sku(text, uuid)'::regprocedure
      and prosecdef
      and proconfig @> array['search_path=""']
  ) then
    raise exception 'plm.disney_dei_classes_for_sku must be SECURITY DEFINER with an empty search_path';
  end if;

  if exists (select 1 from pg_roles where rolname = 'designflow_prod_item_master_grants')
     and not has_function_privilege('designflow_prod_item_master_grants',
                                    'plm.disney_dei_classes_for_sku(text, uuid)', 'execute') then
    raise exception 'Item Master grants role cannot execute plm.disney_dei_classes_for_sku';
  end if;

  -- Unknown SKU and no property: empty answer (= No), no error.
  select count(*) into v_n from plm.disney_dei_classes_for_sku('NO-SUCH-SKU-842', null);
  if v_n <> 0 then
    raise exception 'unknown SKU returned % rows', v_n;
  end if;

  -- Class codes are restricted to the OPA option list.
  begin
    insert into plm.disney_dei_character_class (source_table, character_id, character_label, suggested_classes)
    values ('dcp_character', gen_random_uuid(), 'contract test', array['not_a_class']);
    raise exception 'invalid class accepted';
  exception
    when check_violation then null;
  end;

  -- An approved row needs a reviewer and time.
  v_def := pg_get_constraintdef((select oid from pg_constraint
                                 where conname = 'disney_dei_character_class_review_chk'));
  if v_def is null or v_def not like '%reviewed_by%' then
    raise exception 'review check constraint missing';
  end if;
end
$contract$;
