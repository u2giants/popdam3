-- popcre/designflow-item-master#205 / popcre/shared-db#6198 (claim #7339)
-- Drop the dated November 15 production retained copies after the 14-day retention
-- floor (2026-11-29 10:47 AM EST), verified scoped archive + restore, and zero
-- remaining references in Item Master, pg_cron, or pg_stat_statements.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '5min';

do $guard$
declare
  v_mg regclass := to_regclass('core."merchGroup_retired_20261115"');
  v_hdr regclass := to_regclass('core."merchGroupHeaders_retired_20261115"');
  v_inbound_fk_count bigint;
  v_view_dep_count bigint;
  v_trigger_count bigint;
  v_proc_dep_count bigint;
  v_proc_src_count bigint;
  v_pub_count bigint;
  v_policy_count bigint;
  v_policy_expr_count bigint;
  v_cron_count bigint;
begin
  if v_mg is null and v_hdr is null then
    raise notice 'Production retired tables core."merchGroup_retired_20261115" and core."merchGroupHeaders_retired_20261115" are already absent; no-op.';
    return;
  end if;

  if v_mg is null or v_hdr is null then
    raise exception 'Refusing partial production retired-copy drop: both core."merchGroup_retired_20261115" and core."merchGroupHeaders_retired_20261115" must be present together.'
      using errcode = 'undefined_table';
  end if;

  if to_regnamespace('dflow_prod') is null
     or to_regclass('dflow_prod."merchGroup"') is null
     or to_regclass('dflow_prod."merchGroupHeaders"') is null then
    raise exception 'Refusing production retired-copy drop outside production/preview: dflow_prod."merchGroup" and dflow_prod."merchGroupHeaders" must exist.'
      using errcode = 'feature_not_supported';
  end if;

  if current_date < date '2026-11-29'
     or (now() at time zone 'America/New_York') < timestamp '2026-11-29 10:47:00' then
    raise exception 'Refusing production retired-copy drop before 14-day retention floor (2026-11-29 10:47 AM EST).'
      using errcode = 'check_violation';
  end if;

  lock table core."merchGroup_retired_20261115", core."merchGroupHeaders_retired_20261115" in access exclusive mode;

  select count(*)
  into v_inbound_fk_count
  from pg_constraint c
  where c.contype = 'f'
    and c.confrelid in (v_mg, v_hdr)
    and c.conrelid not in (v_mg, v_hdr);

  if v_inbound_fk_count <> 0 then
    raise exception 'Refusing drop: % external foreign key(s) still reference retired November 15 core merchGroup tables.', v_inbound_fk_count
      using errcode = 'dependent_objects_still_exist';
  end if;

  select count(distinct cl.oid)
  into v_view_dep_count
  from pg_depend d
  join pg_rewrite r
    on r.oid = d.objid
   and d.classid = 'pg_rewrite'::regclass
  join pg_class cl
    on cl.oid = r.ev_class
  where d.refclassid = 'pg_class'::regclass
    and d.refobjid in (v_mg, v_hdr)
    and cl.relkind in ('v', 'm');

  if v_view_dep_count <> 0 then
    raise exception 'Refusing drop: % view/matview(s) still depend on retired November 15 core merchGroup tables.', v_view_dep_count
      using errcode = 'dependent_objects_still_exist';
  end if;

  select count(*)
  into v_trigger_count
  from pg_trigger t
  where t.tgrelid in (v_mg, v_hdr)
    and not t.tgisinternal;

  if v_trigger_count <> 0 then
    raise exception 'Refusing drop: % non-internal trigger(s) still attached to retired November 15 core merchGroup tables.', v_trigger_count
      using errcode = 'dependent_objects_still_exist';
  end if;

  select count(*)
  into v_proc_dep_count
  from pg_depend d
  where d.refclassid = 'pg_class'::regclass
    and d.refobjid in (v_mg, v_hdr)
    and d.classid = 'pg_proc'::regclass;

  if v_proc_dep_count <> 0 then
    raise exception 'Refusing drop: % function/procedure(s) have catalog dependencies on retired November 15 core merchGroup tables.', v_proc_dep_count
      using errcode = 'dependent_objects_still_exist';
  end if;

  select count(*)
  into v_proc_src_count
  from pg_proc p
  where p.prosrc ~* 'merchGroup(Headers)?_retired_20261115'
    and not exists (
      select 1
      from pg_depend d
      where d.classid = 'pg_proc'::regclass
        and d.objid = p.oid
        and d.deptype = 'e'
    );

  if v_proc_src_count <> 0 then
    raise exception 'Refusing drop: % routine body(ies) reference retired November 15 core merchGroup tables.', v_proc_src_count
      using errcode = 'dependent_objects_still_exist';
  end if;

  select count(*)
  into v_pub_count
  from pg_publication_tables pt
  where pt.schemaname = 'core'
    and pt.tablename in ('merchGroup_retired_20261115', 'merchGroupHeaders_retired_20261115');

  if v_pub_count <> 0 then
    raise exception 'Refusing drop: % publication membership(s) include retired November 15 core merchGroup tables.', v_pub_count
      using errcode = 'dependent_objects_still_exist';
  end if;

  select count(*)
  into v_policy_count
  from pg_policy pol
  where pol.polrelid in (v_mg, v_hdr);

  if v_policy_count <> 0 then
    raise exception 'Refusing drop: % RLS policy(ies) attached to retired November 15 core merchGroup tables.', v_policy_count
      using errcode = 'dependent_objects_still_exist';
  end if;

  select count(*)
  into v_policy_expr_count
  from pg_policies pol
  where coalesce(pol.qual, '') ~* 'merchGroup(Headers)?_retired_20261115'
     or coalesce(pol.with_check, '') ~* 'merchGroup(Headers)?_retired_20261115';

  if v_policy_expr_count <> 0 then
    raise exception 'Refusing drop: % external RLS policy expression(s) reference retired November 15 core merchGroup tables.', v_policy_expr_count
      using errcode = 'dependent_objects_still_exist';
  end if;

  if to_regclass('cron.job') is not null then
    select count(*)
    into v_cron_count
    from cron.job j
    where j.command ~* 'merchGroup(Headers)?_retired_20261115';

    if v_cron_count <> 0 then
      raise exception 'Refusing drop: % pg_cron job(s) reference retired November 15 core merchGroup tables.', v_cron_count
        using errcode = 'dependent_objects_still_exist';
    end if;
  end if;
end
$guard$;

drop table if exists core."merchGroup_retired_20261115" restrict;
drop table if exists core."merchGroupHeaders_retired_20261115" restrict;

commit;
