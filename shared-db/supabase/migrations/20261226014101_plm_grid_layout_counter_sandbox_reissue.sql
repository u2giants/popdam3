-- derived-from: none
-- Claim #7881 (popcre/designflow-backend#937): move the plm."GridLayout" id counter
-- plm."RFQLayout_id_seq" past the highest stored id. DesignFlow NON-PRODUCTION
-- project only (sandbox and develop share it); never shared preview or production.
--
-- Reissue of 20261226014001, never applied anywhere: the sandbox route refused it (run
-- 50640818860) because one self-check named both the production schema and plm.
-- The checks are split here; the counter statement is identical.
--
-- Why: the counter stood at 2280 while the highest id was 2336 (read live,
-- read-only, 2026-12-20), so saving any new grid layout failed with a duplicate
-- id. Production's counter is already past its highest id and is not touched.
--
-- Forward only: the counter never moves back, no row is read out or changed.
-- Re-running is a no-op. Rollback: none needed (skipped ids are harmless).
--
-- catalog-verification: no-op sequence position only; the block raises if the counter is still behind its table.

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#7881/20261226014101 self-check: schema dflow_prod exists here; DesignFlow non-production only'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regclass('plm."GridLayout"') is null or to_regclass('plm."RFQLayout_id_seq"') is null then
    raise exception '#7881/20261226014101 self-check: plm."GridLayout" or its counter is missing'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  -- No table lock: while the counter is behind, it can only hand out ids below the highest.
  perform setval('plm."RFQLayout_id_seq"'::regclass, (select max(id) from plm."GridLayout"), true)
  from plm."RFQLayout_id_seq" s
  where (select max(id) from plm."GridLayout") >= s.last_value + s.is_called::int;

  if (select max(id) from plm."GridLayout")
     >= (select last_value + is_called::int from plm."RFQLayout_id_seq") then
    raise exception '#7881/20261226014101: plm."RFQLayout_id_seq" is still behind plm."GridLayout"';
  end if;
end $$;
