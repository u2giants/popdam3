-- Rollback-safe contract for issue #7801: ColdLion MG05 alone controls licensor status.
begin;

do $$
declare
  v_s text := upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  v_run uuid;
  v_inactive_code text;
  v_active_code text;
  v_function oid := 'plm.sync_core_licensor_from_coldlion(boolean)'::regprocedure;
  v_definition text;
  v_res jsonb;
begin
  v_inactive_code := 'I'||v_s;
  v_active_code := 'A'||v_s;

  select pg_get_functiondef(v_function) into v_definition;
  if v_definition ~* 'merchGroup|dflow_prod' then
    raise exception 'licensor sync still refers to DesignFlow merchGroup: %', v_definition;
  end if;

  if exists (
    select 1
      from aclexplode(coalesce((select proacl from pg_proc where oid = v_function),
                               acldefault('f', (select proowner from pg_proc where oid = v_function)))) a
     where a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ) or has_function_privilege('anon', v_function, 'EXECUTE')
    or has_function_privilege('authenticated', v_function, 'EXECUTE')
    or has_function_privilege('service_role', v_function, 'EXECUTE') then
    raise exception 'PUBLIC, anon, authenticated, or service_role can execute licensor sync';
  end if;

  -- Arrange for the test row as the guarded ColdLion feed writer.
  perform set_config('app.core_licensor_writer', 'mg05_feed', true);
  insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
  values (pg_backend_pid(),txid_current(),'core.licensor','scrape_consolidation',gen_random_uuid(),repeat('7',64),
          '7801-contract',array['name','code','status'],clock_timestamp()+interval '1 minute');
  insert into core.licensor(name,code,status)
  values ('ColdLion inactive contract '||v_s,v_inactive_code,'active');

  insert into coldlion.sync_run(endpoint, requested_by)
  values ('/merchGroupDetails','7801-contract') returning id into v_run;
  insert into coldlion.merch_group_header(company_code,division_code,mg_type_code,mg_type_desc,run_id,fetched_at,source_hash,first_seen_at,last_seen_at)
  values ('FIX7801'||v_s,'CW001','05','Licensor',v_run,now(),repeat('e',64),now(),now());
  insert into coldlion.merch_group_detail(company_code,division_code,mg_type_code,mg_code,mg_category,run_id,fetched_at,source_hash,first_seen_at,last_seen_at,mg_desc,active)
  values ('FIX7801'||v_s,'CW001','05',v_inactive_code,'',v_run,now(),repeat('a',64),now(),now(),'INACTIVE CONTRACT '||v_s,'N'),
         ('FIX7801'||v_s,'CW001','05',v_active_code,'',v_run,now(),repeat('b',64),now(),now(),'ACTIVE CONTRACT '||v_s,'Y');

  -- Keep a stale active DesignFlow row for the very same inactive ColdLion code.
  create schema if not exists dflow_prod;
  if to_regclass('dflow_prod."merchGroup"') is null then
    create table dflow_prod."merchGroup"(
      mg_id bigint generated always as identity primary key,
      mg_code text,
      "mgTypeCode" text,
      "divisionCode_fk" text,
      is_active boolean,
      mg_desc text
    );
  else
    alter table dflow_prod."merchGroup" add column if not exists "divisionCode_fk" text;
    alter table dflow_prod."merchGroup" add column if not exists is_active boolean;
  end if;
  insert into dflow_prod."merchGroup"(mg_code,"mgTypeCode","divisionCode_fk",is_active,mg_desc)
  values (v_inactive_code,'05','CW001',true,'INACTIVE CONTRACT '||v_s);

  v_res := plm.sync_core_licensor_from_coldlion(true);
  if not exists (select 1 from core.licensor where code = v_inactive_code and status::text = 'inactive') then
    raise exception 'ColdLion-inactive licensor stayed active despite stale DesignFlow row: %', v_res;
  end if;
  if not exists (select 1 from core.licensor where code = v_active_code and status::text = 'active') then
    raise exception 'ColdLion-active licensor did not become active: %', v_res;
  end if;

  v_res := plm.sync_core_licensor_from_coldlion(true);
  if (v_res->>'created')::int + (v_res->>'coded')::int + (v_res->>'renamed')::int
     + (v_res->>'status_changed')::int + (v_res->>'retired')::int <> 0 then
    raise exception 'second run not idempotent: %', v_res;
  end if;
end;
$$;

rollback;
