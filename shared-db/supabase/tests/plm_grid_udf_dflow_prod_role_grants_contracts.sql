-- Contract tests for 20261225171037_plm_grid_udf_dflow_prod_role_grants.sql
-- (#4251, claim #7573). Self-contained begin/rollback.
--
-- Where dflow_prod exists: for the four designflow_prod_*_grants roles, the table ACL on
-- each of the 12 plm grid-layout/UDF tables equals the ACL on the dflow_prod table; no
-- anon/authenticated/PUBLIC entry is on any plm copy.
-- Where dflow_prod is absent (CI shadow), the 12 plm tables must still exist.

begin;

do $t$
declare
  v_tables text[] := array['GridAccessLevel','GridChildrenLayout','GridChildrenLayoutOrder',
    'GridLayout','GridViewState','grid_cell_notes','UDFComponent','UDFElement',
    'UDFElementType','UDFGroup','UDFQuery','UDFTable'];
  v_roles text[] := array['designflow_prod_backend_grants','designflow_prod_item_master_grants',
    'designflow_prod_tracking_grants','designflow_prod_data_sync_grants'];
  v_bad text;
  v_n int;
begin
  select string_agg(t, ', ') into v_bad from unnest(v_tables) t
  where to_regclass(format('plm.%I', t)) is null;
  if v_bad is not null then raise exception 'T1 plm tables missing: %', v_bad; end if;

  if to_regnamespace('dflow_prod') is null then
    raise warning 'dflow_prod absent: ACL parity not exercised';
    return;
  end if;

  with pairs as (
    select to_regclass(format('dflow_prod.%I', t)) src, to_regclass(format('plm.%I', t)) dst
    from unnest(v_tables) t where to_regclass(format('dflow_prod.%I', t)) is not null
  ), acl as (
    select p.src pair, 'src' side, g.rolname, a.privilege_type
    from pairs p join pg_class c on c.oid = p.src cross join lateral aclexplode(c.relacl) a
    join pg_roles g on g.oid = a.grantee where g.rolname = any (v_roles)
    union all
    select p.src, 'dst', g.rolname, a.privilege_type
    from pairs p join pg_class c on c.oid = p.dst cross join lateral aclexplode(c.relacl) a
    join pg_roles g on g.oid = a.grantee where g.rolname = any (v_roles)
  )
  select string_agg(format('%s:%s:%s', coalesce(s.pair, d.pair), coalesce(s.rolname, d.rolname),
                           coalesce(s.privilege_type, d.privilege_type)), ', ')
  into v_bad
  -- #4251 copy (20261225182402) froze the dflow_prod originals: compare reads only, and check
  -- that the app write privileges now live on plm alone (T4).
  from (select * from acl where side = 'src' and privilege_type = 'SELECT') s
  full join (select * from acl where side = 'dst' and privilege_type = 'SELECT') d
    on d.pair = s.pair and d.rolname = s.rolname and d.privilege_type = s.privilege_type
  where s.pair is null or d.pair is null;
  if v_bad is not null then raise exception 'T2 plm SELECT ACL differs from dflow_prod: %', v_bad; end if;

  select count(*) into v_n
  from unnest(v_tables) t
  join pg_class c on c.oid = to_regclass(format('plm.%I', t))
  cross join lateral aclexplode(c.relacl) a
  where a.grantee in (0, coalesce((select oid from pg_roles where rolname = 'anon'), 0),
                      coalesce((select oid from pg_roles where rolname = 'authenticated'), 0));
  if v_n <> 0 then raise exception 'T3 % PUBLIC/anon/authenticated ACL entries on plm copies', v_n; end if;

  select count(*) into v_n
  from unnest(v_tables) t
  join pg_class c on c.oid = to_regclass(format('dflow_prod.%I', t))
  cross join lateral aclexplode(c.relacl) a
  join pg_roles g on g.oid = a.grantee
  where g.rolname = any (v_roles) and a.privilege_type in ('INSERT', 'UPDATE', 'DELETE');
  if v_n <> 0 then raise exception 'T4 % app write privileges remain on frozen dflow_prod originals', v_n; end if;
end
$t$;

rollback;
