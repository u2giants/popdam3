-- Rollback-safe contracts for 20261112232209 / issue #6194 (core.property daily sync from ColdLion landing).
begin;

do $$
declare
  v_lic uuid; v_a uuid; v_c uuid; v_keep uuid; v_res jsonb; v_row record; v_parent bigint; v_run uuid;
  v_s text := upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  v_fake_app boolean := to_regclass('dflow_prod."merchGroup"') is null;
begin
  -- Only fixture MG06 rows in scope for this test.
  delete from coldlion.merch_group_detail where mg_type_code = '06';

  insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
  values(pg_backend_pid(),txid_current(),'core.licensor','scrape_consolidation',gen_random_uuid(),repeat('1',64),'6194-contract',array['name','code','status'],clock_timestamp()+interval '1 minute');
  insert into core.licensor(name,code,status) values('6194 Licensor','L'||v_s,'active') returning id into v_lic;

  insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
  select pg_backend_pid(),txid_current(),'core.property','licensing_review_create',gen_random_uuid(),repeat(g::text,64),'6194-contract',array['licensor_id','name','code','status'],clock_timestamp()+interval '1 minute'
    from generate_series(2,4) g;
  insert into core.property(licensor_id,name,code,status) values(v_lic,'OLD NAME','A'||v_s,'potential') returning id into v_a;   -- coded, will be renamed + inactivated
  insert into core.property(licensor_id,name,code,status) values(v_lic,'Codeless Value',null,'potential') returning id into v_c; -- code-less, will get its code
  insert into core.property(licensor_id,name,code,status) values(v_lic,'Not In ColdLion','K'||v_s,'potential') returning id into v_keep;

  -- App-list parent for the code-less and new values (production has dflow_prod; CI builds a stand-in).
  if v_fake_app then
    create schema if not exists dflow_prod;
    create table dflow_prod."merchGroup"(mg_id serial primary key, mg_code text, "mgTypeCode" text, parent_id int);
  end if;
  insert into dflow_prod."merchGroup"(mg_code, "mgTypeCode") values ('L'||v_s,'05') returning mg_id into v_parent;
  insert into dflow_prod."merchGroup"(mg_code, "mgTypeCode", parent_id) values ('C'||v_s,'06',v_parent),('N'||v_s,'06',v_parent);

  insert into coldlion.sync_run(endpoint, requested_by) values ('/merchGroupDetails','6194-contract') returning id into v_run;
  insert into coldlion.merch_group_header(company_code,division_code,mg_type_code,mg_type_desc,run_id,fetched_at,source_hash,first_seen_at,last_seen_at)
  values ('FIX6194','CW001','06','Property',v_run,now(),repeat('e',64),now(),now()),
         ('FIX6194','SP001','06','Property',v_run,now(),repeat('f',64),now(),now());
  insert into coldlion.merch_group_detail(company_code,division_code,mg_type_code,mg_code,mg_category,run_id,fetched_at,source_hash,first_seen_at,last_seen_at,mg_desc,active) values
   ('FIX6194','CW001','06','A'||v_s,'',v_run,now(),repeat('a',64),now(),now(),'New Name','N'),
   ('FIX6194','SP001','06','A'||v_s,'',v_run,now(),repeat('a',64),now(),now(),'New Name','N'),
   ('FIX6194','CW001','06','C'||v_s,'',v_run,now(),repeat('a',64),now(),now(),'CODELESS VALUE','Y'),
   ('FIX6194','CW001','06','N'||v_s,'',v_run,now(),repeat('a',64),now(),now(),'Brand New','Y'),
   ('FIX6194','CW001','06','Z'||v_s,'',v_run,now(),repeat('a',64),now(),now(),'No Licensor','Y');

  -- Report-only run writes nothing.
  v_res := plm.sync_core_property_from_coldlion(false);
  if (select name from core.property where id = v_a) <> 'OLD NAME' then raise exception 'dry run changed a row'; end if;
  if (v_res->>'created')::int <> 1 or (v_res->>'skipped_no_licensor')::int <> 1 then raise exception 'dry run counts wrong: %', v_res; end if;

  v_res := plm.sync_core_property_from_coldlion(true);

  select * into v_row from core.property where id = v_a;
  if v_row.name <> 'New Name' or v_row.status::text <> 'inactive' or v_row.metadata->'coldlion_sync'->>'previous_name' <> 'OLD NAME' then
    raise exception 'coded row not synced: % %', v_row.name, v_row.status;
  end if;
  select * into v_row from core.property where id = v_c;
  if v_row.code <> 'C'||v_s or v_row.name <> 'CODELESS VALUE' or v_row.status::text <> 'active' then raise exception 'code-less row not coded: %', v_row; end if;
  select * into v_row from core.property where licensor_id = v_lic and code = 'N'||v_s;
  if v_row.id is null or v_row.name <> 'Brand New' or v_row.status::text <> 'active' then raise exception 'new row not created active'; end if;
  if (select status::text from core.property where id = v_keep) <> 'potential' then raise exception 'row outside ColdLion was touched'; end if;
  if exists (select 1 from core.property where code = 'Z'||v_s) then raise exception 'value without licensor was guessed'; end if;

  -- Second run is a no-op.
  v_res := plm.sync_core_property_from_coldlion(true);
  if (v_res->>'created')::int + (v_res->>'renamed')::int + (v_res->>'status_changed')::int + (v_res->>'coded')::int <> 0 then
    raise exception 'second run not idempotent: %', v_res;
  end if;
  if (select count(*) from plm.coldlion_property_sync_run where applied) < 2 then raise exception 'runs not logged'; end if;

  -- Skipped active value raises ONE visible alert naming the code and the reason (three runs, one alert).
  if (select count(*) from plm.taxonomy_sync_alert
       where source_name = 'coldlion_core_property_sync' and acknowledged_at is null
         and payload->'codes' = jsonb_build_array('Z'||v_s)) <> 1 then
    raise exception 'skipped value did not raise exactly one alert';
  end if;
  if not exists (select 1 from plm.taxonomy_sync_alert where source_name = 'coldlion_core_property_sync'
                  and reason like 'unresolved_licensor:%' and reason like '%Z'||v_s||'%' and severity = 'warning') then
    raise exception 'alert does not name the code and reason';
  end if;
  -- Once acknowledged, a later run with the same skip alerts again.
  update plm.taxonomy_sync_alert set acknowledged_at = now(), acknowledged_by = '6194-contract'
   where source_name = 'coldlion_core_property_sync' and payload->'codes' = jsonb_build_array('Z'||v_s);
  perform plm.sync_core_property_from_coldlion(false);
  if (select count(*) from plm.taxonomy_sync_alert where source_name = 'coldlion_core_property_sync'
       and acknowledged_at is null and payload->'codes' = jsonb_build_array('Z'||v_s)) <> 1 then
    raise exception 'acknowledged alert was not re-raised';
  end if;
  -- An inactive skipped value alone raises nothing.
  insert into plm.coldlion_property_sync_run(applied, counts, skipped)
  values (false, '{}'::jsonb, jsonb_build_array(jsonb_build_object('code','Y'||v_s,'name','x','active',false)));
  if exists (select 1 from plm.taxonomy_sync_alert where payload->'codes' ? ('Y'||v_s)) then
    raise exception 'inactive skipped value raised an alert';
  end if;
  -- #6322: a new code set raises its own alert; the newest open alert names every code still skipped.
  insert into plm.coldlion_property_sync_run(applied, counts, skipped)
  values (false, '{}'::jsonb, jsonb_build_array(
    jsonb_build_object('code','Z'||v_s,'name','x','active',true),
    jsonb_build_object('code','W'||v_s,'name','x','active',true)));
  if (select payload->'codes' from plm.taxonomy_sync_alert where source_name = 'coldlion_core_property_sync'
       and acknowledged_at is null order by (payload->>'sync_run_id')::bigint desc limit 1) <> jsonb_build_array('W'||v_s, 'Z'||v_s) then
    raise exception 'newest open alert does not carry the full current code set';
  end if;
  -- #6322: malformed entries never break the run insert (and so never break the sync).
  insert into plm.coldlion_property_sync_run(applied, counts, skipped)
  values (false, '{}'::jsonb, jsonb_build_array('junk'::text,
    jsonb_build_object('code','V'||v_s,'active','maybe'),
    jsonb_build_object('code',null,'active',true)));
  insert into plm.coldlion_property_sync_run(applied, counts, skipped)
  values (false, '{}'::jsonb, '{"not":"an array"}'::jsonb);
  if exists (select 1 from plm.taxonomy_sync_alert where payload->'codes' ? ('V'||v_s)) then
    raise exception 'malformed active value raised an alert';
  end if;

  -- #2541: an owner-retired property stays inactive even when ColdLion still reports it active,
  -- while an ordinary inactive property without owner_ruling.status='inactive' still reactivates.
  insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
  select pg_backend_pid(),txid_current(),'core.property','coldlion_status',gen_random_uuid(),repeat(g::text,64),'2541-contract',array['status'],clock_timestamp()+interval '1 minute'
    from generate_series(8,9) g;
  update core.property
     set status = 'inactive'::app.entity_status,
         metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('owner_ruling', jsonb_build_object('status', 'inactive'))
   where id = v_c;
  update core.property
     set status = 'inactive'::app.entity_status
   where licensor_id = v_lic and code = 'N'||v_s;
  v_res := plm.sync_core_property_from_coldlion(true);
  if (select status::text from core.property where id = v_c) <> 'inactive' then
    raise exception '#2541 contract: ColdLion sync reactivated owner-retired property';
  end if;
  if (select status::text from core.property where licensor_id = v_lic and code = 'N'||v_s) <> 'active' then
    raise exception '#2541 contract: ColdLion sync failed to reactivate ordinary inactive property';
  end if;
  if (v_res->>'status_changed')::int <> 1 then
    raise exception '#2541 contract: expected status_changed=1, got %', v_res;
  end if;
end;
$$;

rollback;
