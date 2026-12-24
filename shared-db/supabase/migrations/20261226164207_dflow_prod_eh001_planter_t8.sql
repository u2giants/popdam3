-- popcre/designflow-item-master#516, problem 8: "Ceramic planter" has no valid MG03 in EH001.
-- DATA ONLY, PRODUCTION SCHEMA dflow_prod, no structure change.
-- Approved: Albert Hazan, 2026-12-24, 1:46 PM EST, "Yes, planter fix" (recorded on issue 516).
-- Live ColdLion (2026-12-24): EH001 03 T8 Garden 'Planter' is active; EH001 03 T7 Garden is 'Thermometer'.
-- DesignFlow has T8 as merchGroup row 4400 but with no parent, so nothing can use it, and
-- product type 234 names SP001's T7 for every division.
-- 1. Place row 4400 under EH001 W Garden (3238) > D1 Decor (3270).
-- 2. Add an EH001 override for product type 234, a copy of its default mapping (2689) with MG03 T8.
-- The default mapping, SP001, items and ColdLion are not touched.
-- Rule: when the code already exists in the same Division and category, link it under the MG02
-- (shared-db docs/business-rules/merchandise-and-product-taxonomy.md, MG02 > MG03 parent-child tree).
-- Marker: "modUser" = 'claude-516-planter-t8-20261224'.
-- Rollback (all or nothing), as a new forward migration:
--   do $$
--   declare
--     n int;
--   begin
--     update dflow_prod."merchGroup" set parent_id = null, "modUser" = 'JSeguine'
--      where mg_id = 4400 and parent_id = 3270 and "modUser" = 'claude-516-planter-t8-20261224'
--        and not exists (select 1 from dflow_prod."itemHeader" where udf_merchgroup03_id = 4400);
--     get diagnostics n = row_count;
--     if n <> 1 then
--       raise exception '#516 planter undo: row 4400 changed or an item uses it; nothing undone';
--     end if;
--     delete from dflow_prod.product_type_mg
--      where product_type_id = 234 and division_code = 'EH001' and mg03_mode = 'fixed' and mg03_code = 'T8';
--     get diagnostics n = row_count;
--     if n <> 1 then
--       raise exception '#516 planter undo: expected 1 override row, got %; nothing undone', n;
--     end if;
--   end $$;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
declare
  present int;
  n int;
begin
  if to_regclass('dflow_prod."merchGroup"') is null or to_regclass('dflow_prod.product_type_mg') is null then
    raise notice '#516 planter: DesignFlow production tables absent; nothing to do';
    return;
  end if;

  select count(*) into present from dflow_prod."merchGroup" where mg_id in (3238, 3270, 4400);
  if present = 0 then
    raise notice '#516 planter: none of the pinned rows exist here; skipped';
    return;
  elsif present <> 3 then
    raise exception '#516 planter: only % of 3 pinned rows exist; refusing', present;
  end if;

  perform 1
    from dflow_prod."merchGroup" m1
    join dflow_prod."merchGroup" m2 on m2.parent_id = m1.mg_id
   where m1.mg_id = 3238 and m1."companyCode_fk" = 'EDGEHOME' and m1."divisionCode_fk" = 'EH001'
     and m1."mgTypeCode" = '01' and m1.mg_code = 'W' and m1."mgCategory" = 'Garden' and m1.is_active is true
     and m2.mg_id = 3270 and m2."companyCode_fk" = 'EDGEHOME' and m2."divisionCode_fk" = 'EH001'
     and m2."mgTypeCode" = '02' and m2.mg_code = 'D1' and m2."mgCategory" = 'Garden'
     and trim(m2.mg_desc) = 'Decor' and m2.is_active is true
     for share of m1, m2;
  if not found then
    raise exception '#516 planter: parent path 3238 > 3270 changed; refusing';
  end if;

  perform 1
    from dflow_prod."merchGroup" m3
   where m3.mg_id = 4400 and m3."companyCode_fk" = 'EDGEHOME' and m3."divisionCode_fk" = 'EH001'
     and m3."mgTypeCode" = '03' and m3.mg_code = 'T8' and m3."mgCategory" = 'Garden'
     and trim(m3.mg_desc) = 'Planter' and m3.parent_id is null and m3.is_active is true
     for update of m3;
  if not found then
    raise exception '#516 planter: row 4400 is no longer the unplaced, active T8 Planter; refusing';
  end if;

  if exists (select 1 from dflow_prod."merchGroup"
              where parent_id = 3270 and "mgTypeCode" = '03' and (mg_code = 'T8' or trim(mg_desc) ilike 'planter')) then
    raise exception '#516 planter: Decor already has a Planter or T8 child; refusing';
  end if;

  perform 1
    from dflow_prod.product_type_mg d
    join dflow_prod.product_type t on t.id = d.product_type_id
   where d.id = 2689 and t.id = 234 and t.name = 'Ceramic planter' and t.status = 'approved'
     and d.division_code is null and d.mg01_code = 'W' and d.mg02_code = 'D1' and d.mg02_category = 'Garden'
     and d.mg03_mode = 'fixed' and d.mg03_code = 'T7' and d.mg03_name = 'Planter'
     for update of d for share of t;
  if not found then
    raise exception '#516 planter: product type 234 or its default mapping changed; refusing';
  end if;

  if exists (select 1 from dflow_prod.product_type_mg where product_type_id = 234 and division_code = 'EH001') then
    raise exception '#516 planter: an EH001 override already exists; refusing';
  end if;

  update dflow_prod."merchGroup"
     set parent_id = 3270, "modUser" = 'claude-516-planter-t8-20261224'
   where mg_id = 4400 and parent_id is null;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception '#516 planter: expected 1 linked row, got %', n;
  end if;

  insert into dflow_prod.product_type_mg
    (product_type_id, division_code, mg01_code, mg01_category, mg01_name,
     mg02_code, mg02_category, mg02_name, mg03_mode, mg03_code, mg03_category, mg03_name)
  select product_type_id, 'EH001', mg01_code, mg01_category, mg01_name,
         mg02_code, mg02_category, mg02_name, 'fixed', 'T8', 'Garden', 'Planter'
    from dflow_prod.product_type_mg
   where id = 2689;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception '#516 planter: expected 1 override row, got %', n;
  end if;
end $$;
