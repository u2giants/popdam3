-- derived-from: none
-- #4253, popcre/designflow-data-syncing#356 Phase 4 Group E: archive and drop
-- 4 verified zero-reader, zero-app-grant heavy dead same-name copies in schema
-- plm (3 non-empty tables with 68,434 total rows archived to archive.*_356 with
-- ai_readonly_reader SELECT only; 1 empty table asserted zero rows via static
-- IF EXISTS check and dropped without an empty archive copy).
--
-- Drop order (child before parent):
--   plm.item_prod_order_detail_associations (29043) -> archive.plm_item_prod_order_detail_associations_356
--   plm."ProdOrderDetail" (17550) -> archive.plm_prod_order_detail_356
--   plm."itemDetail" (21841) -> archive.plm_item_detail_356
--   plm."productUserAssignment" (0 rows, no archive copy)
--
-- Sandbox safety: fails closed when schema dflow_prod is absent, because the
-- DesignFlow sandbox uses schema core/plm differently.
-- Rollback (forward fix): recreate any archived table from its archive.*_356 copy.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

do $pre$
declare
  v_targets text[] := array[
    'plm.item_prod_order_detail_associations',
    'plm."ProdOrderDetail"',
    'plm."itemDetail"',
    'plm."productUserAssignment"'
  ];
  v_archives text[] := array[
    'archive.plm_item_prod_order_detail_associations_356',
    'archive.plm_prod_order_detail_356',
    'archive.plm_item_detail_356'
  ];
  v_oids oid[] := array[]::oid[];
  v_t text;
  v_oid oid;
  v_kind char;
  v_bad text;
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#4253/phase4-E: refusing outside dflow_prod shape (sandbox protection)';
  end if;

  foreach v_t in array v_targets loop
    v_oid := to_regclass(v_t);
    if v_oid is null then
      raise exception '#4253/phase4-E preflight: % does not exist', v_t;
    end if;
    select c.relkind into v_kind from pg_catalog.pg_class c where c.oid = v_oid;
    if v_kind <> 'r' then
      raise exception '#4253/phase4-E preflight: % is relkind %, expected r', v_t, v_kind;
    end if;
    select string_agg(distinct coalesce(r.rolname, 'PUBLIC') || ':' || a.privilege_type, ', ')
      into v_bad
    from pg_catalog.pg_class c,
         pg_catalog.aclexplode(coalesce(c.relacl, array[]::aclitem[])) a
    left join pg_catalog.pg_roles r on r.oid = a.grantee
    where c.oid = v_oid
      and coalesce(r.rolname, 'PUBLIC') not in ('postgres', 'ai_readonly_reader', 'supabase_admin', 'service_role');
    if v_bad is not null then
      raise exception '#4253/phase4-E preflight: % has non-admin grants: %', v_t, v_bad;
    end if;
    v_oids := array_append(v_oids, v_oid);
  end loop;

  if exists (select 1 from plm."productUserAssignment") then
    raise exception '#4253/phase4-E preflight: expected 0 rows in plm."productUserAssignment"';
  end if;

  foreach v_t in array v_archives loop
    if to_regclass(v_t) is not null then
      raise exception '#4253/phase4-E preflight: archive target % already exists', v_t;
    end if;
  end loop;

  select string_agg(distinct con.conrelid::regclass::text, ', ') into v_bad
  from pg_catalog.pg_constraint con
  where con.contype = 'f'
    and con.confrelid = any(v_oids)
    and con.conrelid <> all(v_oids);
  if v_bad is not null then
    raise exception '#4253/phase4-E preflight: external FKs reference targets: %', v_bad;
  end if;

  select string_agg(distinct rw.ev_class::regclass::text, ', ') into v_bad
  from pg_catalog.pg_depend d
  join pg_catalog.pg_rewrite rw on d.classid = 'pg_rewrite'::regclass and rw.oid = d.objid
  where d.refobjid = any(v_oids)
    and rw.ev_class <> all(v_oids);
  if v_bad is not null then
    raise exception '#4253/phase4-E preflight: dependent views reference targets: %', v_bad;
  end if;
end $pre$;

create schema if not exists archive;

create table archive.plm_item_prod_order_detail_associations_356 as table plm.item_prod_order_detail_associations;
revoke all on archive.plm_item_prod_order_detail_associations_356 from public, anon, authenticated, service_role;
grant select on archive.plm_item_prod_order_detail_associations_356 to ai_readonly_reader;
comment on table archive.plm_item_prod_order_detail_associations_356 is 'Recoverable copy of plm.item_prod_order_detail_associations, dead same-name copy retired in Phase 4 group E (#4253 / #356).';

create table archive.plm_prod_order_detail_356 as table plm."ProdOrderDetail";
revoke all on archive.plm_prod_order_detail_356 from public, anon, authenticated, service_role;
grant select on archive.plm_prod_order_detail_356 to ai_readonly_reader;
comment on table archive.plm_prod_order_detail_356 is 'Recoverable copy of plm."ProdOrderDetail", dead same-name copy retired in Phase 4 group E (#4253 / #356).';

create table archive.plm_item_detail_356 as table plm."itemDetail";
revoke all on archive.plm_item_detail_356 from public, anon, authenticated, service_role;
grant select on archive.plm_item_detail_356 to ai_readonly_reader;
comment on table archive.plm_item_detail_356 is 'Recoverable copy of plm."itemDetail", dead same-name copy retired in Phase 4 group E (#4253 / #356).';

drop table plm.item_prod_order_detail_associations;
drop table plm."ProdOrderDetail";
drop table plm."itemDetail";
drop table plm."productUserAssignment";

do $post$
declare
  v_targets text[] := array[
    'plm.item_prod_order_detail_associations',
    'plm."ProdOrderDetail"',
    'plm."itemDetail"',
    'plm."productUserAssignment"'
  ];
  v_archives text[] := array[
    'archive.plm_item_prod_order_detail_associations_356',
    'archive.plm_prod_order_detail_356',
    'archive.plm_item_detail_356'
  ];
  v_t text;
  v_role text;
  v_priv text;
begin
  foreach v_t in array v_targets loop
    if to_regclass(v_t) is not null then
      raise exception '#4253/phase4-E post: % still exists', v_t;
    end if;
  end loop;
  foreach v_t in array v_archives loop
    if to_regclass(v_t) is null then
      raise exception '#4253/phase4-E post: archive % missing', v_t;
    end if;
    foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
      foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
        if has_table_privilege(v_role, v_t, v_priv) then
          raise exception '#4253/phase4-E post: % still holds % on %', v_role, v_priv, v_t;
        end if;
      end loop;
    end loop;
    if exists (
      select 1 from pg_catalog.aclexplode(coalesce((select relacl from pg_catalog.pg_class where oid = to_regclass(v_t)), array[]::aclitem[])) a
      where a.grantee = 0
    ) then
      raise exception '#4253/phase4-E post: PUBLIC still holds privileges on %', v_t;
    end if;
    if not has_table_privilege('ai_readonly_reader', v_t, 'SELECT') then
      raise exception '#4253/phase4-E post: ai_readonly_reader lacks SELECT on %', v_t;
    end if;
  end loop;
end $post$;

notify pgrst, 'reload schema';

commit;
