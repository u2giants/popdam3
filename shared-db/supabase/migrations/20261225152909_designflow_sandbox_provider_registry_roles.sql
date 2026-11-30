-- #7294: Rehearsal roles for the provider registry in the DesignFlow sandbox.
-- These roles have no login, role membership, or production privileges.
-- Production keeps the roles provided by its existing identity migrations.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $guard$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception 'Provider registry rehearsal roles are sandbox-only'
      using errcode = 'feature_not_supported';
  end if;
end
$guard$;

do $guard$
begin
  if to_regnamespace('dflow') is null or to_regnamespace('core') is null then
    raise exception 'This database does not have the DesignFlow sandbox layout'
      using errcode = 'feature_not_supported';
  end if;

  if exists (
    select 1 from pg_catalog.pg_roles
    where rolname in (
      'ai_readonly_reader', 'designflow_prod_backend_runtime'
    )
  ) then
    raise exception 'A provider registry rehearsal role already exists';
  end if;
end
$guard$;

create role ai_readonly_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role designflow_prod_backend_runtime nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
