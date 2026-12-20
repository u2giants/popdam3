-- derived-from: none
-- Claim #7891 (popcre/designflow-backend#937): move the id counters of
-- plm."GridViewState" and plm."GridChildrenLayoutOrder" past their highest stored
-- ids. DesignFlow NON-PRODUCTION project only (sandbox and develop share it);
-- never shared preview or production.
--
-- Why: next ids were 22 and 3 while the highest were 25 and 50 (read live,
-- read-only, 2026-12-20), so saving a new view fails with a duplicate id.
-- plm."itemDetail" is left alone: the ColdLion sync supplies its ids.
--
-- Forward only: no counter moves back, no row changes. Re-running is a no-op.
-- Rollback: none needed (skipped ids are harmless).
--
-- catalog-verification: no-op sequence positions only; the last block raises if a counter is still behind its table.

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7891/20261226014302 self-check: schema dflow_prod exists here; DesignFlow non-production only'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regclass('plm."GridViewState"') is null or to_regclass('plm."GridViewState_id_seq"') is null
     or to_regclass('plm."GridChildrenLayoutOrder"') is null
     or to_regclass('plm."GridChildrenLayoutOrder_id_seq"') is null then
    raise exception '#7891/20261226014302 self-check: a saved-view table or its counter is missing'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  -- No table lock: while a counter is behind, it can only hand out ids below the highest.
  perform setval('plm."GridViewState_id_seq"'::regclass, (select max(id) from plm."GridViewState"), true)
  from plm."GridViewState_id_seq" s
  where (select max(id) from plm."GridViewState") >= s.last_value + s.is_called::int;

  perform setval('plm."GridChildrenLayoutOrder_id_seq"'::regclass, (select max(id) from plm."GridChildrenLayoutOrder"), true)
  from plm."GridChildrenLayoutOrder_id_seq" s
  where (select max(id) from plm."GridChildrenLayoutOrder") >= s.last_value + s.is_called::int;

  if (select max(id) from plm."GridViewState")
     >= (select last_value + is_called::int from plm."GridViewState_id_seq") then
    raise exception '#7891/20261226014302: plm."GridViewState_id_seq" is still behind its table';
  end if;
  if (select max(id) from plm."GridChildrenLayoutOrder")
     >= (select last_value + is_called::int from plm."GridChildrenLayoutOrder_id_seq") then
    raise exception '#7891/20261226014302: plm."GridChildrenLayoutOrder_id_seq" is still behind its table';
  end if;
end $$;
