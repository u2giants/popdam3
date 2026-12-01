-- derived-from: none
-- Claim popcre/shared-db#7335. Work issues popcre/designflow-item-master#205 and
-- popcre/shared-db#6198 (plan plan_merch-group-environment-parity.md step 3.2
-- post-retention drop).
-- REISSUE of 20261225153610 (refused by the sandbox route in run 46549383438:
-- its self-check named dflow_prod together with live schema dflow). Same objects;
-- the dflow_prod check is now its own isolated block with zero mention of live
-- schemas, matching 20261225152607.
-- DesignFlow NON-PRODUCTION ONLY: project xupnyeifmpsacrqahwwm. Never applied
-- to shared preview or shared production; refuses wherever dflow_prod exists.
--
-- Why: 20261113040728 renamed non-production core."merchGroup" and
-- core."merchGroupHeaders" to *_retired_20261112 on 2026-11-12 11:49:39 PM EST.
-- After the 14-day retention window (elapsed 2026-11-26 11:50 PM EST) and
-- verified quiet reads/zero external dependents, drop both retired tables
-- restrictively (never CASCADE).
-- Not touched: dflow."merchGroup", dflow."merchGroupHeaders",
-- core."merchGroup_11112026", or production *_retired_20261115.
-- Rollback: restore from the scoped pre-drop archive recorded on #205 / #6198
-- (~/.local/share/retained-merch-6198/ on edge-dev3; 4,493 groups + 47 headers).

begin;
set local lock_timeout = '5s';
set local statement_timeout = '5min';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#205/20261225153710 self-check: schema dflow_prod exists here — this is not the standalone sandbox'
      using errcode = 'feature_not_supported';
  end if;
end
$$;

do $$
begin
  if to_regclass('dflow."merchGroup"') is null or to_regclass('dflow."merchGroupHeaders"') is null then
    raise exception '#205/20261225153710 self-check: live dflow."merchGroup" / "merchGroupHeaders" missing — refuse'
      using errcode = 'feature_not_supported';
  end if;
end
$$;

do $deps$
declare
  v_mg regclass := to_regclass('core."merchGroup_retired_20261112"');
  v_hdr regclass := to_regclass('core."merchGroupHeaders_retired_20261112"');
  n bigint;
begin
  if v_mg is null and v_hdr is null then
    raise notice '#205/20261225153710: both 20261112 retired copies already absent; no-op';
    return;
  end if;
  if v_mg is null or v_hdr is null then
    raise exception '#205/20261225153710: partial 20261112 retired pair (mg=%, hdr=%); refuse', v_mg, v_hdr
      using errcode = 'undefined_table';
  end if;

  lock table core."merchGroup_retired_20261112", core."merchGroupHeaders_retired_20261112" in access exclusive mode;

  select count(*) into n
  from pg_constraint
  where contype = 'f'
    and confrelid in (v_mg, v_hdr)
    and conrelid not in (v_mg, v_hdr);
  if n <> 0 then
    raise exception '#205/20261225153710: % inbound foreign key(s) still reference the 20261112 retired copies; refuse', n
      using errcode = 'dependent_objects_still_exist';
  end if;

  select count(*) into n
  from pg_depend d
  join pg_rewrite r on r.oid = d.objid
  where d.classid = 'pg_rewrite'::regclass
    and d.refclassid = 'pg_class'::regclass
    and d.refobjid in (v_mg, v_hdr)
    and r.ev_class not in (v_mg, v_hdr);
  if n <> 0 then
    raise exception '#205/20261225153710: % view(s) still depend on the 20261112 retired copies; refuse', n
      using errcode = 'dependent_objects_still_exist';
  end if;

  select count(*) into n
  from pg_trigger
  where not tgisinternal
    and tgrelid in (v_mg, v_hdr);
  if n <> 0 then
    raise exception '#205/20261225153710: % user trigger(s) attached to the 20261112 retired copies; refuse', n
      using errcode = 'dependent_objects_still_exist';
  end if;
end
$deps$;

drop table if exists core."merchGroup_retired_20261112" restrict;
drop table if exists core."merchGroupHeaders_retired_20261112" restrict;

commit;
