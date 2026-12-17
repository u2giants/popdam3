-- Issue #7791 (claim #7792, version 20261225193600).
-- Grant the DesignFlow production backend runtime inherited access for licensor
-- lookup and royalty agreement create/update operations.
-- derived-from: none
--
-- Objects:
--   - core.licensor (SELECT grant + SELECT-only RLS policy)
--   - plm.license_agreement (SELECT/INSERT/UPDATE grants + matching RLS policies)
--
-- No DELETE privilege is granted. No anon or authenticated grants or policies
-- are changed.
-- Idempotent: GRANT is idempotent; DROP POLICY IF EXISTS precedes each CREATE.
-- Rollback (forward fix):
--   drop policy if exists dflow_prod_backend_read on core.licensor;
--   drop policy if exists dflow_prod_backend_read on plm.license_agreement;
--   drop policy if exists dflow_prod_backend_insert on plm.license_agreement;
--   drop policy if exists dflow_prod_backend_update on plm.license_agreement;
--   revoke select on table core.licensor from designflow_prod_backend_grants;
--   revoke select, insert, update on table plm.license_agreement from designflow_prod_backend_grants;
--   revoke usage on schema core, plm from designflow_prod_backend_grants;

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $pre$
begin
  if not exists (
    select 1
    from pg_roles
    where rolname = 'designflow_prod_backend_grants'
      and not rolcanlogin
      and not rolsuper
      and not rolbypassrls
  ) then
    raise exception '#7791: designflow_prod_backend_grants missing or unexpected role attributes';
  end if;

  if not exists (
    select 1
    from pg_roles
    where rolname = 'designflow_prod_backend_runtime'
      and rolcanlogin
      and rolinherit
      and not rolsuper
      and not rolbypassrls
  ) then
    raise exception '#7791: designflow_prod_backend_runtime missing or unexpected role attributes';
  end if;

  if not pg_has_role(
    'designflow_prod_backend_runtime',
    'designflow_prod_backend_grants',
    'USAGE'
  ) then
    raise exception '#7791: designflow_prod_backend_runtime does not inherit designflow_prod_backend_grants';
  end if;

  if to_regclass('core.licensor') is null
     or to_regclass('plm.license_agreement') is null then
    raise exception '#7791: one or more target tables (core.licensor, plm.license_agreement) are missing';
  end if;
end
$pre$;

grant usage on schema core, plm to designflow_prod_backend_grants;

grant select on table core.licensor to designflow_prod_backend_grants;
grant select, insert, update on table plm.license_agreement to designflow_prod_backend_grants;

drop policy if exists dflow_prod_backend_read on core.licensor;
create policy dflow_prod_backend_read on core.licensor
  for select to designflow_prod_backend_grants using (true);

drop policy if exists dflow_prod_backend_read on plm.license_agreement;
create policy dflow_prod_backend_read on plm.license_agreement
  for select to designflow_prod_backend_grants using (true);

drop policy if exists dflow_prod_backend_insert on plm.license_agreement;
create policy dflow_prod_backend_insert on plm.license_agreement
  for insert to designflow_prod_backend_grants with check (true);

drop policy if exists dflow_prod_backend_update on plm.license_agreement;
create policy dflow_prod_backend_update on plm.license_agreement
  for update to designflow_prod_backend_grants using (true) with check (true);

commit;
