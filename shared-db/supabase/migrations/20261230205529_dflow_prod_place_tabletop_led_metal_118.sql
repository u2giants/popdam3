-- DATA ONLY, PRODUCTION SCHEMA dflow_prod, no structure change, no new ColdLion code.
-- popcre/designflow-data-syncing#118: place the approved merch-group choice
--   CW001 Tabletop: F Block (2467) > E2 LED (2518) > S2 Metal (6062)
-- Request 1 approved by Albert Hazan, December 27, 2026. ColdLion has the code on. It arrived
-- through the ColdLion webhook, which keeps a new code hidden until its parent is set.
-- Rule: docs/business-rules/merchandise-and-product-taxonomy.md (MG02 -> MG03 parent-child tree).
--
-- Exactly one row changes: 6062 gets parent_id = 2518 and is_active = true.
-- Marker: "modUser" = 'claude-mg-118-metal-20261230'.
-- Rollback (new forward migration; first check that no item uses 6062):
--   update dflow_prod."merchGroup" set parent_id = null, is_active = false
--    where mg_id = 6062 and parent_id = 2518 and "modUser" = 'claude-mg-118-metal-20261230';

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
declare
  present int;
  n int;
  mark constant text := 'claude-mg-118-metal-20261230';
begin
  if to_regclass('dflow_prod."merchGroup"') is null then
    raise notice '#118 Metal: dflow_prod."merchGroup" absent; nothing to do';
    return;
  end if;

  select count(*) into present
    from dflow_prod."merchGroup"
   where mg_id in (2467, 2518, 6062);
  if present = 0 then
    raise notice '#118 Metal: none of the 3 pinned DesignFlow production rows exist here; skipped';
    return;
  elsif present <> 3 then
    raise exception '#118 Metal: only % of 3 pinned rows exist; refusing', present;
  end if;

  perform 1
    from dflow_prod."merchGroup" m2
    join dflow_prod."merchGroup" m1 on m1.mg_id = m2.parent_id
   where m2.mg_id = 2518
     and m2."companyCode_fk" = 'EDGEHOME'
     and m2."divisionCode_fk" = 'CW001'
     and m2."mgTypeCode" = '02'
     and m2."mgCategory" = 'Tabletop'
     and m2.mg_code = 'E2'
     and trim(m2.mg_desc) = 'LED'
     and m2.is_active is true
     and m1.mg_id = 2467
     and m1."companyCode_fk" = 'EDGEHOME'
     and m1."divisionCode_fk" = 'CW001'
     and m1."mgTypeCode" = '01'
     and m1."mgCategory" = 'Tabletop'
     and m1.mg_code = 'F'
     and trim(m1.mg_desc) = 'Block'
     and m1.is_active is true
     for update of m2, m1;
  if not found then
    raise exception '#118 Metal: parent 2518 is no longer active CW001 Tabletop Block > LED; refusing';
  end if;

  if exists (
    select 1
      from dflow_prod."merchGroup"
     where parent_id = 2518
       and "mgTypeCode" = '03'
       and (mg_code = 'S2' or lower(trim(mg_desc)) = 'metal')
  ) then
    raise exception '#118 Metal: parent 2518 already has an S2 or Metal child; refusing';
  end if;

  if exists (
    select 1
      from dflow_prod."merchGroup"
     where mg_id <> 6062
       and "companyCode_fk" = 'EDGEHOME'
       and "divisionCode_fk" = 'CW001'
       and "mgTypeCode" = '03'
       and "mgCategory" = 'Tabletop'
       and mg_code = 'S2'
       and parent_id is not null
  ) then
    raise exception '#118 Metal: CW001 Tabletop S2 is already placed under another parent; refusing';
  end if;

  update dflow_prod."merchGroup"
     set parent_id = 2518,
         is_active = true,
         "modUser" = mark,
         "modTime" = to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
   where mg_id = 6062
     and "companyCode_fk" = 'EDGEHOME'
     and "divisionCode_fk" = 'CW001'
     and "mgTypeCode" = '03'
     and "mgCategory" = 'Tabletop'
     and mg_code = 'S2'
     and "mgCode2" = 'S'
     and trim(mg_desc) = 'Metal'
     and parent_id is null
     and is_active is false;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception '#118 Metal: expected 1 placed row, got %; row 6062 changed since review', n;
  end if;
end $$;
