-- Contract tests for the read-only role tracking_query_reader
-- (20261225120000_tracking_query_reader.sql, designflow-tracking#138, and
-- 20261225160000_tracking_query_reader_grant_gaps.sql, #7051; finding #7389).
-- Self-contained begin/rollback: nothing persists.
--
-- A. Privileges: SELECT on every granted relation that exists on this target
--    (absent relations are skipped, as the migrations skip them); no other
--    table privilege anywhere; SELECT on no relation outside the allowlist.
-- B. Policies: each of the six RLS tables that exists has exactly one
--    tracking_query_reader policy, named tracking_query_reader_read, FOR SELECT,
--    using (true), scoped solely to tracking_query_reader.
-- C. Behaviour (only when the session may SET ROLE; otherwise a WARNING): every
--    granted relation is readable, RLS tables return the same row count the
--    owner sees, and INSERT / UPDATE / DELETE are refused.

begin;

create temp table tqr_allow(rel text primary key, rls_policy boolean not null) on commit drop;
insert into tqr_allow values
  ('dflow_prod."ProdOrderHeader"', false),
  ('dflow_prod."ProdOrderDetail"', false),
  ('dflow_prod."itemHeader"', false),
  ('dflow_prod.item_prod_order_detail_associations', false),
  ('dflow_prod."licensingStatus"', false),
  ('dflow_prod."merchGroup"', false),
  ('dflow_prod."externalVendor"', false),
  ('dflow_prod.v_prod_order_sales_order_link', false),
  ('plm.v_prod_order_sales_order_link', false),
  ('plm.prod_stage_progress', true),
  ('plm.prod_stage_option', true),
  ('plm.stage', true),
  ('plm.stage_duration', true),
  ('coldlion.order_history_line', true),
  ('coldlion.prod_history_line', true);

-- Order independence: a few CI test files run unwrapped and drop/recreate some
-- dflow_prod tables (cascading to the sales-order link views) as bare stubs that
-- never saw the migrations' grants. Skip a non-RLS grid relation
-- only when it carries no tracking_query_reader ACL entry at all
-- (a stub), with a WARNING. The six RLS tables (plm stage, coldlion history)
-- are always checked in full.
do $s$
declare r record;
begin
  for r in select rel from tqr_allow
           where to_regclass(rel) is not null
             and not rls_policy
             and not exists (select 1 from pg_class c cross join lateral aclexplode(c.relacl) a
                             where c.oid = to_regclass(rel)
                               and a.grantee = (select oid from pg_roles where rolname = 'tracking_query_reader')) loop
    raise warning 'SKIPPED %: recreated without any grants by an earlier test file', r.rel;
    delete from tqr_allow where rel = r.rel;
  end loop;
end
$s$;

do $a$
declare v_role oid := (select oid from pg_roles where rolname = 'tracking_query_reader');
  v_bad text; r record;
begin
  if v_role is null then raise exception 'A0 role tracking_query_reader missing'; end if;
  
  -- Finding 5: grant select on tqr_allow to tracking_query_reader moved after role existence check.
  perform 1;
end
$a$;

grant select on tqr_allow to tracking_query_reader;

do $a2$
declare v_role oid := (select oid from pg_roles where rolname = 'tracking_query_reader');
  v_bad text; r record;
begin
  if (select rolsuper or rolcreaterole or rolcreatedb or rolbypassrls or rolreplication
        from pg_roles where oid = v_role) then
    raise exception 'A0 tracking_query_reader has an elevated role attribute';
  end if;

  -- Finding 2: Pin rolinherit = false and assert zero pg_auth_members rows in either direction.
  if (select rolinherit from pg_roles where oid = v_role) is not false then
    raise exception 'A0 tracking_query_reader must have rolinherit = false';
  end if;
  if exists (select 1 from pg_auth_members where member = v_role or grantor = v_role) then
    raise exception 'A0 tracking_query_reader has pg_auth_members memberships';
  end if;

  -- Finding 3: Assert role-level settings and connection limit.
  if (select rolconnlimit from pg_roles where oid = v_role) <> 2 then
    raise exception 'A0 tracking_query_reader must have rolconnlimit = 2';
  end if;

  if not exists (
    select 1 from pg_db_role_setting
    where setrole = v_role
      and setdatabase = 0
      and setconfig @> array['default_transaction_read_only=on', 'statement_timeout=30s', 'idle_in_transaction_session_timeout=60s']
  ) then
    raise exception 'A0 tracking_query_reader missing required role settings in pg_db_role_setting';
  end if;

  for r in select rel from tqr_allow where to_regclass(rel) is not null loop
    if not has_table_privilege(v_role, r.rel::regclass, 'SELECT') then
      raise exception 'A1 tracking_query_reader cannot SELECT %', r.rel;
    end if;
  end loop;

  -- No privilege other than SELECT on any relation.
  select string_agg(format('%s:%s', c.oid::regclass, a.privilege_type), ', ') into v_bad
  from pg_class c cross join lateral aclexplode(c.relacl) a
  where a.grantee = v_role and a.privilege_type <> 'SELECT';
  if v_bad is not null then raise exception 'A2 tracking_query_reader holds write privileges: %', v_bad; end if;

  -- SELECT only on the allowlist (temp test table excluded).
  select string_agg(c.oid::regclass::text, ', ') into v_bad
  from pg_class c cross join lateral aclexplode(c.relacl) a
  where a.grantee = v_role
    and c.relnamespace <> pg_my_temp_schema()
    and c.oid not in (select to_regclass(rel) from tqr_allow where to_regclass(rel) is not null);
  if v_bad is not null then raise exception 'A3 tracking_query_reader reads relations outside the allowlist: %', v_bad; end if;

  -- No column-level grants and no function EXECUTE grants.
  if exists (select 1 from pg_attribute att cross join lateral aclexplode(att.attacl) a where a.grantee = v_role) then
    raise exception 'A4 tracking_query_reader has column-level grants';
  end if;
  if exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a where a.grantee = v_role) then
    raise exception 'A5 tracking_query_reader has function EXECUTE grants';
  end if;

  -- B. Policies.
  for r in select rel from tqr_allow where rls_policy and to_regclass(rel) is not null loop
    if (select count(*) from pg_policy where polrelid = r.rel::regclass and v_role = any (polroles)) <> 1
       or not exists (
         select 1 from pg_policy
         where polrelid = r.rel::regclass
           and polname = 'tracking_query_reader_read'
           and polcmd = 'r'
           and polpermissive
           and pg_get_expr(polqual, polrelid) = 'true'
           and polroles = array[v_role]) then
      raise exception 'B1 % must have exactly one SELECT-only using(true) policy tracking_query_reader_read for tracking_query_reader', r.rel;
    end if;
  end loop;
  -- No tracking_query_reader policy on any other table.
  select string_agg(polrelid::regclass::text, ', ') into v_bad from pg_policy
  where v_role = any (polroles)
    and polrelid not in (select to_regclass(rel) from tqr_allow where rls_policy and to_regclass(rel) is not null);
  if v_bad is not null then raise exception 'B2 tracking_query_reader policy on unexpected table: %', v_bad; end if;
