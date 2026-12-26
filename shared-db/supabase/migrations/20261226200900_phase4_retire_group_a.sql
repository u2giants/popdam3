-- derived-from: none
-- #4253, popcre/designflow-data-syncing#356 Phase 4 Group A: archive and drop
-- 6 verified zero-reader, zero-app-grant dead same-name copies in schema core
-- (806 total rows archived to archive.*_356; ai_readonly_reader holds SELECT
-- on the 5 non-secret archives and is denied on archive.core_vendor_356 because
-- it carries vendor_passw).
--
-- Targets: core.age_group (2), core.art_types (2), core.artist_types (2),
-- core."externalVendor" (628), core.vendor (167), core."vendorGroup" (5).
--
-- Sandbox safety: fails closed when schema dflow_prod is absent, because the
-- DesignFlow sandbox uses schema core as live.
-- Rollback (forward fix): recreate any table from its archive.*_356 copy.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

do $pre$
declare
  v_targets text[] := array[
    'core.age_group',
    'core.art_types',
    'core.artist_types',
    'core."externalVendor"',
    'core.vendor',
    'core."vendorGroup"'
  ];
  v_archives text[] := array[
    'archive.core_age_group_356',
    'archive.core_art_types_356',
    'archive.core_artist_types_356',
    'archive.core_external_vendor_356',
    'archive.core_vendor_356',
    'archive.core_vendor_group_356'
  ];
  v_oids oid[] := array[]::oid[];
  v_t text;
  v_oid oid;
  v_kind char;
  v_bad text;
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#4253/phase4-A: refusing outside dflow_prod shape (sandbox protection)';
  end if;

  foreach v_t in array v_targets loop
    v_oid := to_regclass(v_t);
    if v_oid is null then
      raise exception '#4253/phase4-A preflight: % does not exist', v_t;
    end if;
    select c.relkind into v_kind from pg_catalog.pg_class c where c.oid = v_oid;
    if v_kind <> 'r' then
      raise exception '#4253/phase4-A preflight: % is relkind %, expected r', v_t, v_kind;
    end if;
    select string_agg(distinct coalesce(r.rolname, 'PUBLIC') || ':' || a.privilege_type, ', ')
      into v_bad
    from pg_catalog.pg_class c,
         pg_catalog.aclexplode(coalesce(c.relacl, array[]::aclitem[])) a
    left join pg_catalog.pg_roles r on r.oid = a.grantee
    where c.oid = v_oid
      and coalesce(r.rolname, 'PUBLIC') not in ('postgres', 'ai_readonly_reader', 'supabase_admin', 'service_role');
    if v_bad is not null then
      raise exception '#4253/phase4-A preflight: % has non-admin grants: %', v_t, v_bad;
    end if;
    v_oids := array_append(v_oids, v_oid);
  end loop;

  foreach v_t in array v_archives loop
    if to_regclass(v_t) is not null then
      raise exception '#4253/phase4-A preflight: archive target % already exists', v_t;
    end if;
  end loop;

  select string_agg(distinct con.conrelid::regclass::text, ', ') into v_bad
  from pg_catalog.pg_constraint con
  join pg_catalog.pg_class cc on cc.oid = con.conrelid
  join pg_catalog.pg_namespace cn on cn.oid = cc.relnamespace
  where con.contype = 'f'
    and con.confrelid = any(v_oids)
    and con.conrelid <> all(v_oids)
    -- Replayed DBs keep the pre-cutover dflow schema; its FK is dropped below.
    and not (cn.nspname = 'dflow' and cc.relname = 'artists' and con.conname = 'artists_artist_type_id_fkey');
  if v_bad is not null then
    raise exception '#4253/phase4-A preflight: external FKs reference targets: %', v_bad;
  end if;

  select string_agg(distinct rw.ev_class::regclass::text, ', ') into v_bad
  from pg_catalog.pg_depend d
  join pg_catalog.pg_rewrite rw on d.classid = 'pg_rewrite'::regclass and rw.oid = d.objid
  where d.refobjid = any(v_oids)
    and rw.ev_class <> all(v_oids);
  if v_bad is not null then
    raise exception '#4253/phase4-A preflight: dependent views reference targets: %', v_bad;
  end if;
end $pre$;

create schema if not exists archive;

