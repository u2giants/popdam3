-- Claim (see PR "Work issue" line). DATA ONLY, PRODUCTION SCHEMA dflow_prod, no structure change.
-- popcre/designflow-data-syncing#118: two owner-approved MG03 placements in the DesignFlow merch-group
-- tree (Albert Hazan "Yes, go ahead", designflow-data-syncing#118 comment 7785830474; plan in comment
-- 7537969985, 2026-12-08 9:25 PM EST):
--   CW001 and EH001: Wall > Stretched/Box > Fabric > N1 Specialty Fabric
--   CW001 and EH001: Wall > Plaque > Plain > G6 Glass
-- The direct production write was refused because the backend login has no INSERT on
-- dflow_prod."merchGroup" (#118 comment 7786497198); this migration is the governed route.
-- Guards: pinned parents 2521/2494 (CW001) and 3280/3248 (EH001) must still be the active
-- Wall > Stretched/Box > Fabric and Wall > Plaque > Plain rows; refuses if an N1/G6 child already
-- exists under the parent; copies code/name/category from the existing same-division Wall template
-- (4270, 4275, 4271, 4276); post-check exactly one active, correctly named child per parent.
-- A database that holds none of the four pinned parents (shared preview without DesignFlow
-- production rows) is skipped with a NOTICE; holding only some of them is refused.
-- Marker: "modUser" = 'claude-mg-link-118-20261208'.
-- Rollback (atomic, only while no item uses the rows):
--   begin;
--   do $r$ begin if exists (select 1 from dflow_prod."itemHeader" h join dflow_prod."merchGroup" m
--       on m.mg_id = h.udf_merchgroup03_id where m."modUser" = 'claude-mg-link-118-20261208')
--     then raise exception 'items use the #118 link rows; refusing'; end if; end $r$;
--   delete from dflow_prod."merchGroup" where "modUser" = 'claude-mg-link-118-20261208'
--     and "mgTypeCode" = '03' and parent_id in (2521, 2494, 3280, 3248);  -- expect 4 rows
--   commit;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
declare
  spec record;
  par record;
  tpl record;
  present int;
  n int;
  mark constant text := 'claude-mg-link-118-20261208';
begin
  if to_regclass('dflow_prod."merchGroup"') is null then
    raise notice '#118 wall links: dflow_prod."merchGroup" absent; nothing to do';
    return;
  end if;

  select count(*) into present from dflow_prod."merchGroup" where mg_id in (2521, 2494, 3280, 3248);
  if present = 0 then
    raise notice '#118 wall links: none of the pinned DesignFlow production parents exist here; skipped';
    return;
  elsif present <> 4 then
    raise exception '#118 wall links: only % of 4 pinned parents exist; refusing', present;
  end if;

  for spec in
    select * from (values
      ('CW001', 2521, 'Stretched/Box', 'Fabric', 'N1', 'Specialty Fabric', 4270),
      ('CW001', 2494, 'Plaque',        'Plain',  'G6', 'Glass',            4275),
      ('EH001', 3280, 'Stretched/Box', 'Fabric', 'N1', 'Specialty Fabric', 4271),
      ('EH001', 3248, 'Plaque',        'Plain',  'G6', 'Glass',            4276)
    ) v(div, pid, mg01, mg02, code, descr, tpl_id)
  loop
    select m2.mg_id into par
      from dflow_prod."merchGroup" m2
      join dflow_prod."merchGroup" m1 on m1.mg_id = m2.parent_id
     where m2.mg_id = spec.pid and m2."divisionCode_fk" = spec.div and m2."mgTypeCode" = '02'
       and m2.is_active and trim(m2.mg_desc) = spec.mg02
       and m1."mgTypeCode" = '01' and m1.is_active and m1."mgCategory" = 'Wall' and trim(m1.mg_desc) = spec.mg01
       for update of m2;
    if not found then
      raise exception '#118 wall links: parent % is no longer active %>% in %; refusing', spec.pid, spec.mg01, spec.mg02, spec.div;
    end if;

    if exists (select 1 from dflow_prod."merchGroup" where parent_id = spec.pid and "mgTypeCode" = '03' and mg_code = spec.code) then
      raise exception '#118 wall links: parent % already has an % child; refusing', spec.pid, spec.code;
    end if;

    select * into tpl from dflow_prod."merchGroup"
     where mg_id = spec.tpl_id and "divisionCode_fk" = spec.div and "mgTypeCode" = '03'
       and mg_code = spec.code and trim(mg_desc) = spec.descr and "mgCategory" = 'Wall';
    if not found then
      raise exception '#118 wall links: template % is not % % % Wall; refusing', spec.tpl_id, spec.div, spec.code, spec.descr;
    end if;

    insert into dflow_prod."merchGroup"
      (mg_code, mg_desc, "ItemNoCode", "mgTypeCode", "createdTime", "createdUser", "modTime", "modUser",
       "companyCode_fk", "divisionCode_fk", "divisionCode_id_fk", "companyCode_id_fk", is_active, parent_id,
       "mgCode2", "mgCategory")
    values
      (tpl.mg_code, tpl.mg_desc, tpl."ItemNoCode", '03', tpl."createdTime", tpl."createdUser", tpl."modTime", mark,
       tpl."companyCode_fk", spec.div, tpl."divisionCode_id_fk", tpl."companyCode_id_fk", true, spec.pid,
       tpl."mgCode2", tpl."mgCategory");

    select count(*) into n from dflow_prod."merchGroup"
     where parent_id = spec.pid and "mgTypeCode" = '03' and mg_code = spec.code and is_active and trim(mg_desc) = spec.descr;
    if n <> 1 then
      raise exception '#118 wall links: post-check parent % has % active % children', spec.pid, n, spec.code;
    end if;
  end loop;
end $$;
