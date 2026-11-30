begin;

insert into core.ai_app_feature_registry
  (app_slug, feature_key, area, label, description, mode, active)
values
  ('oracle', 'fixture_7294_active', 'test', 'Fixture', 'Temporary test fixture', 'chat', true),
  ('oracle', 'fixture_7294_inactive', 'test', 'Fixture', 'Temporary test fixture', 'chat', false),
  ('designflow', 'fixture_7294_other_app', 'test', 'Fixture', 'Temporary test fixture', 'chat', true);

insert into core.ai_app_feature_assignment (app_slug, feature_key, primary_model)
values
  ('oracle', 'fixture_7294_active', 'example/oracle'),
  ('oracle', 'fixture_7294_inactive', 'example/inactive'),
  ('designflow', 'fixture_7294_other_app', 'example/other');

do $test$
declare
  routing jsonb := core.get_oracle_ai_routing();
begin
  if not routing->'assignments' @>
      '[{"feature_key":"fixture_7294_active","primary_model":"example/oracle"}]'::jsonb
     or routing->'assignments' @> '[{"feature_key":"fixture_7294_inactive"}]'::jsonb
     or routing->'assignments' @> '[{"feature_key":"fixture_7294_other_app"}]'::jsonb
     or routing ?| array['pool', 'keys'] then
    raise exception 'Oracle runtime returned data outside its configuration scope';
  end if;
  if not routing->'provider_rules' @> '[{"provider_slug":"relace/fp4","status":"block"}]'::jsonb
     or exists (
       select 1 from jsonb_array_elements(routing->'provider_rules') rule
       where rule ?| array['notes', 'evidence_url', 'reporting_app', 'failures_7d']
     ) then
    raise exception 'Oracle runtime rules are not limited to routing fields';
  end if;
  perform core.report_oracle_ai_provider_observation(
    'example/oracle', 'fixture-7294/fp4', 'text', 'timeout', 'temporary test fixture'
  );
end;
$test$;

do $test$
declare
  runtime constant text := 'oracle_ai_routing_runtime';
  reporter constant text := 'core.report_oracle_ai_provider_observation(text,text,text,text,text)';
begin
  if exists (
       select 1 from pg_roles
       where rolname = runtime
         and (rolcanlogin or rolinherit or rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)
     )
     or exists (
       select 1 from pg_auth_members m join pg_roles r on r.oid in (m.member, m.roleid)
       where r.rolname = runtime
         -- A managed CREATEROLE account gets ADMIN without SET or INHERIT.
         and not (
           m.roleid = r.oid and m.member = 'postgres'::regrole::oid
           and m.admin_option and not m.inherit_option and not m.set_option
         )
     )
     or not has_schema_privilege(runtime, 'core', 'USAGE')
     or not has_function_privilege(runtime, 'core.get_oracle_ai_routing()', 'EXECUTE')
     or not has_function_privilege(runtime, reporter, 'EXECUTE')
     or has_function_privilege('anon', 'core.get_oracle_ai_routing()', 'EXECUTE')
     or has_function_privilege('authenticated', reporter, 'EXECUTE')
     or has_function_privilege(runtime, 'core.get_app_ai_runtime_config(text)', 'EXECUTE')
     or has_function_privilege(runtime,
       'core.report_ai_provider_observation(text,text,text,text,text,text)', 'EXECUTE')
     or has_table_privilege(runtime, 'core.ai_app_provider_key', 'SELECT')
     or has_table_privilege(runtime, 'core.ai_provider_observation', 'SELECT,INSERT')
     or has_table_privilege(runtime, 'core.ai_provider_registry', 'SELECT,UPDATE') then
    raise exception 'Oracle routing role grants are wider than the two functions';
  end if;
  if not exists (
       select 1 from core.ai_provider_observation
       where provider_slug = 'fixture-7294/fp4'
         and reporting_app = 'oracle'
         and outcome = 'timeout'
     ) then
    raise exception 'Oracle observation must be attributed to Oracle';
  end if;
end;
$test$;

rollback;
