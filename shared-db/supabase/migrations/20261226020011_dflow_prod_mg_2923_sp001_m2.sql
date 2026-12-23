-- Claim: https://github.com/popcre/shared-db/issues/8031 (see PR "Work issue" line).
-- DATA ONLY, PRODUCTION SCHEMA dflow_prod, no structure change.
-- popcre/designflow-data-syncing#118 (popcre/designflow-frontend#939 Task 3 Part a):
-- Under SP001 Desk acc (mg_id 2747, Workspace) > Perpetual calendar (mg_id 2773, Workspace),
-- row 2923 (MDF) currently has mg_code = 'M1' and mgCategory = 'Storage'. Live ColdLion stores
-- SP001 MG03 MDF in Workspace as mg_code = 'M2' (display mgCode2 = 'M', ItemNoCode = 'M'), and
-- all four items (TCM46DYCR01, TCM46DYFZ01, TCM46DYLS01, TCM46NBSH01) carry T / C1 / M2.
-- Because SP001 MG03 M1 MDF also exists in ColdLion under Storage, planAlignment leaves row 2923
-- untouched and the four items keep a NULL udf_merchgroup03_id link.
-- Updating row 2923 in place aligns it with ColdLion's exact five-part identity
-- (EDGEHOME, SP001, 03, M2, Workspace) and preserves mg_combination_description id 1540
-- ("MDF block perpetual calendar", item_count = 4, published).
-- Owner rulings: Albert Hazan, 2026-12-21 (ColdLion is authoritative for MG values) and
-- 2026-12-22 (perpetual calendars belong under SP001 Desk acc / Workspace).
-- Guards: skips with NOTICE if none of the pinned rows exist (shared preview); refuses if only
-- some exist, if parents 2747/2773 changed, if row 2923 differs from its verified before-state,
-- if another M2 child already exists under 2773, if any itemHeader row links to 2923, or if any
-- SP001 T > C1 > M1 item exists. Post-checks the exact resulting row.
-- Marker: "modUser" = 'antigravity-mg-2923-118-20261222'.
-- Rollback (atomic, exact prior state):
--   begin;
--   update dflow_prod."merchGroup"
--      set mg_code = 'M1',
--          "mgCategory" = 'Storage',
--          "modUser" = 'JSeguine'
--    where mg_id = 2923
--      and "companyCode_fk" = 'EDGEHOME'
--      and "divisionCode_fk" = 'SP001'
--      and "mgTypeCode" = '03'
--      and mg_code = 'M2'
--      and "mgCategory" = 'Workspace'
--      and trim(mg_desc) = 'MDF'
--      and parent_id = 2773
--      and "modUser" = 'antigravity-mg-2923-118-20261222';  -- expect 1 row
--   commit;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
declare
  present int;
  n int;
  mark constant text := 'antigravity-mg-2923-118-20261222';
begin
  if to_regclass('dflow_prod."merchGroup"') is null then
    raise notice '#118 row 2923: dflow_prod."merchGroup" absent; nothing to do';
    return;
  end if;

  select count(*) into present
    from dflow_prod."merchGroup"
   where mg_id in (2747, 2773, 2923);
  if present = 0 then
    raise notice '#118 row 2923: none of the pinned DesignFlow production rows exist here; skipped';
    return;
  elsif present <> 3 then
    raise exception '#118 row 2923: only % of 3 pinned rows exist; refusing', present;
  end if;

  perform 1
    from dflow_prod."merchGroup" m1
    join dflow_prod."merchGroup" m2 on m2.parent_id = m1.mg_id
   where m1.mg_id = 2747
     and m1."companyCode_fk" = 'EDGEHOME'
     and m1."divisionCode_fk" = 'SP001'
     and m1."mgTypeCode" = '01'
     and m1.mg_code = 'T'
     and trim(m1.mg_desc) = 'Desk acc'
     and m1."mgCategory" = 'Workspace'
     and m1.is_active is true
     and m2.mg_id = 2773
     and m2."companyCode_fk" = 'EDGEHOME'
     and m2."divisionCode_fk" = 'SP001'
     and m2."mgTypeCode" = '02'
     and m2.mg_code = 'C1'
     and trim(m2.mg_desc) = 'Perpetual calendar'
     and m2."mgCategory" = 'Workspace'
     and m2.is_active is true;
  if not found then
    raise exception '#118 row 2923: pinned parent path 2747 > 2773 changed; refusing';
  end if;

  perform 1
    from dflow_prod."merchGroup" m3
   where m3.mg_id = 2923
     and m3."companyCode_fk" = 'EDGEHOME'
     and m3."divisionCode_fk" = 'SP001'
     and m3."mgTypeCode" = '03'
     and m3.mg_code = 'M1'
     and m3."mgCode2" = 'M'
     and m3."ItemNoCode" = 'M'
     and trim(m3.mg_desc) = 'MDF'
     and m3."mgCategory" = 'Storage'
     and m3.parent_id = 2773
     and m3.is_active is true
     for update of m3;
  if not found then
    raise exception '#118 row 2923: before-state does not match verified M1/Storage MDF row under 2773; refusing';
  end if;

  if exists (
    select 1
      from dflow_prod."merchGroup"
     where parent_id = 2773
       and "mgTypeCode" = '03'
       and mg_id <> 2923
       and mg_code = 'M2'
  ) then
    raise exception '#118 row 2923: parent 2773 already has another M2 child; refusing';
  end if;

  if exists (
    select 1
      from dflow_prod."itemHeader"
     where udf_merchgroup03_id = 2923
  ) then
    raise exception '#118 row 2923: itemHeader rows already link to mg_id 2923; refusing';
  end if;

  if exists (
    select 1
      from dflow_prod."itemHeader"
     where div_code = 'SP001'
       and udf_merchgroup01 = 'T'
       and udf_merchgroup02 = 'C1'
       and udf_merchgroup03 = 'M1'
  ) then
    raise exception '#118 row 2923: SP001 T > C1 > M1 items exist; refusing';
  end if;

  update dflow_prod."merchGroup"
     set mg_code = 'M2',
         "mgCategory" = 'Workspace',
         "modUser" = mark
   where mg_id = 2923
     and mg_code = 'M1'
     and "mgCategory" = 'Storage'
     and parent_id = 2773;

  get diagnostics n = row_count;
  if n <> 1 then
    raise exception '#118 row 2923: expected 1 updated row, got %', n;
  end if;

  select count(*) into n
    from dflow_prod."merchGroup"
   where parent_id = 2773
     and "mgTypeCode" = '03'
     and mg_id = 2923
     and "companyCode_fk" = 'EDGEHOME'
     and "divisionCode_fk" = 'SP001'
     and mg_code = 'M2'
     and "mgCode2" = 'M'
     and "ItemNoCode" = 'M'
     and trim(mg_desc) = 'MDF'
     and "mgCategory" = 'Workspace'
     and is_active is true;
  if n <> 1 then
    raise exception '#118 row 2923: post-check failed (count=%)', n;
  end if;
end $$;
