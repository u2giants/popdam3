-- Claim: https://github.com/popcre/shared-db/issues/8701 (see PR "Work issue" line).
-- DATA ONLY, PRODUCTION SCHEMA dflow_prod, no structure change.
-- popcre/designflow-data-syncing#118: owner-approved DesignFlow merch-group parent-child tree
-- updates (Q18: Albert Hazan Dec 28, 2026; Q11: Albert Hazan Dec 29, 2026). No new ColdLion codes.
--
-- 11 guarded inserts (all codes already active in ColdLion, same division and category):
--   CW001 A Stretched/Box > A2 Canvas                (2493) > N4  Natural             (tpl 2672, parent 2513)
--   EH001 A Stretched/Box > A2 Canvas                (3250) > N4  Natural             (tpl 3434, parent 3496)
--   CW001 A Stretched/Box > M1 MDF                   (2539) > 11  Foil                (tpl 2580, parent 2493)
--   EH001 A Stretched/Box > M1 MDF                   (3299) > 11  Foil                (tpl 3340, parent 3250)
--   CW001 A Stretched/Box > M1 MDF                   (2539) > 81  Other Embellishment (tpl 2586, parent 2493)
--   EH001 A Stretched/Box > M1 MDF                   (3299) > 81  Other Embellishment (tpl 3346, parent 3250)
--   CW001 B Framed        > G1 Glass                 (2525) > 01  None                (tpl 2577, parent 2493)
--   EH001 B Framed        > G1 Glass                 (3284) > 01  None                (tpl 3337, parent 3250)
--   CW001 B Framed        > F3 Stretched in Floating (2523) > M11 Metallic            (tpl 4354, parent 4348)
--   EH001 B Framed        > F3 Stretched in Floating (3282) > M11 Metallic            (tpl 4387, parent 4378)
--   SP001 T Desk acc      > C1 Perpetual calendar    (2773) > S1  Metal               (tpl 2974, parent 2812)
--
-- 2 guarded unlinks (set parent_id = NULL, is_active = false; NEVER modUser = 'coldlion-sync-retired'):
--   CW001 B Framed > B2 Fabric (2499) > C9 Cross-Stitch (4411); active twin 4352 (parent 2521) stays active
--   EH001 B Framed > B2 Fabric (3257) > C9 Cross-Stitch (4412); active twin 4384 (parent 3280) stays active
--
-- Marker: "createdUser"/"modUser" = 'antigravity-mg-118-q18-q11-20261230' (fresh UTC varchar timestamps).
-- Rollback (atomic; only while no table references the 11 inserted rows and 4411/4412 remain unlinked):
--   begin;
--   lock table dflow_prod."itemHeader", dflow_prod."merchGroup",
--     dflow_prod.mg_combination_description, dflow_prod.mg_combination_description_history,
--     dflow_prod.item_description_parts, dflow_prod.mg_parent_intent,
--     dflow_prod.art_piece, dflow_prod.artists, dflow_prod."ProductNickname",
--     core.mg_category_merch_group, core."mgCodeRequestCode"
--     in share row exclusive mode;
--   do $r$
--   declare
--     mark constant text := 'antigravity-mg-118-q18-q11-20261230';
--     ts constant text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
--     n int;
--     ref_cnt bigint;
--     ins_ids int[];
--   begin
--     select array_agg(mg_id order by mg_id) into ins_ids
--       from dflow_prod."merchGroup"
--      where "createdUser" = mark and "modUser" = mark and "mgTypeCode" = '03'
--        and (parent_id, mg_code, "divisionCode_fk") in (
--          (2493, 'N4', 'CW001'), (3250, 'N4', 'EH001'),
--          (2539, '11', 'CW001'), (3299, '11', 'EH001'),
--          (2539, '81', 'CW001'), (3299, '81', 'EH001'),
--          (2525, '01', 'CW001'), (3284, '01', 'EH001'),
--          (2523, 'M11', 'CW001'), (3282, 'M11', 'EH001'),
--          (2773, 'S1', 'SP001')
--        );
--     if coalesce(array_length(ins_ids, 1), 0) <> 11 then
--       raise exception 'expected exactly 11 exact marked inserted rows, found %', coalesce(array_length(ins_ids, 1), 0);
--     end if;
--     select count(*) into ref_cnt from (
--       select 1 from dflow_prod."itemHeader" h where
--         h.udf_merchgroup01_id = any(ins_ids) or h.udf_merchgroup02_id = any(ins_ids)
--         or h.udf_merchgroup03_id = any(ins_ids) or h.udf_merchgroup04_id = any(ins_ids)
--         or h.udf_merchgroup05_fk_id = any(ins_ids) or h.udf_merchgroup06_fk_id = any(ins_ids)
--         or h.udf_merchgroup07_fk_id = any(ins_ids) or h.udf_merchgroup08_fk_id = any(ins_ids)
--         or h.udf_merchgroup09_fk_id = any(ins_ids) or h.udf_merchgroup10_fk_id = any(ins_ids)
--         or h.udf_merchgroup15_fk_id = any(ins_ids)
--       union all select 1 from dflow_prod."merchGroup" m where m.parent_id = any(ins_ids)
--       union all select 1 from dflow_prod.mg_combination_description c where c.mg01_id = any(ins_ids) or c.mg02_id = any(ins_ids) or c.mg03_id = any(ins_ids)
--       union all select 1 from dflow_prod.mg_combination_description_history ch where ch.mg01_id = any(ins_ids) or ch.mg02_id = any(ins_ids) or ch.mg03_id = any(ins_ids)
--       union all select 1 from dflow_prod.item_description_parts p where p.mg01_id = any(ins_ids) or p.mg02_id = any(ins_ids) or p.mg03_id = any(ins_ids)
--       union all select 1 from dflow_prod.mg_parent_intent i where i.parent_mg_id = any(ins_ids) or i.placed_mg_id = any(ins_ids)
--       union all select 1 from dflow_prod.art_piece a where a.age_group_id = any(ins_ids) or a.art_source_id = any(ins_ids) or a.art_type_id = any(ins_ids) or a.artist_id = any(ins_ids) or a.big_theme_id = any(ins_ids) or a.licensor_id = any(ins_ids) or a.little_theme_id = any(ins_ids) or a.property_id = any(ins_ids) or a.style_guide_id = any(ins_ids) or a.season_code_id = any(ins_ids)
--       union all select 1 from dflow_prod.artists ar where ar.art_source_id = any(ins_ids) or ar.artist_type_id = any(ins_ids)
--       union all select 1 from dflow_prod."ProductNickname" pn where pn.art_source_id_fk = any(ins_ids) or pn.artist_id_fk = any(ins_ids) or pn.construction_id_fk = any(ins_ids) or pn.demographic_id_fk = any(ins_ids) or pn.feature_id_fk = any(ins_ids) or pn.group_id_fk = any(ins_ids) or pn.licensor_id_fk = any(ins_ids) or pn.material_id_fk = any(ins_ids) or pn.property_id_fk = any(ins_ids) or pn.size_id_fk = any(ins_ids) or pn.sub_format_id_fk = any(ins_ids) or pn.treatment_id_fk = any(ins_ids)
--       union all select 1 from core.mg_category_merch_group cm where cm.merch_group_mg_id = any(ins_ids)
--       union all select 1 from core."mgCodeRequestCode" rc where rc.merch_group_id = any(ins_ids)
--     ) refs;
--     if ref_cnt <> 0 then
--       raise exception 'inserted rows are referenced (% row(s)); refusing rollback', ref_cnt;
--     end if;
--     if (select count(*) from dflow_prod."merchGroup"
--          where mg_id in (4411, 4412) and parent_id is null and is_active is false and "modUser" = mark) <> 2 then
--       raise exception 'rows 4411/4412 no longer match unlinked marker state; refusing rollback';
--     end if;
--     if exists (select 1 from dflow_prod."merchGroup"
--                 where parent_id in (2499, 3257) and "mgTypeCode" = '03'
--                   and (mg_code = 'C9' or trim(mg_desc) = 'Cross-Stitch')) then
--       raise exception 'parent 2499 or 3257 already has a C9/Cross-Stitch child; refusing rollback';
--     end if;
--     delete from dflow_prod."merchGroup" where mg_id = any(ins_ids);
--     get diagnostics n = row_count;
--     if n <> 11 then raise exception 'expected 11 deleted rows, got %', n; end if;
--     update dflow_prod."merchGroup"
--        set parent_id = case mg_id when 4411 then 2499 when 4412 then 3257 end,
--            is_active = true,
--            "modTime" = ts
--      where mg_id in (4411, 4412) and parent_id is null and is_active is false and "modUser" = mark;
--     get diagnostics n = row_count;
--     if n <> 2 then raise exception 'expected 2 restored rows, got %', n; end if;
--   end $r$;
--   commit;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
declare
  spec record;
  u record;
  tpl record;
  present int;
  n int;
  ref_cnt bigint;
  mark constant text := 'antigravity-mg-118-q18-q11-20261230';
  ts constant text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if to_regclass('dflow_prod."merchGroup"') is null then
    raise notice '#118 Q18+Q11: dflow_prod."merchGroup" absent; nothing to do';
    return;
  end if;

  select count(*) into present
    from dflow_prod."merchGroup"
   where mg_id in (2493, 3250, 2539, 3299, 2525, 3284, 2523, 3282, 2773, 2499, 3257, 4411, 4412);
  if present = 0 then
    raise notice '#118 Q18+Q11: none of the 13 pinned DesignFlow production rows exist here; skipped';
    return;
  elsif present <> 13 then
    raise exception '#118 Q18+Q11: only % of 13 pinned rows exist; refusing', present;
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
    raise exception '#118 Q18+Q11: one or more required production reference tables are absent; refusing';
  end if;

  -- Part 1: 11 guarded inserts (10 Q18 Wall links + 1 Q11 SP001 Workspace link).
  for spec in
    select * from (values
      ('CW001', 2462, 'A', 2493, 'A2', 'Canvas',                'N4',  'N', 'Natural',             'Wall',      2672, 2513),
      ('EH001', 3219, 'A', 3250, 'A2', 'Canvas',                'N4',  'N', 'Natural',             'Wall',      3434, 3496),
      ('CW001', 2462, 'A', 2539, 'M1', 'MDF',                   '11',  '1', 'Foil',                'Wall',      2580, 2493),
      ('EH001', 3219, 'A', 3299, 'M1', 'MDF',                   '11',  '1', 'Foil',                'Wall',      3340, 3250),
      ('CW001', 2462, 'A', 2539, 'M1', 'MDF',                   '81',  '8', 'Other Embellishment', 'Wall',      2586, 2493),
      ('EH001', 3219, 'A', 3299, 'M1', 'MDF',                   '81',  '8', 'Other Embellishment', 'Wall',      3346, 3250),
      ('CW001', 2463, 'B', 2525, 'G1', 'Glass',                 '01',  '0', 'None',                'Wall',      2577, 2493),
      ('EH001', 3220, 'B', 3284, 'G1', 'Glass',                 '01',  '0', 'None',                'Wall',      3337, 3250),
      ('CW001', 2463, 'B', 2523, 'F3', 'Stretched in Floating', 'M11', 'M', 'Metallic',            'Wall',      4354, 4348),
      ('EH001', 3220, 'B', 3282, 'F3', 'Stretched in Floating', 'M11', 'M', 'Metallic',            'Wall',      4387, 4378),
      ('SP001', 2747, 'T', 2773, 'C1', 'Perpetual calendar',    'S1',  'S', 'Metal',               'Workspace', 2974, 2812)
    ) v(div, mg01_id, mg01_code, pid, mg02_code, mg02, code, code2, descr, cat, tpl_id, tpl_pid)
  loop
    perform 1
      from dflow_prod."merchGroup" m2
      join dflow_prod."merchGroup" m1 on m1.mg_id = m2.parent_id
     where m2.mg_id = spec.pid
       and m2."companyCode_fk" = 'EDGEHOME'
       and m2."divisionCode_fk" = spec.div
       and m2."mgTypeCode" = '02'
       and m2.mg_code = spec.mg02_code
       and trim(m2.mg_desc) = spec.mg02
       and m2."mgCategory" = spec.cat
       and m2.is_active is true
       and m1.mg_id = spec.mg01_id
       and m1."companyCode_fk" = 'EDGEHOME'
       and m1."divisionCode_fk" = spec.div
       and m1."mgTypeCode" = '01'
       and m1.mg_code = spec.mg01_code
       and m1."mgCategory" = spec.cat
       and m1.is_active is true
       for update of m2, m1;
    if not found then
      raise exception '#118 Q18+Q11: parent % is no longer active % % % %; refusing',
        spec.pid, spec.div, spec.cat, spec.mg02_code, spec.mg02;
    end if;

    if exists (
      select 1
        from dflow_prod."merchGroup"
       where parent_id = spec.pid
         and "mgTypeCode" = '03'
         and (mg_code = spec.code or trim(mg_desc) = spec.descr)
    ) then
      raise exception '#118 Q18+Q11: parent % already has a % % child; refusing',
        spec.pid, spec.code, spec.descr;
    end if;

    select * into tpl
      from dflow_prod."merchGroup"
     where mg_id = spec.tpl_id
       and parent_id = spec.tpl_pid
       and "companyCode_fk" = 'EDGEHOME'
       and "divisionCode_fk" = spec.div
       and "mgTypeCode" = '03'
       and mg_code = spec.code
       and "mgCode2" = spec.code2
       and "ItemNoCode" = spec.code2
       and trim(mg_desc) = spec.descr
       and "mgCategory" = spec.cat
       and is_active is true
       for share;
    if not found then
      raise exception '#118 Q18+Q11: template % (parent %) is not active % % % (% / %) %; refusing',
        spec.tpl_id, spec.tpl_pid, spec.div, spec.cat, spec.code, spec.code2, spec.code2, spec.descr;
    end if;

    insert into dflow_prod."merchGroup"
      (mg_code, mg_desc, "ItemNoCode", "mgTypeCode", "createdTime", "createdUser", "modTime", "modUser",
       "companyCode_fk", "divisionCode_fk", "divisionCode_id_fk", "companyCode_id_fk", is_active, parent_id,
       "mgCode2", "mgCategory")
    values
      (tpl.mg_code, tpl.mg_desc, tpl."ItemNoCode", '03', ts, mark, ts, mark,
       tpl."companyCode_fk", spec.div, tpl."divisionCode_id_fk", tpl."companyCode_id_fk", true, spec.pid,
       tpl."mgCode2", tpl."mgCategory");

    select count(*) into n
      from dflow_prod."merchGroup"
     where parent_id = spec.pid
       and "mgTypeCode" = '03'
       and mg_code = spec.code
       and "mgCode2" = spec.code2
       and "ItemNoCode" = spec.code2
       and trim(mg_desc) = spec.descr
       and "divisionCode_fk" = spec.div
       and "mgCategory" = spec.cat
       and "createdUser" = mark
       and "modUser" = mark
       and is_active is true;
    if n <> 1 then
      raise exception '#118 Q18+Q11: post-check parent % has % active % children', spec.pid, n, spec.code;
    end if;
  end loop;

  -- Part 2: 2 guarded unlinks (Q18 Framed > Fabric > Cross-Stitch, rows 4411 and 4412).
  -- Target rows are locked FOR UPDATE, updated to parent_id = NULL / is_active = false
  -- (never 'coldlion-sync-retired'), then verified zero-referenced across every live
  -- referencing table in the same transaction so any concurrent insert rolls everything back.
  for u in
    select * from (values
      (4411, 'CW001', 2463, 'B', 2499, 'B2', 'Fabric', 4352, 2521),
      (4412, 'EH001', 3220, 'B', 3257, 'B2', 'Fabric', 4384, 3280)
    ) v(mg_id, div, mg01_id, mg01_code, pid, mg02_code, mg02, twin_id, twin_pid)
  loop
    perform 1
      from dflow_prod."merchGroup" m2
      join dflow_prod."merchGroup" m1 on m1.mg_id = m2.parent_id
     where m2.mg_id = u.pid
       and m2."companyCode_fk" = 'EDGEHOME'
       and m2."divisionCode_fk" = u.div
       and m2."mgTypeCode" = '02'
       and m2.mg_code = u.mg02_code
       and trim(m2.mg_desc) = u.mg02
       and m2."mgCategory" = 'Wall'
       and m2.is_active is true
       and m1.mg_id = u.mg01_id
       and m1."companyCode_fk" = 'EDGEHOME'
       and m1."divisionCode_fk" = u.div
       and m1."mgTypeCode" = '01'
       and m1.mg_code = u.mg01_code
       and m1."mgCategory" = 'Wall'
       and m1.is_active is true
       for share of m2, m1;
    if not found then
      raise exception '#118 Q18+Q11: unlink parent % is no longer active % Wall % %; refusing',
        u.pid, u.div, u.mg02_code, u.mg02;
    end if;

    perform 1
      from dflow_prod."merchGroup" t
     where t.mg_id = u.mg_id
       and t."companyCode_fk" = 'EDGEHOME'
       and t."divisionCode_fk" = u.div
       and t."mgTypeCode" = '03'
       and t.mg_code = 'C9'
       and t."mgCode2" = 'C'
       and t."ItemNoCode" = 'C'
       and trim(t.mg_desc) = 'Cross-Stitch'
       and t."mgCategory" = 'Wall'
       and t.parent_id = u.pid
       and t.is_active is true
       for update of t;
    if not found then
      raise exception '#118 Q18+Q11: unlink target % no longer matches active % Wall C9 Cross-Stitch under %; refusing',
        u.mg_id, u.div, u.pid;
    end if;

    perform 1
      from dflow_prod."merchGroup" tw
     where tw.mg_id = u.twin_id
       and tw."companyCode_fk" = 'EDGEHOME'
       and tw."divisionCode_fk" = u.div
       and tw."mgTypeCode" = '03'
       and tw.mg_code = 'C9'
       and tw."mgCode2" = 'C'
       and trim(tw.mg_desc) = 'Cross-Stitch'
       and tw."mgCategory" = 'Wall'
       and tw.parent_id = u.twin_pid
       and tw.is_active is true
       for share of tw;
    if not found then
      raise exception '#118 Q18+Q11: active twin % under % is missing or inactive; refusing unlink of %',
        u.twin_id, u.twin_pid, u.mg_id;
    end if;

    update dflow_prod."merchGroup"
       set parent_id = null,
           is_active = false,
           "modUser" = mark,
           "modTime" = ts
     where mg_id = u.mg_id
       and parent_id = u.pid
       and is_active is true;
    get diagnostics n = row_count;
    if n <> 1 then
      raise exception '#118 Q18+Q11: expected 1 unlinked row for %, got %', u.mg_id, n;
    end if;

    select count(*) into ref_cnt from (
      select 1 from dflow_prod."itemHeader" h
       where h.udf_merchgroup01_id = u.mg_id or h.udf_merchgroup02_id = u.mg_id
          or h.udf_merchgroup03_id = u.mg_id or h.udf_merchgroup04_id = u.mg_id
          or h.udf_merchgroup05_fk_id = u.mg_id or h.udf_merchgroup06_fk_id = u.mg_id
          or h.udf_merchgroup07_fk_id = u.mg_id or h.udf_merchgroup08_fk_id = u.mg_id
          or h.udf_merchgroup09_fk_id = u.mg_id or h.udf_merchgroup10_fk_id = u.mg_id
          or h.udf_merchgroup15_fk_id = u.mg_id
      union all
      select 1 from dflow_prod."merchGroup" m where m.parent_id = u.mg_id
      union all
      select 1 from dflow_prod.mg_combination_description c
       where c.mg01_id = u.mg_id or c.mg02_id = u.mg_id or c.mg03_id = u.mg_id
      union all
      select 1 from dflow_prod.mg_combination_description_history ch
       where ch.mg01_id = u.mg_id or ch.mg02_id = u.mg_id or ch.mg03_id = u.mg_id
      union all
      select 1 from dflow_prod.item_description_parts p
       where p.mg01_id = u.mg_id or p.mg02_id = u.mg_id or p.mg03_id = u.mg_id
      union all
      select 1 from dflow_prod.mg_parent_intent i
       where i.parent_mg_id = u.mg_id or i.placed_mg_id = u.mg_id
      union all
      select 1 from dflow_prod.art_piece a
       where a.age_group_id = u.mg_id or a.art_source_id = u.mg_id
          or a.art_type_id = u.mg_id or a.artist_id = u.mg_id
          or a.big_theme_id = u.mg_id or a.licensor_id = u.mg_id
          or a.little_theme_id = u.mg_id or a.property_id = u.mg_id
          or a.style_guide_id = u.mg_id or a.season_code_id = u.mg_id
      union all
      select 1 from dflow_prod.artists ar
       where ar.art_source_id = u.mg_id or ar.artist_type_id = u.mg_id
      union all
      select 1 from dflow_prod."ProductNickname" pn
       where pn.art_source_id_fk = u.mg_id or pn.artist_id_fk = u.mg_id
          or pn.construction_id_fk = u.mg_id or pn.demographic_id_fk = u.mg_id
          or pn.feature_id_fk = u.mg_id or pn.group_id_fk = u.mg_id
          or pn.licensor_id_fk = u.mg_id or pn.material_id_fk = u.mg_id
          or pn.property_id_fk = u.mg_id or pn.size_id_fk = u.mg_id
          or pn.sub_format_id_fk = u.mg_id or pn.treatment_id_fk = u.mg_id
      union all
      select 1 from core.mg_category_merch_group cm where cm.merch_group_mg_id = u.mg_id
      union all
      select 1 from core."mgCodeRequestCode" rc where rc.merch_group_id = u.mg_id
    ) refs;
    if ref_cnt <> 0 then
      raise exception '#118 Q18+Q11: row % has % reference(s); refusing unlink', u.mg_id, ref_cnt;
    end if;

    select count(*) into n
      from dflow_prod."merchGroup"
     where mg_id = u.mg_id
       and parent_id is null
       and is_active is false
       and "modUser" = mark;
    if n <> 1 then
      raise exception '#118 Q18+Q11: post-check unlink row % failed (count=%)', u.mg_id, n;
    end if;

    select count(*) into n
      from dflow_prod."merchGroup"
     where mg_id = u.twin_id
       and parent_id = u.twin_pid
       and is_active is true;
    if n <> 1 then
      raise exception '#118 Q18+Q11: post-check active twin % failed (count=%)', u.twin_id, n;
    end if;
  end loop;
end $$;
