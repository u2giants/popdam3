-- Contract test for 20261225193600_dflow_prod_backend_licensor_royalty_grants.sql
-- (shared-db#7791, claim #7792). Self-contained begin/rollback.
--
-- Verifies inherited backend access: read-only SELECT on core.licensor and
-- SELECT/INSERT/UPDATE on plm.license_agreement, with no DELETE access. It
-- checks policy scope and browser-role exclusions, then exercises the backend
-- read, royalty save, update trigger, and denied writes using a seeded active
-- licensor. The licensor row is reused and never modified.

begin;

do $a$
declare
  v_priv text;
  v_total int;
  v_matching int;
begin
  if not pg_has_role(
    'designflow_prod_backend_runtime',
    'designflow_prod_backend_grants',
    'USAGE'
  ) then
    raise exception 'A1 designflow_prod_backend_runtime does not inherit designflow_prod_backend_grants';
  end if;

  if not has_schema_privilege('designflow_prod_backend_runtime', 'core', 'USAGE')
     or has_schema_privilege('designflow_prod_backend_runtime', 'core', 'CREATE')
     or not has_schema_privilege('designflow_prod_backend_runtime', 'plm', 'USAGE')
     or has_schema_privilege('designflow_prod_backend_runtime', 'plm', 'CREATE') then
    raise exception 'A2 designflow_prod_backend_runtime lacks expected USAGE-only schema privileges on core/plm';
  end if;

  if not (select relrowsecurity from pg_class where oid = 'core.licensor'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'plm.license_agreement'::regclass) then
    raise exception 'A3 RLS is not enabled on core.licensor and plm.license_agreement';
  end if;

  if not has_table_privilege('designflow_prod_backend_grants', 'core.licensor', 'SELECT')
     or not has_table_privilege('designflow_prod_backend_runtime', 'core.licensor', 'SELECT') then
    raise exception 'A4 backend role lacks SELECT on core.licensor';
  end if;

  foreach v_priv in array array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
    if has_table_privilege('designflow_prod_backend_grants', 'core.licensor', v_priv)
       or has_table_privilege('designflow_prod_backend_runtime', 'core.licensor', v_priv) then
      raise exception 'A5 backend role unexpectedly holds % on core.licensor', v_priv;
    end if;
  end loop;

  if has_table_privilege('anon', 'core.licensor', 'SELECT') then
    raise exception 'A6 anon unexpectedly holds SELECT on core.licensor';
  end if;

  select count(*),
         count(*) filter (
           where p.policyname = 'dflow_prod_backend_read'
             and p.cmd = 'SELECT'
             and p.permissive = 'PERMISSIVE'
             and p.roles = array['designflow_prod_backend_grants']::name[]
             and p.qual = 'true'
         )
    into v_total, v_matching
    from pg_policies p
   where p.schemaname = 'core'
     and p.tablename = 'licensor'
     and 'designflow_prod_backend_grants' = any(p.roles);

  if v_total <> 1 or v_matching <> 1 then
    raise exception 'A7 expected exactly one SELECT-only dflow_prod_backend_read policy on core.licensor, got total=% matching=%',
      v_total, v_matching;
  end if;

  if not has_table_privilege('designflow_prod_backend_grants', 'plm.license_agreement', 'SELECT')
     or not has_table_privilege('designflow_prod_backend_runtime', 'plm.license_agreement', 'SELECT')
     or not has_table_privilege('designflow_prod_backend_grants', 'plm.license_agreement', 'INSERT')
     or not has_table_privilege('designflow_prod_backend_runtime', 'plm.license_agreement', 'INSERT')
     or not has_table_privilege('designflow_prod_backend_grants', 'plm.license_agreement', 'UPDATE')
     or not has_table_privilege('designflow_prod_backend_runtime', 'plm.license_agreement', 'UPDATE') then
    raise exception 'A8 backend role lacks SELECT/INSERT/UPDATE on plm.license_agreement';
  end if;

  foreach v_priv in array array['DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
    if has_table_privilege('designflow_prod_backend_grants', 'plm.license_agreement', v_priv)
       or has_table_privilege('designflow_prod_backend_runtime', 'plm.license_agreement', v_priv) then
      raise exception 'A9 backend role unexpectedly holds % on plm.license_agreement', v_priv;
    end if;
  end loop;

  foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    if has_table_privilege('anon', 'plm.license_agreement', v_priv)
       or has_table_privilege('authenticated', 'plm.license_agreement', v_priv) then
      raise exception 'A10 browser role unexpectedly holds % on plm.license_agreement', v_priv;
    end if;
  end loop;

  select count(*),
         count(*) filter (
           where (p.policyname = 'dflow_prod_backend_read'
                  and p.cmd = 'SELECT'
                  and p.permissive = 'PERMISSIVE'
                  and p.roles = array['designflow_prod_backend_grants']::name[]
                  and p.qual = 'true'
                  and p.with_check is null)
              or (p.policyname = 'dflow_prod_backend_insert'
                  and p.cmd = 'INSERT'
                  and p.permissive = 'PERMISSIVE'
                  and p.roles = array['designflow_prod_backend_grants']::name[]
                  and p.with_check = 'true')
              or (p.policyname = 'dflow_prod_backend_update'
                  and p.cmd = 'UPDATE'
                  and p.permissive = 'PERMISSIVE'
                  and p.roles = array['designflow_prod_backend_grants']::name[]
                  and p.qual = 'true'
                  and p.with_check = 'true')
         )
    into v_total, v_matching
    from pg_policies p
   where p.schemaname = 'plm'
     and p.tablename = 'license_agreement'
     and 'designflow_prod_backend_grants' = any(p.roles);

  if v_total <> 3 or v_matching <> 3 then
    raise exception 'A11 expected exactly three matching backend policies on plm.license_agreement, got total=% matching=%',
      v_total, v_matching;
  end if;
end
$a$;

do $b_setup$
declare
  v_lic_id uuid;
begin
  select l.id
    into v_lic_id
    from core.licensor l
   where l.status::text = 'active'
   order by l.id
   limit 1;

  if v_lic_id is null then
    raise exception 'B0 no seeded active core.licensor row available';
  end if;

  perform set_config('test.dflow_licensor_id', v_lic_id::text, true);

  if not pg_has_role(current_user, 'designflow_prod_backend_runtime', 'SET') then
    execute format('grant designflow_prod_backend_runtime to %I with set true', current_user);
  end if;
end
$b_setup$;

set local role designflow_prod_backend_runtime;

do $b$
declare
  v_lic_id uuid := current_setting('test.dflow_licensor_id')::uuid;
  v_agreement_id uuid;
  v_read_count int;
  v_target_count int;
  v_royalty_rate numeric;
  v_fob_royalty_rate numeric;
begin
  -- LICENSE_SQL read shape: active Licensors left-joined to royalty agreements.
  select count(*), count(*) filter (where l.id = v_lic_id)
    into v_read_count, v_target_count
    from core.licensor l
    left join plm.license_agreement a on a.licensor_id = l.id
   where l.status = 'active';

  if v_read_count < 1 or v_target_count < 1 then
    raise exception 'B1 LICENSE_SQL returned no active Licensor rows or omitted the target (rows=%, target_rows=%)',
      v_read_count, v_target_count;
  end if;

  insert into plm.license_agreement (
    licensor_id,
    royalty_rate,
    fob_royalty_rate,
    status,
    source_system,
    source_id
  )
  values (
    v_lic_id,
    10.0,
    12.0,
    'active',
    'zz7791-test',
    'zz7791-test-' || v_lic_id::text
  )
  returning id into v_agreement_id;

  if v_agreement_id is null then
    raise exception 'B2 saveRoyaltyRate INSERT did not return a row id';
  end if;

  update plm.license_agreement
     set royalty_rate = 15.5,
         fob_royalty_rate = 18.25,
         updated_at = now()
   where licensor_id = v_lic_id
     and source_id = 'zz7791-test-' || v_lic_id::text
  returning id into v_agreement_id;

  if v_agreement_id is null then
    raise exception 'B3 saveRoyaltyRate UPDATE did not return the agreement id';
  end if;

  select a.royalty_rate, a.fob_royalty_rate
    into v_royalty_rate, v_fob_royalty_rate
    from core.licensor l
    left join plm.license_agreement a on a.licensor_id = l.id
   where l.status = 'active'
     and l.id = v_lic_id
     and a.source_id = 'zz7791-test-' || v_lic_id::text;

  if v_royalty_rate is distinct from 15.5
     or v_fob_royalty_rate is distinct from 18.25 then
    raise exception 'B4 LICENSE_SQL did not expose updated rates (royalty=%, fob=%)',
      v_royalty_rate, v_fob_royalty_rate;
  end if;

  begin
    delete from plm.license_agreement
     where source_id = 'zz7791-test-' || v_lic_id::text;
    raise exception 'B5 designflow_prod_backend_runtime unexpectedly deleted from plm.license_agreement';
  exception when insufficient_privilege then null; end;

  begin
    update core.licensor set name = name where id = v_lic_id;
    raise exception 'B6 designflow_prod_backend_runtime unexpectedly updated core.licensor';
  exception when insufficient_privilege then null; end;

  begin
    delete from core.licensor where id = v_lic_id;
    raise exception 'B7 designflow_prod_backend_runtime unexpectedly deleted from core.licensor';
  exception when insufficient_privilege then null; end;
end
$b$;

rollback;
