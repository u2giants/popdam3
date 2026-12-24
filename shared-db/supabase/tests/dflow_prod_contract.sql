begin;

do $test$
declare
  v_tables integer;
  v_sequences integer;
  v_view text;
begin
  select count(*) into v_tables
  from information_schema.tables
  where table_schema = 'dflow_prod' and table_type = 'BASE TABLE'
    -- Frozen Cloud SQL baseline only: later governed parity migrations add
    -- their own tables and prove them in their own contract files.
    and table_name not in (
      'item_user_assignment', 'item_workflow_action',  -- #2874
      'sample_approval_event', 'sample_carrier', 'sample_creation_batch', 'sample_factory_visit', 'sample_factory_visit_event', 'sample_import_job', 'sample_import_row', 'sample_inventory_balance', 'sample_movement', 'sample_path_revision', 'sample_piece_lineage', 'sample_remote_request', 'sample_remote_request_history', 'sample_remote_request_item', 'sample_reservation', 'sample_shipment', 'sample_shipment_line', 'sample_stop_closeout', 'sample_workflow',  -- #2875
      'sample_shipment_notice', 'sample_shipment_notice_recipient', 'product_type_factory_time',  -- #3737
      'tracking_grid_archive',  -- #4585
      'vendor_wechat_identity',  -- #4634; proved by its own exact contract
      'prod_order_milestone_schedule',  -- #4646; isolated milestone contracts prove its shape and access
      'item_customer_selling',  -- #4991; proved by its own exact contract
      'mg_combination_description', 'mg_combination_description_history',
      'item_product_description', 'item_product_description_history',  -- #5026; proved by its own exact contract
      'merchGroupRepairJournal',  -- #6584; repair undo journal
      'product_type', 'product_type_mg', 'product_type_mg03_allowed', 'product_type_request', 'description_convention', 'item_description_parts', 'embellishment_phrase', 'product_type_search_log', 'mg_display_name',  -- #7041; proved by its own exact contract
      'style_review', 'style_review_field', 'mg_parent_intent', 'style_number_claim',  -- #7583; proved below
      'product_type_licensor_description',  -- #7633; proved below
      'coldlion_inventory_transaction',  -- #7717; proved below
      'prod_order_shipment', 'prod_order_shipment_item', 'prod_order_qc_photo'  -- #7735; proved below
    );
  -- #6998 keeps the frozen baseline recoverable in the private archive.
  -- Count the archived customer table as part of that original inventory.
  if not exists (
    select 1 from pg_class
    where oid = 'dflow_prod."externalCustomer"'::regclass and relkind = 'v'
  ) or not exists (
    select 1 from pg_class
    where oid = 'archive.external_customer_prod_6998'::regclass and relkind = 'r'
  ) then
    raise exception 'production customer view or its recovery table is missing';
  end if;
  v_tables := v_tables + 1;

  -- #4253 retired the old character and licensor lists into the private archive.
  if to_regclass('dflow_prod.item_character_associations') is not null
     or to_regclass('dflow_prod.property_character_associations') is not null
     or to_regclass('dflow_prod.properties_and_characters') is not null
     or to_regclass('dflow_prod."licenseList"') is not null
     or to_regclass('core."licenseList"') is not null
     or to_regclass('archive.designflow_item_character_356') is null
     or to_regclass('archive.designflow_property_character_356') is null
     or to_regclass('archive.designflow_properties_and_characters_356') is null
     or to_regclass('archive.designflow_license_list_356') is null
     or to_regclass('archive.core_license_list_356') is null then
    raise exception 'old character and licensor lists are not retired with their recovery tables (#4253)';
  end if;
  v_tables := v_tables + 4;

  -- #7717: append-only ColdLion inventory ledger; data-sync may read and
  -- insert, never update or delete.
  if to_regclass('dflow_prod.coldlion_inventory_transaction') is null
     or (to_regrole('designflow_prod_data_sync_grants') is not null and (
       not has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'insert')
       or has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'update')
       or has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'delete'))) then
    raise exception 'dflow_prod.coldlion_inventory_transaction ledger contract (#7717) does not hold';
  end if;

  -- #7728: the ledger refuses other companies; the grants stop at SELECT, INSERT.
  if not exists (
    select 1 from pg_constraint
    where conrelid = to_regclass('dflow_prod.coldlion_inventory_transaction')
      and conname = 'coldlion_inventory_transaction_company_code_check'
      and contype = 'c' and convalidated
      and pg_get_constraintdef(oid) like '%company_code = ''EDGEHOME''%'
  ) or (to_regrole('designflow_prod_data_sync_grants') is not null and (
    not has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'select')
    or has_table_privilege('designflow_prod_data_sync_grants', 'dflow_prod.coldlion_inventory_transaction', 'truncate'))) then
    raise exception 'dflow_prod.coldlion_inventory_transaction company or grant contract (#7728) does not hold';
  end if;

  -- #7735: China QC shipment splits and inspection photos; tracking grants hold CRUD.
  if to_regclass('dflow_prod.prod_order_shipment') is null
     or to_regclass('dflow_prod.prod_order_shipment_item') is null
     or to_regclass('dflow_prod.prod_order_qc_photo') is null
     or (to_regrole('designflow_prod_tracking_grants') is not null and (
       not has_table_privilege('designflow_prod_tracking_grants', 'dflow_prod.prod_order_shipment', 'insert')
       or not has_table_privilege('designflow_prod_tracking_grants', 'dflow_prod.prod_order_shipment_item', 'insert')
       or not has_table_privilege('designflow_prod_tracking_grants', 'dflow_prod.prod_order_qc_photo', 'insert'))) then
    raise exception 'dflow_prod China QC tables contract (#7735) does not hold';
  end if;

  if v_tables <> 103 then
    raise exception 'expected 103 frozen dflow_prod baseline tables, found %', v_tables;
  end if;

  -- #7583: the four style review tables and the field reason CHECK.
  if (select count(*) from information_schema.tables
      where table_schema = 'dflow_prod'
        and table_name in ('style_review', 'style_review_field', 'mg_parent_intent', 'style_number_claim')) <> 4
     or not exists (select 1 from pg_constraint
                    where conrelid = 'dflow_prod.style_review_field'::regclass
                      and conname = 'style_review_field_reason_check' and contype = 'c') then
    raise exception 'dflow_prod style review tables do not match #7583';
  end if;

  -- #7633: licensor-compatible product description mapping and nullable audit columns.
  if to_regclass('dflow_prod.product_type_licensor_description') is null
     or not exists (select 1 from pg_constraint
                    where conrelid = 'dflow_prod.product_type_licensor_description'::regclass
                      and conname = 'product_type_licensor_description_key' and contype = 'u')
     or not exists (select 1 from pg_constraint
                    where conrelid = 'dflow_prod.product_type_licensor_description'::regclass
                      and conname = 'product_type_licensor_description_product_type_id_fkey' and contype = 'f')
     or (select count(*) from information_schema.columns
         where table_schema = 'dflow_prod'
           and table_name in ('item_description_parts', 'style_review')
           and column_name = 'licensor_description'
           and is_nullable = 'YES') <> 2 then
    raise exception 'dflow_prod licensor description mapping schema does not match #7633';
  end if;

  select count(*) into v_sequences
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'dflow_prod'
    and c.relkind = 'S'
    and not exists (
      select 1 from pg_depend d
       where d.objid = c.oid and d.deptype = 'i'
         and d.refobjid in (
           select t.oid from pg_class t
            where t.relnamespace = n.oid
              and t.relname in ('item_user_assignment', 'item_workflow_action',
                'sample_approval_event', 'sample_carrier', 'sample_creation_batch', 'sample_factory_visit', 'sample_factory_visit_event', 'sample_import_job', 'sample_import_row', 'sample_inventory_balance', 'sample_movement', 'sample_path_revision', 'sample_piece_lineage', 'sample_remote_request', 'sample_remote_request_history', 'sample_remote_request_item', 'sample_reservation', 'sample_shipment', 'sample_shipment_line', 'sample_stop_closeout', 'sample_workflow',
                'sample_shipment_notice', 'sample_shipment_notice_recipient', 'product_type_factory_time', 'vendor_wechat_identity', 'prod_order_milestone_schedule', 'item_customer_selling',  -- #2874, #2875, #3737, #4634, #4646 and #4991
                'mg_combination_description', 'mg_combination_description_history',
                'item_product_description', 'item_product_description_history',  -- #5026; excludes their three identity sequences the same way
                'merchGroupRepairJournal',  -- #6584
                'product_type', 'product_type_mg', 'product_type_mg03_allowed', 'product_type_request', 'description_convention', 'item_description_parts', 'embellishment_phrase', 'product_type_search_log', 'mg_display_name',  -- #7041
                'style_review', 'style_review_field', 'mg_parent_intent', 'style_number_claim',  -- #7583
                'product_type_licensor_description',  -- #7633
                'prod_order_shipment', 'prod_order_shipment_item', 'prod_order_qc_photo')  -- #7735
         )
    );
  if not exists (
    select 1 from pg_class
    where oid = 'archive.external_customer_prod_6998_id_seq'::regclass and relkind = 'S'
  ) then
    raise exception 'production customer recovery sequence is missing';
  end if;
  v_sequences := v_sequences + 1;
  -- #4253: item_character_associations and "licenseList" took their own sequences with them.
  v_sequences := v_sequences + 2;

  if v_sequences <> 97 then
    raise exception 'expected 97 frozen dflow_prod baseline sequences, found %', v_sequences;
  end if;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'dflow_prod'
      and column_default like '%dflow.%'
  ) then
    raise exception 'dflow_prod default still references nonproduction dflow';
  end if;

  if to_regclass('dflow_archive."AuditLog"') is null
     or to_regclass('dflow_prod."AuditLogHistory"') is null then
    raise exception 'audit live/archive read contract is incomplete';
  end if;

  -- #2875 brought the current Tracking surface into dflow_prod; the retired
  -- names sample_visit/sample_visit_event were never part of it.
  if (select count(*) from information_schema.tables
      where table_schema = 'dflow_prod'
        and table_name in ('sample_import_job', 'sample_import_row', 'sample_movement',
                           'sample_shipment_line', 'sample_stop_closeout')) <> 5
     or not exists (select 1 from pg_class c where c.relnamespace = 'dflow_prod'::regnamespace
                    and c.relname = 'sample_visit_plan' and c.relkind = 'v')
     or to_regclass('dflow_prod.sample_visit') is not null
     or to_regclass('dflow_prod.sample_visit_event') is not null then
    raise exception 'dflow_prod Tracking surface does not match #2875';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'dflow_prod' and table_name = 'users'
      and column_name = 'office_location'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'dflow_prod' and table_name = 'users'
      and column_name = 'preferred_language'
  ) then
    raise exception 'current production user fields are missing';
  end if;

  select pg_get_viewdef('public.style_tracker_rows_with_bridge'::regclass, true)
    into v_view;
  if v_view not like '%dflow."RFQItem"%'
     or v_view not like '%dflow."RFQGroup"%'
     or v_view like '%dflow_prod."RFQItem"%'
     or v_view like '%dflow_prod."RFQGroup"%' then
    raise exception 'style tracker bridge moved before the guarded data cutover';
  end if;

  if (select count(*) from dflow_prod."AuditLog") <> 0
     or (select count(*) from dflow_archive."AuditLog") <> 0 then
    raise exception 'structure migration copied AuditLog rows';
  end if;
end
$test$;

rollback;
