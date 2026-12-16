-- shared-db#4251 (parent #4248), Phase 3 first move group. Claim #7752, version 20261225192728.
-- Reissue of 20261225182402 (parked: the plain CLI lane refused its LOCK outside a transaction;
-- never applied anywhere). Identical SQL; applied through the atomic lane (allowlist).
-- Uma's precondition 3 (#4251 comment 7557108836): at move time, replace the rows of the 12
-- plm grid-layout/UDF copies with the current dflow_prod rows and advance their identity
-- sequences. Lands immediately before DesignFlow production sets MULTI_SCHEMA_TABLES.
--
-- Read 2026-12-09, rechecked 2026-12-15 (production): identical column names and types on both sides; no foreign keys
-- or triggers on either copy; grid_cell_notes and GridViewState are behind in plm and
-- GridLayout rows 1039/1040 have col_id swapped. A full replace fixes all three.
-- Static statements only. dflow_prod is only read (SHARE lock for the copy, milliseconds).
--
-- Fail-closed: aborts before any change if the two copies' columns differ in name or type;
-- per-table row count and md5 parity with dflow_prod is checked read-only right after the
-- apply (data reads stay out of the apply transaction, #1285); the switch waits on it. Identity sequences restart past both max(id) and the
-- dflow_prod sequence position, so no id dflow_prod ever issued is reused.
-- Write freeze: in the same transaction, INSERT/UPDATE/DELETE on the 12 dflow_prod tables is
-- revoked from the four designflow_prod_*_grants roles (SELECT kept), so a service not yet
-- redeployed cannot write the old copy; nothing is ever written to both sides. Production
-- logins verified 2026-12-09: the four services log in as designflow_prod_*_runtime, whose only
-- write access to these tables comes through those grant roles.
-- Rollback: dflow_prod rows are unchanged; the reverse script restores its write grants. The previous plm rows were a stale copy, kept in the
-- pre-move backup.

do $columns$
declare v_bad text;
begin
  with c as (
    select table_schema s, table_name t, column_name n, data_type d
    from information_schema.columns
    where table_schema in ('dflow_prod', 'plm')
      and table_name in ('GridAccessLevel', 'GridChildrenLayout', 'GridChildrenLayoutOrder', 'GridLayout', 'GridViewState', 'grid_cell_notes', 'UDFComponent', 'UDFElement', 'UDFElementType', 'UDFGroup', 'UDFQuery', 'UDFTable')
  )
  select string_agg(format('%s.%s.%s', s, t, n), ', ') into v_bad
  from (
    (select 'dflow_prod' s, t, n, d from c where s = 'dflow_prod'
     except select 'dflow_prod', t, n, d from c where s = 'plm')
    union all
    (select 'plm', t, n, d from c where s = 'plm'
     except select 'plm', t, n, d from c where s = 'dflow_prod')
  ) x;
  if v_bad is not null then
    raise exception '#4251: column sets differ between dflow_prod and plm: %', v_bad;
  end if;
  if (select count(distinct table_name) from information_schema.columns
      where table_schema = 'plm' and table_name in ('GridAccessLevel', 'GridChildrenLayout', 'GridChildrenLayoutOrder', 'GridLayout', 'GridViewState', 'grid_cell_notes', 'UDFComponent', 'UDFElement', 'UDFElementType', 'UDFGroup', 'UDFQuery', 'UDFTable')) <> 12 then
    raise exception '#4251: a plm table of the move group is missing';
  end if;
end
$columns$;

lock table dflow_prod."GridAccessLevel", dflow_prod."GridChildrenLayout", dflow_prod."GridChildrenLayoutOrder", dflow_prod."GridLayout", dflow_prod."GridViewState", dflow_prod.grid_cell_notes, dflow_prod."UDFComponent", dflow_prod."UDFElement", dflow_prod."UDFElementType", dflow_prod."UDFGroup", dflow_prod."UDFQuery", dflow_prod."UDFTable" in share mode;
lock table plm."GridAccessLevel", plm."GridChildrenLayout", plm."GridChildrenLayoutOrder", plm."GridLayout", plm."GridViewState", plm.grid_cell_notes, plm."UDFComponent", plm."UDFElement", plm."UDFElementType", plm."UDFGroup", plm."UDFQuery", plm."UDFTable" in access exclusive mode;

revoke insert, update, delete on table dflow_prod."GridAccessLevel", dflow_prod."GridChildrenLayout", dflow_prod."GridChildrenLayoutOrder", dflow_prod."GridLayout", dflow_prod."GridViewState", dflow_prod.grid_cell_notes, dflow_prod."UDFComponent", dflow_prod."UDFElement", dflow_prod."UDFElementType", dflow_prod."UDFGroup", dflow_prod."UDFQuery", dflow_prod."UDFTable"
  from designflow_prod_backend_grants, designflow_prod_item_master_grants,
  designflow_prod_tracking_grants, designflow_prod_data_sync_grants;


delete from plm."GridAccessLevel";
insert into plm."GridAccessLevel" (id, col_id, col_access_level, access, grid_id) overriding system value
  select id, col_id, col_access_level, access, grid_id from dflow_prod."GridAccessLevel";

delete from plm."GridChildrenLayout";
insert into plm."GridChildrenLayout" (id, field, filter, hide, "cellRenderer", "checkboxSelection", "rowDrag", "rowGroup", width, col_pinned, col_order, user_id_fk, layout_name, "GridLayout_id_fk", grid_id, std_prod_id_fk, "columnGroupShow", "headerName", factory_id_fk) overriding system value
  select id, field, filter, hide, "cellRenderer", "checkboxSelection", "rowDrag", "rowGroup", width, col_pinned, col_order, user_id_fk, layout_name, "GridLayout_id_fk", grid_id, std_prod_id_fk, "columnGroupShow", "headerName", factory_id_fk from dflow_prod."GridChildrenLayout";

delete from plm."GridChildrenLayoutOrder";
insert into plm."GridChildrenLayoutOrder" (id, field, layout_name, user_id_fk, col_order, hide, "cellRenderer", "checkboxSelection", "rowDrag", "rowGroup", width, col_pinned, "GridLayout_id_fk", grid_id, std_prod_id_fk, "columnGroupShow", "headerName", factory_id_fk, filter) overriding system value
  select id, field, layout_name, user_id_fk, col_order, hide, "cellRenderer", "checkboxSelection", "rowDrag", "rowGroup", width, col_pinned, "GridLayout_id_fk", grid_id, std_prod_id_fk, "columnGroupShow", "headerName", factory_id_fk, filter from dflow_prod."GridChildrenLayoutOrder";

delete from plm."GridLayout";
insert into plm."GridLayout" (id, field, filter, hide, "cellRenderer", "checkboxSelection", "rowDrag", "rowGroup", width, "companyCode_name", "divisionCode_name", col_pinned, col_order, user_id_fk, layout_name, col_id, grid_id, "headerName", std_prod_id_fk, editable, "cellEditor") overriding system value
  select id, field, filter, hide, "cellRenderer", "checkboxSelection", "rowDrag", "rowGroup", width, "companyCode_name", "divisionCode_name", col_pinned, col_order, user_id_fk, layout_name, col_id, grid_id, "headerName", std_prod_id_fk, editable, "cellEditor" from dflow_prod."GridLayout";

delete from plm."GridViewState";
insert into plm."GridViewState" (id, user_id_fk, grid_id, view_name, column_state, filter_model, created_at, updated_at, is_default, column_group_state) overriding system value
  select id, user_id_fk, grid_id, view_name, column_state, filter_model, created_at, updated_at, is_default, column_group_state from dflow_prod."GridViewState";

delete from plm.grid_cell_notes;
insert into plm.grid_cell_notes (id, grid_type, row_id, col_id, note_text, note_author, note_read_only, created_at, updated_at, note_author_user_id)
  select id, grid_type, row_id, col_id, note_text, note_author, note_read_only, created_at, updated_at, note_author_user_id from dflow_prod.grid_cell_notes;

delete from plm."UDFComponent";
insert into plm."UDFComponent" ("UDFComponent_id", "UDFComponent_name") overriding system value
  select "UDFComponent_id", "UDFComponent_name" from dflow_prod."UDFComponent";

delete from plm."UDFElement";
insert into plm."UDFElement" ("UDFElement_id", "UDFElement_display_name", "UDFElement_layer", "UDFElement_visibility", "UDFElement_width", "UDFElement_height", "UDFElement_data_key", "UDFGroup_id_fk", "UDFElement_component_id_fk", "UDFElement_type_id_fk", "UDFElement_table_id_fk") overriding system value
  select "UDFElement_id", "UDFElement_display_name", "UDFElement_layer", "UDFElement_visibility", "UDFElement_width", "UDFElement_height", "UDFElement_data_key", "UDFGroup_id_fk", "UDFElement_component_id_fk", "UDFElement_type_id_fk", "UDFElement_table_id_fk" from dflow_prod."UDFElement";

delete from plm."UDFElementType";
insert into plm."UDFElementType" ("UDFElementType_id", "UDFElementType_name") overriding system value
  select "UDFElementType_id", "UDFElementType_name" from dflow_prod."UDFElementType";

delete from plm."UDFGroup";
insert into plm."UDFGroup" ("UDFGroup_id", "UDFGroup_name", "UDFGroup_layer") overriding system value
  select "UDFGroup_id", "UDFGroup_name", "UDFGroup_layer" from dflow_prod."UDFGroup";

delete from plm."UDFQuery";
insert into plm."UDFQuery" ("UDFQuery_id", "UDFQuery_column_name", "UDFQuery_condition")
  select "UDFQuery_id", "UDFQuery_column_name", "UDFQuery_condition" from dflow_prod."UDFQuery";

delete from plm."UDFTable";
insert into plm."UDFTable" ("UDFTable_id", "UDFTable_name", "UDFTable_primary_id", "UDFElement_id_fk", "UDFTable_associate_type", "UDFComponent_id_fk", "UDFTable_foreignKey", "UDFTable_targetKey", "UDFTable_query_id_fk", container_id, nickname)
  select "UDFTable_id", "UDFTable_name", "UDFTable_primary_id", "UDFElement_id_fk", "UDFTable_associate_type", "UDFComponent_id_fk", "UDFTable_foreignKey", "UDFTable_targetKey", "UDFTable_query_id_fk", container_id, nickname from dflow_prod."UDFTable";

do $frozen$
begin
  if exists (
    select 1 from pg_roles r
    cross join unnest(array['GridAccessLevel','GridChildrenLayout','GridChildrenLayoutOrder','GridLayout',
      'GridViewState','grid_cell_notes','UDFComponent','UDFElement','UDFElementType','UDFGroup','UDFQuery','UDFTable']) t
    where r.rolname not in ('postgres', 'supabase_admin') and left(r.rolname, 3) <> 'pg_'
      and has_table_privilege(r.oid, format('dflow_prod.%I', t), 'INSERT,UPDATE,DELETE'))
  then raise exception '#4251: an application role can still write dflow_prod move-group tables'; end if;
end
$frozen$;

-- Sequences last: setval is not transactional, so nothing that can still refuse follows it.
select setval(pg_get_serial_sequence('plm."GridAccessLevel"', 'id'),
  greatest(greatest((select coalesce(max("id"), 0) from plm."GridAccessLevel"),
           (select coalesce(pg_sequence_last_value(pg_get_serial_sequence('dflow_prod."GridAccessLevel"', 'id')::regclass), 0))) + 1,
           (select seqmin from pg_sequence where seqrelid = pg_get_serial_sequence('plm."GridAccessLevel"', 'id')::regclass)),
  false);
select setval(pg_get_serial_sequence('plm."GridChildrenLayout"', 'id'),
  greatest(greatest((select coalesce(max("id"), 0) from plm."GridChildrenLayout"),
           (select coalesce(pg_sequence_last_value(pg_get_serial_sequence('dflow_prod."GridChildrenLayout"', 'id')::regclass), 0))) + 1,
           (select seqmin from pg_sequence where seqrelid = pg_get_serial_sequence('plm."GridChildrenLayout"', 'id')::regclass)),
  false);
select setval(pg_get_serial_sequence('plm."GridChildrenLayoutOrder"', 'id'),
  greatest(greatest((select coalesce(max("id"), 0) from plm."GridChildrenLayoutOrder"),
           (select coalesce(pg_sequence_last_value(pg_get_serial_sequence('dflow_prod."GridChildrenLayoutOrder"', 'id')::regclass), 0))) + 1,
           (select seqmin from pg_sequence where seqrelid = pg_get_serial_sequence('plm."GridChildrenLayoutOrder"', 'id')::regclass)),
  false);
select setval(pg_get_serial_sequence('plm."GridLayout"', 'id'),
  greatest(greatest((select coalesce(max("id"), 0) from plm."GridLayout"),
           (select coalesce(pg_sequence_last_value(pg_get_serial_sequence('dflow_prod."GridLayout"', 'id')::regclass), 0))) + 1,
           (select seqmin from pg_sequence where seqrelid = pg_get_serial_sequence('plm."GridLayout"', 'id')::regclass)),
  false);
select setval(pg_get_serial_sequence('plm."GridViewState"', 'id'),
  greatest(greatest((select coalesce(max("id"), 0) from plm."GridViewState"),
           (select coalesce(pg_sequence_last_value(pg_get_serial_sequence('dflow_prod."GridViewState"', 'id')::regclass), 0))) + 1,
           (select seqmin from pg_sequence where seqrelid = pg_get_serial_sequence('plm."GridViewState"', 'id')::regclass)),
  false);
select setval(pg_get_serial_sequence('plm."UDFComponent"', 'UDFComponent_id'),
  greatest(greatest((select coalesce(max("UDFComponent_id"), 0) from plm."UDFComponent"),
           (select coalesce(pg_sequence_last_value(pg_get_serial_sequence('dflow_prod."UDFComponent"', 'UDFComponent_id')::regclass), 0))) + 1,
           (select seqmin from pg_sequence where seqrelid = pg_get_serial_sequence('plm."UDFComponent"', 'UDFComponent_id')::regclass)),
  false);
select setval(pg_get_serial_sequence('plm."UDFElement"', 'UDFElement_id'),
  greatest(greatest((select coalesce(max("UDFElement_id"), 0) from plm."UDFElement"),
           (select coalesce(pg_sequence_last_value(pg_get_serial_sequence('dflow_prod."UDFElement"', 'UDFElement_id')::regclass), 0))) + 1,
           (select seqmin from pg_sequence where seqrelid = pg_get_serial_sequence('plm."UDFElement"', 'UDFElement_id')::regclass)),
  false);
select setval(pg_get_serial_sequence('plm."UDFElementType"', 'UDFElementType_id'),
  greatest(greatest((select coalesce(max("UDFElementType_id"), 0) from plm."UDFElementType"),
           (select coalesce(pg_sequence_last_value(pg_get_serial_sequence('dflow_prod."UDFElementType"', 'UDFElementType_id')::regclass), 0))) + 1,
           (select seqmin from pg_sequence where seqrelid = pg_get_serial_sequence('plm."UDFElementType"', 'UDFElementType_id')::regclass)),
  false);
select setval(pg_get_serial_sequence('plm."UDFGroup"', 'UDFGroup_id'),
  greatest(greatest((select coalesce(max("UDFGroup_id"), 0) from plm."UDFGroup"),
           (select coalesce(pg_sequence_last_value(pg_get_serial_sequence('dflow_prod."UDFGroup"', 'UDFGroup_id')::regclass), 0))) + 1,
           (select seqmin from pg_sequence where seqrelid = pg_get_serial_sequence('plm."UDFGroup"', 'UDFGroup_id')::regclass)),
  false);
