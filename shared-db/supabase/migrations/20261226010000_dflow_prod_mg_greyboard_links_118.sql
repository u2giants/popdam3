-- Claim (see PR "Work issue" line). DATA ONLY, PRODUCTION SCHEMA dflow_prod, no structure change.
-- popcre/designflow-data-syncing#118: mirror ColdLion's existing SP001 MG03 codes G "Greyboard Book"
-- and Q "Emb Greyboard" under the MG02 parents where the DesignFlow-only G5/Q5 rows sit today, so
-- the items Jamielynn re-codes from G5/Q5 to G/Q in ColdLion resolve in the nightly sync.
-- No new codes. Owner approval: Albert Hazan, 2026-12-17, "Yes, fix them".
--   SP001 Hard storage > B2 FAUX SHAPED BOX (3179) > G Greyboard Book  (template 3611)
--   SP001 Hard storage > F1 Lift-off        (2788) > Q Emb Greyboard   (template 3613)
-- (G5/Q5's third parent, 3180, does not exist in production, so it gets no link.)
-- Guards: pinned parents must still be active SP001 MG02 rows of that name under 2743 Hard storage;
-- refuses if a G/Q child already exists under the parent; copies the existing SP001 template row;
-- post-check exactly one active, correctly named child per parent.
-- A database that holds neither pinned parent is skipped with a NOTICE; holding one is refused.
-- Marker: "modUser" = 'claude-mg-link-118-20261217'.
-- Rollback (atomic, only while no item uses the rows):
--   begin;
--   do $r$ begin if exists (select 1 from dflow_prod."itemHeader" h join dflow_prod."merchGroup" m
--       on m.mg_id = h.udf_merchgroup03_id where m."modUser" = 'claude-mg-link-118-20261217')
--     then raise exception 'items use the #118 link rows; refusing'; end if; end $r$;
--   delete from dflow_prod."merchGroup" where "modUser" = 'claude-mg-link-118-20261217'
--     and "mgTypeCode" = '03' and parent_id in (3179, 2788);  -- expect 2 rows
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
  mark constant text := 'claude-mg-link-118-20261217';
begin
  if to_regclass('dflow_prod."merchGroup"') is null then
    raise notice '#118 greyboard links: dflow_prod."merchGroup" absent; nothing to do';
    return;
  end if;

  select count(*) into present from dflow_prod."merchGroup" where mg_id in (3179, 2788);
  if present = 0 then
    raise notice '#118 greyboard links: neither pinned DesignFlow production parent exists here; skipped';
    return;
  elsif present <> 2 then
    raise exception '#118 greyboard links: only % of 2 pinned parents exist; refusing', present;
  end if;

  for spec in
    select * from (values
      (3179, 'FAUX SHAPED BOX', 'G', 'Greyboard Book', 3611),
      (2788, 'Lift-off',        'Q', 'Emb Greyboard',  3613)
    ) v(pid, mg02, code, descr, tpl_id)
  loop
    select m2.mg_id into par
      from dflow_prod."merchGroup" m2
     where m2.mg_id = spec.pid and m2."divisionCode_fk" = 'SP001' and m2."mgTypeCode" = '02'
       and m2.is_active and trim(m2.mg_desc) = spec.mg02 and m2.parent_id = 2743
       for update of m2;
    if not found then
      raise exception '#118 greyboard links: parent % is no longer active SP001 %; refusing', spec.pid, spec.mg02;
    end if;

    if exists (select 1 from dflow_prod."merchGroup" where parent_id = spec.pid and "mgTypeCode" = '03' and mg_code = spec.code) then
      raise exception '#118 greyboard links: parent % already has a % child; refusing', spec.pid, spec.code;
    end if;

    select * into tpl from dflow_prod."merchGroup"
     where mg_id = spec.tpl_id and "divisionCode_fk" = 'SP001' and "mgTypeCode" = '03'
       and mg_code = spec.code and trim(mg_desc) = spec.descr and is_active;
    if not found then
      raise exception '#118 greyboard links: template % is not active SP001 % %; refusing', spec.tpl_id, spec.code, spec.descr;
    end if;

    insert into dflow_prod."merchGroup"
      (mg_code, mg_desc, "ItemNoCode", "mgTypeCode", "createdTime", "createdUser", "modTime", "modUser",
       "companyCode_fk", "divisionCode_fk", "divisionCode_id_fk", "companyCode_id_fk", is_active, parent_id,
       "mgCode2", "mgCategory")
    values
      (tpl.mg_code, tpl.mg_desc, tpl."ItemNoCode", '03', tpl."createdTime", tpl."createdUser", tpl."modTime", mark,
       tpl."companyCode_fk", 'SP001', tpl."divisionCode_id_fk", tpl."companyCode_id_fk", true, spec.pid,
       tpl."mgCode2", tpl."mgCategory");

    select count(*) into n from dflow_prod."merchGroup"
     where parent_id = spec.pid and "mgTypeCode" = '03' and mg_code = spec.code and is_active and trim(mg_desc) = spec.descr;
    if n <> 1 then
      raise exception '#118 greyboard links: post-check parent % has % active % children', spec.pid, n, spec.code;
    end if;
  end loop;
end $$;