create table archive.core_age_group_356 as table core.age_group;
revoke all on archive.core_age_group_356 from public, anon, authenticated, service_role;
grant select on archive.core_age_group_356 to ai_readonly_reader;
comment on table archive.core_age_group_356 is 'Recoverable copy of core.age_group, dead same-name copy retired in Phase 4 group A (#4253 / #356).';

create table archive.core_art_types_356 as table core.art_types;
revoke all on archive.core_art_types_356 from public, anon, authenticated, service_role;
grant select on archive.core_art_types_356 to ai_readonly_reader;
comment on table archive.core_art_types_356 is 'Recoverable copy of core.art_types, dead same-name copy retired in Phase 4 group A (#4253 / #356).';

create table archive.core_artist_types_356 as table core.artist_types;
revoke all on archive.core_artist_types_356 from public, anon, authenticated, service_role;
grant select on archive.core_artist_types_356 to ai_readonly_reader;
comment on table archive.core_artist_types_356 is 'Recoverable copy of core.artist_types, dead same-name copy retired in Phase 4 group A (#4253 / #356).';

create table archive.core_external_vendor_356 as table core."externalVendor";
revoke all on archive.core_external_vendor_356 from public, anon, authenticated, service_role;
grant select on archive.core_external_vendor_356 to ai_readonly_reader;
comment on table archive.core_external_vendor_356 is 'Recoverable copy of core."externalVendor", dead same-name copy retired in Phase 4 group A (#4253 / #356).';

create table archive.core_vendor_356 as table core.vendor;
revoke all on archive.core_vendor_356 from public, anon, authenticated, service_role, ai_readonly_reader;
comment on table archive.core_vendor_356 is 'Recoverable copy of core.vendor, dead same-name copy retired in Phase 4 group A (#4253 / #356).';

create table archive.core_vendor_group_356 as table core."vendorGroup";
revoke all on archive.core_vendor_group_356 from public, anon, authenticated, service_role;
grant select on archive.core_vendor_group_356 to ai_readonly_reader;
comment on table archive.core_vendor_group_356 is 'Recoverable copy of core."vendorGroup", dead same-name copy retired in Phase 4 group A (#4253 / #356).';

-- A replayed database still has the pre-cutover dflow schema, whose table points here.
alter table if exists dflow.artists
  drop constraint if exists artists_artist_type_id_fkey;

drop table core.age_group;
drop table core.art_types;
drop table core.artist_types;
drop table core."externalVendor";
drop table core.vendor;
drop table core."vendorGroup";

do $post$
declare
  v_targets text[] := array[
    'core.age_group',
    'core.art_types',
    'core.artist_types',
    'core."externalVendor"',
    'core.vendor',
    'core."vendorGroup"'
  ];
  v_archives text[] := array[
    'archive.core_age_group_356',
    'archive.core_art_types_356',
    'archive.core_artist_types_356',
    'archive.core_external_vendor_356',
    'archive.core_vendor_356',
    'archive.core_vendor_group_356'
  ];
  v_t text;
  v_role text;
  v_priv text;
begin
  foreach v_t in array v_targets loop
    if to_regclass(v_t) is not null then
      raise exception '#4253/phase4-A post: % still exists', v_t;
    end if;
  end loop;
  foreach v_t in array v_archives loop
    if to_regclass(v_t) is null then
      raise exception '#4253/phase4-A post: archive % missing', v_t;
    end if;
    foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
      foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
        if has_table_privilege(v_role, v_t, v_priv) then
          raise exception '#4253/phase4-A post: % still holds % on %', v_role, v_priv, v_t;
        end if;
      end loop;
    end loop;
    if exists (
      select 1 from pg_catalog.aclexplode(coalesce((select relacl from pg_catalog.pg_class where oid = to_regclass(v_t)), array[]::aclitem[])) a
      where a.grantee = 0
    ) then
      raise exception '#4253/phase4-A post: PUBLIC still holds privileges on %', v_t;
    end if;
    if v_t = 'archive.core_vendor_356' then
      if has_table_privilege('ai_readonly_reader', v_t, 'SELECT')
         or has_any_column_privilege('ai_readonly_reader', v_t, 'SELECT') then
        raise exception '#4253/phase4-A post: ai_readonly_reader can read %', v_t;
      end if;
    else
      if not has_table_privilege('ai_readonly_reader', v_t, 'SELECT') then
        raise exception '#4253/phase4-A post: ai_readonly_reader lacks SELECT on %', v_t;
      end if;
    end if;
  end loop;
end $post$;

notify pgrst, 'reload schema';

commit;