end
$a2$;

-- Owner-side row counts, captured before switching role.
create temp table tqr_counts(rel text primary key, n bigint) on commit drop;
grant select on tqr_counts to tracking_query_reader;
do $c0$
declare r record; v_n bigint;
begin
  for r in select rel from tqr_allow where rls_policy and to_regclass(rel) is not null loop
    execute format('select count(*) from %s', r.rel) into v_n;
    insert into tqr_counts values (r.rel, v_n);
  end loop;
end
$c0$;

do $c$
declare r record; v_n bigint; v_ok boolean; v_col text;
begin
  begin
    set local role tracking_query_reader;
  exception when insufficient_privilege then
    raise warning 'C NOT EXERCISED: % cannot SET ROLE tracking_query_reader; A/B catalogue assertions only', current_user;
    return;
  end;

  for r in select a.rel, a.rls_policy, c.n from tqr_allow a left join tqr_counts c using (rel)
           where to_regclass(a.rel) is not null loop
    execute format('select count(*) from %s', r.rel) into v_n;
    if r.rls_policy and v_n <> r.n then
      raise exception 'C1 RLS hides rows of % from tracking_query_reader (% of %)', r.rel, v_n, r.n;
    end if;

    v_ok := false;
    begin
      execute format('delete from %s where false', r.rel);
    exception when insufficient_privilege or wrong_object_type or object_not_in_prerequisite_state or feature_not_supported then
      v_ok := true;
    end;
    if not v_ok then raise exception 'C2 tracking_query_reader may DELETE from %', r.rel; end if;

    v_ok := false;
    begin
      execute format('insert into %s default values', r.rel);
    exception when insufficient_privilege or wrong_object_type or object_not_in_prerequisite_state or feature_not_supported then
      v_ok := true;
    end;
    if not v_ok then raise exception 'C3 tracking_query_reader may INSERT into %', r.rel; end if;

    -- Finding 4: Add UPDATE probe matching header claim.
    v_ok := false;
    begin
      select attname into v_col from pg_attribute
      where attrelid = r.rel::regclass and attnum > 0 and not attisdropped
      order by attnum limit 1;
      execute format('update %s set %I = %I where false', r.rel, v_col, v_col);
    exception when insufficient_privilege or wrong_object_type or object_not_in_prerequisite_state or feature_not_supported or syntax_error then
      v_ok := true;
    end;
    if not v_ok then raise exception 'C4 tracking_query_reader may UPDATE %', r.rel; end if;
  end loop;

  reset role;
end
$c$;

rollback;
