-- Claim (see PR "Work issue" line). DATA ONLY, PRODUCTION SCHEMA dflow_prod, no structure change.
-- Place the new ColdLion MG06 property YC "The Year Without Santa Claus" under Warner Bros and switch it on.
-- ColdLion created it 2026-12-18 (active Y in CW001 and SP001). Its feed has no parent field, so the
-- webhook stored both rows unplaced: parent_id, company/division ids null and is_active false.
-- Warner Bros evidence: plm.wb_starlabs2_submission_property "Year Without A Santa Claus, The (1974)".
-- Owner approval: Albert Hazan, 2026-12-18, "Yes, do it" (put it under Warner Bros in both divisions
-- and switch it on in DesignFlow).
-- Writes parent_id, is_active, "companyCode_id_fk", "divisionCode_id_fk" on 2 pinned rows.
-- A database that holds neither pinned YC row is skipped with a NOTICE.
-- Rollback (atomic; expect 2 rows; only while no item uses the rows):
--   update dflow_prod."merchGroup" set parent_id = null, is_active = false,
--     "companyCode_id_fk" = null, "divisionCode_id_fk" = null
--    where mg_id in (6058, 6059) and mg_code = 'YC' and parent_id in (9, 1123);

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
declare
  n int;
begin
  if to_regclass('dflow_prod."merchGroup"') is null then
    raise notice 'WB YC link: dflow_prod."merchGroup" absent; nothing to do';
    return;
  end if;

  select count(*) into n from dflow_prod."merchGroup"
   where mg_id in (6058, 6059) and mg_code = 'YC' and "mgTypeCode" = '06';
  if n = 0 then
    raise notice 'WB YC link: pinned DesignFlow production rows absent here; skipped';
    return;
  end if;

  perform 1 from dflow_prod."merchGroup"
   where "mgTypeCode" = '05' and mg_code = 'WB' and is_active
     and ((mg_id = 9 and "divisionCode_fk" = 'CW001') or (mg_id = 1123 and "divisionCode_fk" = 'SP001'))
     for update;
  get diagnostics n = row_count;
  if n <> 2 then
    raise exception 'WB YC link: Warner Bros is not active in both divisions; refusing';
  end if;

  update dflow_prod."merchGroup" m
     set parent_id = p.mg_id, is_active = true,
         "companyCode_id_fk" = p."companyCode_id_fk", "divisionCode_id_fk" = p."divisionCode_id_fk"
    from (values (6058, 'CW001', 9), (6059, 'SP001', 1123)) s(id, div, parent)
    join dflow_prod."merchGroup" p on p.mg_id = s.parent
   where m.mg_id = s.id and m."divisionCode_fk" = s.div and m."mgTypeCode" = '06' and m.mg_code = 'YC'
     and m.mg_desc ilike 'The Year Without%Santa Claus' and m.parent_id is null and not m.is_active;
  get diagnostics n = row_count;
  if n <> 2 then
    raise exception 'WB YC link: % of 2 pinned rows matched; refusing', n;
  end if;

  select count(*) into n from dflow_prod."merchGroup"
   where "mgTypeCode" = '06' and mg_code = 'YC' and "divisionCode_fk" in ('CW001', 'SP001') and is_active;
  if n <> 2 then
    raise exception 'WB YC link: % active YC rows after the update, expected 2', n;
  end if;
end $$;
