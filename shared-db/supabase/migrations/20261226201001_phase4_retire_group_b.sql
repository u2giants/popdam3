-- derived-from: none
-- #4253, popcre/designflow-data-syncing#356 Phase 4 Group B: archive and drop
-- 11 verified zero-reader, zero-app-grant dead same-name copies in schema plm
-- (9 non-empty tables with 15,175 total rows archived to archive.*_356 with
-- ai_readonly_reader SELECT only; 2 empty tables asserted zero rows and dropped
-- without empty archive copies).
--
-- Archived: plm."StandardizedDetail" (2724), plm."StandardizedGroup" (89),
-- plm."StandardizedProductElement" (6), plm."StandardizedProductType" (4),
-- plm."StandardizedSize" (402), plm."StandardizedVendor" (11320),
-- plm."StandardizedVersion" (14), plm."itemDepth" (121), plm."itemSize" (495).
-- Zero-row dropped: plm."StandardizedProductElementValue", plm."itemType".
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
    'plm."StandardizedDetail"',
    'plm."StandardizedGroup"',
    'plm."StandardizedProductElement"',
    'plm."StandardizedProductType"',
    'plm."StandardizedSize"',
    'plm."StandardizedVendor"',
    'plm."StandardizedVersion"',
    'plm."itemDepth"',
    'plm."itemSize"',
    'plm."StandardizedProductElementValue"',
    'plm."itemType"'
  ];
  v_archives text[] := array[
    'archive.plm_standardized_detail_356',
    'archive.plm_standardized_group_356',
    'archive.plm_standardized_product_element_356',
    'archive.plm_standardized_product_type_356',
    'archive.plm_standardized_size_356',
    'archive.plm_standardized_vendor_356',
    'archive.plm_standardized_version_356',
    'archive.plm_item_depth_356',
    'archive.plm_item_size_356'
  ];
  v_oids oid[] := array[]::oid[];
  v_t text;
  v_oid oid;
  v_kind char;
  v_bad text;
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#4253/phase4-B: refusing outside dflow_prod shape (sandbox protection)';
  end if;

  foreach v_t in array v_targets loop
    v_oid := to_regclass(v_t);
    if v_oid is null then
      raise exception '#4253/phase4-B preflight: % does not exist', v_t;
    end if;
    select c.relkind into v_kind from pg_catalog.pg_class c where c.oid = v_oid;
    if v_kind <> 'r' then
      raise exception '#4253/phase4-B preflight: % is relkind %, expected r', v_t, v_kind;
    end if;
    select string_agg(distinct coalesce(r.rolname, 'PUBLIC') || ':' || a.privilege_type, ', ')
      into v_bad
    from pg_catalog.pg_class c,
         pg_catalog.aclexplode(coalesce(c.relacl, array[]::aclitem[])) a
    left join pg_catalog.pg_roles r on r.oid = a.grantee
    where c.oid = v_oid
      and coalesce(r.rolname, 'PUBLIC') not in ('postgres', 'ai_readonly_reader', 'supabase_admin', 'service_role');
    if v_bad is not null then
      raise exception '#4253/phase4-B preflight: % has non-admin grants: %', v_t, v_bad;
    end if;
    v_oids := array_append(v_oids, v_oid);
  end loop;

  if exists (select 1 from plm."StandardizedProductElementValue") then
    raise exception '#4253/phase4-B preflight: expected 0 rows in plm."StandardizedProductElementValue"';
  end if;
  if exists (select 1 from plm."itemType") then
    raise exception '#4253/phase4-B preflight: expected 0 rows in plm."itemType"';
  end if;

  foreach v_t in array v_archives loop
    if to_regclass(v_t) is not null then
      raise exception '#4253/phase4-B preflight: archive target % already exists', v_t;
    end if;
  end loop;

  select string_agg(distinct con.conrelid::regclass::text, ', ') into v_bad
  from pg_catalog.pg_constraint con
  where con.contype = 'f'
    and con.confrelid = any(v_oids)
    and con.conrelid <> all(v_oids);
  if v_bad is not null then
    raise exception '#4253/phase4-B preflight: external FKs reference targets: %', v_bad;
  end if;

  select string_agg(distinct rw.ev_class::regclass::text, ', ') into v_bad
  from pg_catalog.pg_depend d
  join pg_catalog.pg_rewrite rw on d.classid = 'pg_rewrite'::regclass and rw.oid = d.objid
  where d.refobjid = any(v_oids)
    and rw.ev_class <> all(v_oids);
  if v_bad is not null then
    raise exception '#4253/phase4-B preflight: dependent views reference targets: %', v_bad;
  end if;
end $pre$;

create schema if not exists archive;

create table archive.plm_standardized_detail_356 as table plm."StandardizedDetail";
revoke all on archive.plm_standardized_detail_356 from public, anon, authenticated, service_role;
grant select on archive.plm_standardized_detail_356 to ai_readonly_reader;
comment on table archive.plm_standardized_detail_356 is 'Recoverable copy of plm."StandardizedDetail", dead same-name copy retired in Phase 4 group B (#4253 / #356).';

create table archive.plm_standardized_group_356 as table plm."StandardizedGroup";
revoke all on archive.plm_standardized_group_356 from public, anon, authenticated, service_role;
grant select on archive.plm_standardized_group_356 to ai_readonly_reader;
comment on table archive.plm_standardized_group_356 is 'Recoverable copy of plm."StandardizedGroup", dead same-name copy retired in Phase 4 group B (#4253 / #356).';

