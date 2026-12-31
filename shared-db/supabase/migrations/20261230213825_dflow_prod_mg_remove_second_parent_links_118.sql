-- Claim: https://github.com/popcre/shared-db/issues/8736 (see PR "Work issue" line).
-- DATA ONLY, PRODUCTION SCHEMA dflow_prod, no structure change.
-- popcre/designflow-data-syncing#118: remove the 11 second parent links that
-- 20261230190157 (popcre/shared-db#8702) added on 2026-12-30.
-- Owner ruling, Albert Hazan, December 30, 2026, 2:43 PM EST (Q200): "every MG value can have only 1 parent."
--
-- Each of the 11 rows is a second DesignFlow copy of a ColdLion value that already had an active parent.
-- The original active copy stays, so no ColdLion value is removed or switched off here.
-- Nothing else changes: the two Cross-Stitch unlinks (4411, 4412) and older values with several parents stay.
-- Refuses if a row changed, its original copy is not active, or anything references any of the 11.
--
-- Rollback (puts the same 11 rows back under the same ids):
--   begin;
--   insert into dflow_prod."merchGroup"
--     (mg_id, mg_code, mg_desc, "ItemNoCode", "mgTypeCode", "createdTime", "createdUser", "modTime", "modUser",
--      "companyCode_fk", "divisionCode_fk", "divisionCode_id_fk", "companyCode_id_fk", is_active, parent_id,
--      "mgCode2", "mgCategory")
--   select v.id, t.mg_code, t.mg_desc, t."ItemNoCode", '03', x.ts, x.mark, x.ts, x.mark,
--          t."companyCode_fk", t."divisionCode_fk", t."divisionCode_id_fk", t."companyCode_id_fk", true, v.pid,
--          t."mgCode2", t."mgCategory"
--     from (values
--         (6067, 'CW001', 2493, 'N4', 'N', 'Natural', 'Wall', 2672),
--         (6068, 'EH001', 3250, 'N4', 'N', 'Natural', 'Wall', 3434),
--         (6069, 'CW001', 2539, '11', '1', 'Foil', 'Wall', 2580),
--         (6070, 'EH001', 3299, '11', '1', 'Foil', 'Wall', 3340),
--         (6071, 'CW001', 2539, '81', '8', 'Other Embellishment', 'Wall', 2586),
--         (6072, 'EH001', 3299, '81', '8', 'Other Embellishment', 'Wall', 3346),
--         (6073, 'CW001', 2525, '01', '0', 'None', 'Wall', 2577),
--         (6074, 'EH001', 3284, '01', '0', 'None', 'Wall', 3337),
--         (6075, 'CW001', 2523, 'M11', 'M', 'Metallic', 'Wall', 4354),
--         (6076, 'EH001', 3282, 'M11', 'M', 'Metallic', 'Wall', 4387),
--         (6077, 'SP001', 2773, 'S1', 'S', 'Metal', 'Workspace', 2974)
--     ) v(id, div, pid, code, code2, descr, cat, tpl_id)
--     join dflow_prod."merchGroup" t
--       on t.mg_id = v.tpl_id and t.mg_code = v.code and t."divisionCode_fk" = v.div and t."mgCategory" = v.cat
--    cross join (select 'antigravity-mg-118-q18-q11-20261230' as mark,
--                       to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ts) x;
--   -- expect INSERT 0 11, else roll back
--   commit;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
declare
  spec record;
  ids constant int[] := array[6067, 6068, 6069, 6070, 6071, 6072, 6073, 6074, 6075, 6076, 6077];
  mark constant text := 'antigravity-mg-118-q18-q11-20261230';
  present int;
  n int;
  ref_cnt bigint;
begin
  if to_regclass('dflow_prod."merchGroup"') is null then
    raise notice '#118 undo second links: dflow_prod."merchGroup" absent; nothing to do';
    return;
  end if;

  select count(*) into present from dflow_prod."merchGroup" where "createdUser" = mark;
  if present = 0 then
    raise notice '#118 undo second links: no row of that change exists here; skipped';
    return;
  elsif present <> 11 then
    raise exception '#118 undo second links: only % of 11 marked rows exist; refusing', present;
  end if;

  if to_regclass('dflow_prod."itemHeader"') is null
     or to_regclass('dflow_prod.mg_combination_description') is null
     or to_regclass('dflow_prod.mg_combination_description_history') is null
     or to_regclass('dflow_prod.item_description_parts') is null
     or to_regclass('dflow_prod.mg_parent_intent') is null
     or to_regclass('dflow_prod.art_piece') is null
     or to_regclass('dflow_prod.artists') is null
     or to_regclass('dflow_prod."ProductNickname"') is null
     or to_regclass('core.mg_category_merch_group') is null
     or to_regclass('core."mgCodeRequestCode"') is null then
    raise exception '#118 undo second links: a required reference table is absent; refusing';
  end if;

  for spec in
    select * from (values
      (6067, 'CW001', 2493, 'N4', 'N', 'Natural', 'Wall', 2672),
      (6068, 'EH001', 3250, 'N4', 'N', 'Natural', 'Wall', 3434),
      (6069, 'CW001', 2539, '11', '1', 'Foil', 'Wall', 2580),
      (6070, 'EH001', 3299, '11', '1', 'Foil', 'Wall', 3340),
      (6071, 'CW001', 2539, '81', '8', 'Other Embellishment', 'Wall', 2586),
      (6072, 'EH001', 3299, '81', '8', 'Other Embellishment', 'Wall', 3346),
      (6073, 'CW001', 2525, '01', '0', 'None', 'Wall', 2577),
      (6074, 'EH001', 3284, '01', '0', 'None', 'Wall', 3337),
      (6075, 'CW001', 2523, 'M11', 'M', 'Metallic', 'Wall', 4354),
      (6076, 'EH001', 3282, 'M11', 'M', 'Metallic', 'Wall', 4387),
      (6077, 'SP001', 2773, 'S1', 'S', 'Metal', 'Workspace', 2974)
    ) v(id, div, pid, code, code2, descr, cat, tpl_id)
  loop
    perform 1 from dflow_prod."merchGroup" m
     where m.mg_id = spec.id and m."createdUser" = mark and m."companyCode_fk" = 'EDGEHOME'
       and m."divisionCode_fk" = spec.div and m."mgTypeCode" = '03' and m."mgCategory" = spec.cat
       and m.mg_code = spec.code and trim(m.mg_desc) = spec.descr and m.parent_id = spec.pid
       for update of m;
    if not found then
      raise exception '#118 undo second links: row % is no longer % % % under %; refusing',
        spec.id, spec.div, spec.code, spec.descr, spec.pid;
    end if;
    perform 1 from dflow_prod."merchGroup" t
     where t.mg_id = spec.tpl_id and t."companyCode_fk" = 'EDGEHOME' and t."divisionCode_fk" = spec.div
       and t."mgTypeCode" = '03' and t."mgCategory" = spec.cat and t.mg_code = spec.code
       and trim(t.mg_desc) = spec.descr and t.is_active is true
       and t.parent_id is not null and t.parent_id <> spec.pid
       for share of t;
    if not found then
      raise exception '#118 undo second links: original row % of % % is not active under its own parent; refusing',
        spec.tpl_id, spec.div, spec.code;
    end if;
  end loop;

  -- itemHeader has no foreign key to merchGroup, so every referencing column is counted here.
  select count(*) into ref_cnt from (
    select 1 from dflow_prod."itemHeader" h where h.udf_merchgroup01_id = any(ids)
      or h.udf_merchgroup02_id = any(ids)
      or h.udf_merchgroup03_id = any(ids)
      or h.udf_merchgroup04_id = any(ids)
      or h.udf_merchgroup05_fk_id = any(ids)
      or h.udf_merchgroup06_fk_id = any(ids)
      or h.udf_merchgroup07_fk_id = any(ids)
      or h.udf_merchgroup08_fk_id = any(ids)
      or h.udf_merchgroup09_fk_id = any(ids)
      or h.udf_merchgroup10_fk_id = any(ids)
      or h.udf_merchgroup15_fk_id = any(ids)
    union all select 1 from dflow_prod."merchGroup" m where m.parent_id = any(ids)
    union all select 1 from dflow_prod.mg_combination_description c where c.mg01_id = any(ids) or c.mg02_id = any(ids) or c.mg03_id = any(ids)
    union all select 1 from dflow_prod.mg_combination_description_history ch where ch.mg01_id = any(ids) or ch.mg02_id = any(ids) or ch.mg03_id = any(ids)
    union all select 1 from dflow_prod.item_description_parts p where p.mg01_id = any(ids) or p.mg02_id = any(ids) or p.mg03_id = any(ids)
    union all select 1 from dflow_prod.mg_parent_intent i where i.parent_mg_id = any(ids) or i.placed_mg_id = any(ids)
    union all select 1 from dflow_prod.art_piece a where a.age_group_id = any(ids) or a.art_source_id = any(ids) or a.art_type_id = any(ids) or a.artist_id = any(ids) or a.big_theme_id = any(ids) or a.licensor_id = any(ids) or a.little_theme_id = any(ids) or a.property_id = any(ids) or a.style_guide_id = any(ids) or a.season_code_id = any(ids)
    union all select 1 from dflow_prod.artists ar where ar.art_source_id = any(ids) or ar.artist_type_id = any(ids)
    union all select 1 from dflow_prod."ProductNickname" pn where pn.art_source_id_fk = any(ids) or pn.artist_id_fk = any(ids) or pn.construction_id_fk = any(ids) or pn.demographic_id_fk = any(ids) or pn.feature_id_fk = any(ids) or pn.group_id_fk = any(ids) or pn.licensor_id_fk = any(ids) or pn.material_id_fk = any(ids) or pn.property_id_fk = any(ids) or pn.size_id_fk = any(ids) or pn.sub_format_id_fk = any(ids) or pn.treatment_id_fk = any(ids)
    union all select 1 from core.mg_category_merch_group cm where cm.merch_group_mg_id = any(ids)
    union all select 1 from core."mgCodeRequestCode" rc where rc.merch_group_id = any(ids)
  ) refs;
  if ref_cnt <> 0 then
    raise exception '#118 undo second links: the rows are referenced (% time(s)); refusing', ref_cnt;
  end if;

  delete from dflow_prod."merchGroup" where mg_id = any(ids) and "createdUser" = mark;
  get diagnostics n = row_count;
  if n <> 11 then
    raise exception '#118 undo second links: expected 11 removed rows, got %', n;
  end if;
end $$;