create table archive.plm_standardized_product_element_356 as table plm."StandardizedProductElement";
revoke all on archive.plm_standardized_product_element_356 from public, anon, authenticated, service_role;
grant select on archive.plm_standardized_product_element_356 to ai_readonly_reader;
comment on table archive.plm_standardized_product_element_356 is 'Recoverable copy of plm."StandardizedProductElement", dead same-name copy retired in Phase 4 group B (#4253 / #356).';

create table archive.plm_standardized_product_type_356 as table plm."StandardizedProductType";
revoke all on archive.plm_standardized_product_type_356 from public, anon, authenticated, service_role;
grant select on archive.plm_standardized_product_type_356 to ai_readonly_reader;
comment on table archive.plm_standardized_product_type_356 is 'Recoverable copy of plm."StandardizedProductType", dead same-name copy retired in Phase 4 group B (#4253 / #356).';

create table archive.plm_standardized_size_356 as table plm."StandardizedSize";
revoke all on archive.plm_standardized_size_356 from public, anon, authenticated, service_role;
grant select on archive.plm_standardized_size_356 to ai_readonly_reader;
comment on table archive.plm_standardized_size_356 is 'Recoverable copy of plm."StandardizedSize", dead same-name copy retired in Phase 4 group B (#4253 / #356).';

create table archive.plm_standardized_vendor_356 as table plm."StandardizedVendor";
revoke all on archive.plm_standardized_vendor_356 from public, anon, authenticated, service_role;
grant select on archive.plm_standardized_vendor_356 to ai_readonly_reader;
comment on table archive.plm_standardized_vendor_356 is 'Recoverable copy of plm."StandardizedVendor", dead same-name copy retired in Phase 4 group B (#4253 / #356).';

create table archive.plm_standardized_version_356 as table plm."StandardizedVersion";
revoke all on archive.plm_standardized_version_356 from public, anon, authenticated, service_role;
grant select on archive.plm_standardized_version_356 to ai_readonly_reader;
comment on table archive.plm_standardized_version_356 is 'Recoverable copy of plm."StandardizedVersion", dead same-name copy retired in Phase 4 group B (#4253 / #356).';

create table archive.plm_item_depth_356 as table plm."itemDepth";
revoke all on archive.plm_item_depth_356 from public, anon, authenticated, service_role;
grant select on archive.plm_item_depth_356 to ai_readonly_reader;
comment on table archive.plm_item_depth_356 is 'Recoverable copy of plm."itemDepth", dead same-name copy retired in Phase 4 group B (#4253 / #356).';

create table archive.plm_item_size_356 as table plm."itemSize";
revoke all on archive.plm_item_size_356 from public, anon, authenticated, service_role;
grant select on archive.plm_item_size_356 to ai_readonly_reader;
comment on table archive.plm_item_size_356 is 'Recoverable copy of plm."itemSize", dead same-name copy retired in Phase 4 group B (#4253 / #356).';

drop table plm."StandardizedDetail";
drop table plm."StandardizedGroup";
drop table plm."StandardizedProductElement";
drop table plm."StandardizedProductType";
drop table plm."StandardizedSize";
drop table plm."StandardizedVendor";
drop table plm."StandardizedVersion";
drop table plm."itemDepth";
drop table plm."itemSize";
drop table plm."StandardizedProductElementValue";
drop table plm."itemType";

do $post$
declare
  v_targets text[] := array[
    'plm."StandardizedDetail"',
    'plm."StandardizedGroup"',
    'plm."StandardizedProductElement"',
    'plm."StandardizedProductType"',
    'plm."StandardizedSize"',
    'plm."StandardizedVendor"',
    'plm."StandardizedVersion"',
    'plm."itemDepth"',
    'plm."itemSize"',
    'plm."StandardizedProductElementValue"',
    'plm."itemType"'
  ];
  v_archives text[] := array[
    'archive.plm_standardized_detail_356',
    'archive.plm_standardized_group_356',
    'archive.plm_standardized_product_element_356',
    'archive.plm_standardized_product_type_356',
    'archive.plm_standardized_size_356',
    'archive.plm_standardized_vendor_356',
    'archive.plm_standardized_version_356',
    'archive.plm_item_depth_356',
    'archive.plm_item_size_356'
  ];
  v_t text;
  v_role text;
  v_priv text;
begin
  foreach v_t in array v_targets loop
    if to_regclass(v_t) is not null then
      raise exception '#4253/phase4-B post: % still exists', v_t;
    end if;
  end loop;
  foreach v_t in array v_archives loop
    if to_regclass(v_t) is null then
      raise exception '#4253/phase4-B post: archive % missing', v_t;
    end if;
    foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
      foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
        if has_table_privilege(v_role, v_t, v_priv) then
          raise exception '#4253/phase4-B post: % still holds % on %', v_role, v_priv, v_t;
        end if;
      end loop;
    end loop;
    if exists (
      select 1 from pg_catalog.aclexplode(coalesce((select relacl from pg_catalog.pg_class where oid = to_regclass(v_t)), array[]::aclitem[])) a
      where a.grantee = 0
    ) then
      raise exception '#4253/phase4-B post: PUBLIC still holds privileges on %', v_t;
    end if;
    if not has_table_privilege('ai_readonly_reader', v_t, 'SELECT') then
      raise exception '#4253/phase4-B post: ai_readonly_reader lacks SELECT on %', v_t;
    end if;
  end loop;
end $post$;

notify pgrst, 'reload schema';

commit;
