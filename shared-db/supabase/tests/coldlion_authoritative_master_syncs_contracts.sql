-- Rollback-only contracts for issue #7823. All ColdLion rows below are synthetic.
begin;

do $contract$
declare
  v_definer boolean;
  v_oid regprocedure;
  v_run uuid;
  v_prefix text := upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  v_payload jsonb;
  v_result jsonb;
  v_before bigint;
  v_group_id uuid;
  v_size_n text := 'N'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  v_size_blank text := 'B'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  v_size_y text := 'Y'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  v_factory uuid;
begin
  -- A: the existing importer keeps its shape and live auto-flow, while active
  -- supplies the status only when the payload has no explicit status.
  if pg_get_functiondef('plm.import_item_master_data(jsonb)'::regprocedure) not like '%sync_new_items_into_style_tracker%'
     or pg_get_functiondef('plm.import_item_master_data(jsonb)'::regprocedure) not like $pattern$%when upper(btrim(coalesce(x->>'active', ''))) = 'N' then 'inactive'%$pattern$ then
    raise exception 'A: item importer lost live auto-flow or ColdLion active status projection';
  end if;
  v_payload := jsonb_build_object('sweepId',gen_random_uuid(),'terminalReached',true,'minimumSilverRatio',1,
    'items',jsonb_build_array(
      jsonb_build_object('companyCode','EDGEHOME','divisionCode','CW001','itemNo','T'||v_prefix||'Y','active','Y'),
      jsonb_build_object('companyCode','EDGEHOME','divisionCode','CW001','itemNo','T'||v_prefix||'B','active',''),
      jsonb_build_object('companyCode','EDGEHOME','divisionCode','CW001','itemNo','T'||v_prefix||'N','active','N'),
      jsonb_build_object('companyCode','EDGEHOME','divisionCode','CW001','itemNo','T'||v_prefix||'E','active','Y','status','inactive')));
  perform * from plm.import_item_master_data(v_payload);
  if exists(select 1 from plm.item_import where item_no in ('T'||v_prefix||'Y','T'||v_prefix||'B') and status<>'active')
     or (select status from plm.item_import where item_no='T'||v_prefix||'N')<>'inactive'
     or (select status from plm.item_import where item_no='T'||v_prefix||'E')<>'inactive'
     or exists(select 1 from plm.item p join (values
        ('EDGEHOME|CW001|T'||v_prefix||'Y','active'),('EDGEHOME|CW001|T'||v_prefix||'B','active'),
        ('EDGEHOME|CW001|T'||v_prefix||'N','inactive'),('EDGEHOME|CW001|T'||v_prefix||'E','inactive')) expected(source_id,status)
       on p.source_id=expected.source_id where p.status is distinct from expected.status) then
    raise exception 'A: active Y/blank, N, explicit status, or canonical item status projection failed';
  end if;

  -- B: exercise the MG05 seed projection: licensed divisions are included and
  -- EH001's same slot is excluded even if its label resembles a master category.
  insert into coldlion.sync_run(endpoint,requested_by) values('/merchGroupHeaders','7823-contract') returning id into v_run;
  insert into coldlion.merch_group_header(company_code,division_code,mg_type_code,mg_type_desc,run_id,fetched_at,source_hash,first_seen_at,last_seen_at)
  values('EDGEHOME','CW001','05','Licensor',v_run,now(),repeat('8',64),now(),now()),
        ('EDGEHOME','SP001','05','Licensor',v_run,now(),repeat('9',64),now(),now()),
        ('EDGEHOME','EH001','05','Art Themes',v_run,now(),repeat('a',64),now(),now()) on conflict do nothing;
  insert into plm.merch_group_header(company_code,division_code,mg_type_code,mg_type_desc,raw,imported_at,updated_at,source_hash,last_seen_at)
  select h.company_code,h.division_code,h.mg_type_code,h.mg_type_desc,to_jsonb(h),h.last_seen_at,now(),h.source_hash,h.last_seen_at
  from coldlion.merch_group_header h where h.company_code='EDGEHOME' and h.division_code in ('CW001','SP001')
    and h.mg_type_code='05' and lower(btrim(h.mg_type_desc))='licensor'
  on conflict(company_code,division_code,mg_type_code) do update set mg_type_desc=excluded.mg_type_desc,raw=excluded.raw,
    source_hash=excluded.source_hash,last_seen_at=excluded.last_seen_at,imported_at=excluded.imported_at,updated_at=now()
  where plm.merch_group_header.mg_type_desc is distinct from excluded.mg_type_desc
     or plm.merch_group_header.last_seen_at is distinct from excluded.last_seen_at;
  if (select count(*) from plm.merch_group_header where company_code='EDGEHOME' and division_code in ('CW001','SP001')
      and mg_type_code='05' and lower(btrim(mg_type_desc))='licensor' and source_hash is not null and raw is not null
      and last_seen_at is not null and imported_at is not null and updated_at is not null)<2
     or exists(select 1 from plm.merch_group_header where company_code='EDGEHOME' and division_code='EH001' and mg_type_code='05' and lower(btrim(mg_type_desc))='licensor') then
    raise exception 'B: MG05 licensor header seed omitted licensed rows, provenance, or division exclusion';
  end if;

  -- C: a dry run reports exact insert/update counts without changing canonical rows;
  -- apply creates the hierarchy, normalizes blank active to Y and preserves metadata.
  insert into coldlion.sync_run(endpoint,requested_by) values('/merchGroupDetails','7823-contract') returning id into v_run;
  insert into coldlion.merch_group_header(company_code,division_code,mg_type_code,mg_type_desc,run_id,fetched_at,source_hash,first_seen_at,last_seen_at)
  values('EDGEHOME','CW001','98','Contract Test',v_run,now(),repeat('a',64),now(),now()),
        ('EDGEHOME','SP001','98','Contract Test',v_run,now(),repeat('b',64),now(),now())
  on conflict do nothing;
  insert into coldlion.merch_group_detail(company_code,division_code,mg_type_code,mg_code,mg_category,mg_desc,active,run_id,fetched_at,source_hash,first_seen_at,last_seen_at)
  values('EDGEHOME','CW001','98',v_prefix||'A',v_prefix||'C','renamed','',v_run,now(),repeat('b',64),now(),now()),
        ('EDGEHOME','CW001','98',v_prefix||'B',v_prefix||'C','new value','N',v_run,now(),repeat('c',64),now(),now()),
        ('EDGEHOME','SP001','98',v_prefix||'S',v_prefix||'D','SP value','Y',v_run,now(),repeat('d',64),now(),now());
  insert into core.merch_group(parent_id,code,name,level,metadata)
  values(null,'CW001','CW001',1,jsonb_build_object('source','coldlion.merch_group_detail','source_identity','L1|CW001'))
  on conflict do nothing;
  insert into core.merch_group(parent_id,code,name,level,metadata)
  select id,'98','98',2,jsonb_build_object('source','coldlion.merch_group_detail','source_identity','L2|CW001|98')
    from core.merch_group where metadata->>'source_identity'='L1|CW001'
  on conflict do nothing;
  insert into core.merch_group(parent_id,code,name,level,metadata)
  select id,v_prefix||'C',v_prefix||'C',3,jsonb_build_object('source','coldlion.merch_group_detail','source_identity','L3|CW001|98|'||v_prefix||'C')
    from core.merch_group where metadata->>'source_identity'='L2|CW001|98'
  on conflict do nothing;
  insert into core.merch_group(parent_id,code,name,level,metadata)
  select id,v_prefix||'A','old name',4,jsonb_build_object('source','coldlion.merch_group_detail',
      'source_identity','L4|EDGEHOME|CW001|98|'||v_prefix||'C|'||v_prefix||'A','active','N','dflow_mg_id',7823001)
    from core.merch_group where metadata->>'source_identity'='L3|CW001|98|'||v_prefix||'C'
  on conflict do nothing;
  select count(*) into v_before from core.merch_group;
  v_result:=plm.sync_core_merch_group_from_coldlion(false);
  if (select count(*) from core.merch_group)<>v_before or (v_result->>'inserted_l4')::int<1 or (v_result->>'updated_l4')::int<1 then
    raise exception 'C: dry run wrote rows or reported incorrect L4 counts: %',v_result;
  end if;
  perform plm.sync_core_merch_group_from_coldlion(true);
  select id into v_group_id from core.merch_group where metadata->>'source_identity'='L4|EDGEHOME|CW001|98|'||v_prefix||'C|'||v_prefix||'A';
  if (select name from core.merch_group where id=v_group_id)<>'renamed'
     or (select metadata->>'active' from core.merch_group where id=v_group_id)<>'Y'
     or (select metadata->>'dflow_mg_id' from core.merch_group where id=v_group_id)<>'7823001'
     or not exists(select 1 from core.merch_group where metadata->>'source_identity'='L4|EDGEHOME|CW001|98|'||v_prefix||'C|'||v_prefix||'B')
     or not exists(select 1 from core.merch_group g join core.merch_group p on p.id=g.parent_id
        join core.merch_group t on t.id=p.parent_id join core.merch_group d on d.id=t.parent_id
        where g.metadata->>'source_identity'='L4|EDGEHOME|SP001|98|'||v_prefix||'D|'||v_prefix||'S'
          and g.level=4 and p.level=3 and t.level=2 and d.level=1) then
    raise exception 'C: apply failed to insert/update L1-L4 or preserve existing metadata';
  end if;

  -- D: below-band data is an ordinary skip. At-band data spans all three allowed
  -- divisions, retains blank-active sizes, and retires an explicit N safely.
  insert into coldlion.merch_group_header(company_code,division_code,mg_type_code,mg_type_desc,run_id,fetched_at,source_hash,first_seen_at,last_seen_at)
  select 'EDGEHOME',d,'04','Size',v_run,now(),repeat('d',64),now(),now() from unnest(array['CW001','EH001','SP001']) d on conflict do nothing;
  v_result:=plm.sync_core_product_size_from_coldlion(false);
  if coalesce((v_result->>'skipped')::boolean,false) is not true then raise exception 'D: below-band size feed did not skip: %',v_result; end if;
  insert into core.product_size(company_code,division_code,mg_type_code,code,label,label_source,status)
  values('EDGEHOME','CW001','04',v_size_n,'N fixture','coldlion','active'),('EDGEHOME','EH001','04',v_size_blank,'Blank fixture','coldlion','active'),('EDGEHOME','SP001','04',v_size_y,'Y fixture','coldlion','active');
  insert into coldlion.merch_group_detail(company_code,division_code,mg_type_code,mg_code,mg_category,mg_desc,active,run_id,fetched_at,source_hash,first_seen_at,last_seen_at)
  select s.company_code,s.division_code,'04',s.code,'',s.label,'Y',v_run,now(),repeat('e',64),now(),now()
  from core.product_size s where s.company_code='EDGEHOME' and s.division_code in ('CW001','EH001','SP001') and s.mg_type_code='04' and s.status='active'
  on conflict(company_code,division_code,mg_type_code,mg_category,mg_code) do update set active='Y',last_seen_at=now();
  insert into coldlion.merch_group_detail(company_code,division_code,mg_type_code,mg_code,mg_category,mg_desc,active,run_id,fetched_at,source_hash,first_seen_at,last_seen_at)
  select 'EDGEHOME',case when g%3=0 then 'CW001' when g%3=1 then 'EH001' else 'SP001' end,'04',v_prefix||g,'','Fixture '||g,'Y',v_run,now(),repeat('f',64),now(),now()
  from generate_series(1,510) g
  on conflict(company_code,division_code,mg_type_code,mg_category,mg_code) do nothing;
  update coldlion.merch_group_detail set active='N' where company_code='EDGEHOME' and mg_type_code='04' and mg_code=v_size_n;
  update coldlion.merch_group_detail set active='' where company_code='EDGEHOME' and mg_type_code='04' and mg_code=v_size_blank;
  v_result:=plm.sync_core_product_size_from_coldlion(true);
  if coalesce((v_result->>'skipped')::boolean,false) or (select status::text from core.product_size where code=v_size_n)<>'inactive'
     or (select retired_at from core.product_size where code=v_size_n) is null
     or (select status::text from core.product_size where code=v_size_blank)<>'active'
     or exists(select 1 from core.product_size where division_code='EP001' and code like v_prefix||'%') then
    raise exception 'D: at-band sync, blank-as-active, N retirement, or EP001 exclusion failed: %',v_result;
  end if;

  -- E: fresh vendor codes populate the typed mirror, match by normalized name,
  -- honor exclusions, and aggregate activity across multiple codes.
  insert into core.factory(name,code,status,country,metadata)
  values('Synthetic Placeholder '||v_prefix||' Ltd',v_prefix||'PH','active',null,jsonb_build_object('code_is_designflow_placeholder',true));
  insert into core.factory(name,code,status) values('Contract Multi-Code Factory '||v_prefix,v_prefix||'MC','active');
  select id into v_factory from core.factory where code=v_prefix||'MC';
  insert into core.factory(name,code,status) values('Contract Inactive Factory '||v_prefix,v_prefix||'IN','active');
  insert into plm.vendor_exclusion(source_system,source_table,source_id,reason) values('coldlion','vendors',v_prefix||'EX','contract test') on conflict do nothing;
  insert into coldlion.vendor(company_code,vendor_code,vendor_desc,country_code,active,run_id,fetched_at,source_hash,first_seen_at,last_seen_at) values
    ('EDGEHOME',v_prefix||'CL','SYNTHETIC  PLACEHOLDER '||v_prefix||' LTD','CN','Y',v_run,now(),repeat('1',64),now(),now()),
    ('EDGEHOME',v_prefix||'M1','Contract Multi-Code Factory '||v_prefix,'CN','Y',v_run,now(),repeat('2',64),now(),now()),
    ('EDGEHOME',v_prefix||'M2','Contract Multi-Code Factory '||v_prefix,'CN','N',v_run,now(),repeat('3',64),now(),now()),
    ('EDGEHOME',v_prefix||'IN','Contract Inactive Factory '||v_prefix,'CN','N',v_run,now(),repeat('4',64),now(),now()),
    ('EDGEHOME',v_prefix||'EX','Excluded Factory '||v_prefix,'CN','Y',v_run,now(),repeat('5',64),now(),now()),
    ('EDGEHOME',v_prefix||'BL','   ','CN','Y',v_run,now(),repeat('6',64),now(),now());
  insert into core.factory_source_ref(factory_id,source_system,source_table,source_id,source_code,confidence,raw)
  values(v_factory,'coldlion','vendors',v_prefix||'M1',v_prefix||'M1','verified','{}'),(v_factory,'coldlion','vendors',v_prefix||'M2',v_prefix||'M2','verified','{}');
  perform plm.sync_erp_vendor_from_landing(true);
  if (select count(*) from core.factory where upper(regexp_replace(name,'[^A-Za-z0-9]','','g'))=upper(regexp_replace('SYNTHETIC  PLACEHOLDER '||v_prefix||' LTD','[^A-Za-z0-9]','','g')))<>1
     or not exists(select 1 from core.factory_source_ref where source_system='coldlion' and source_table='vendors' and source_id=v_prefix||'CL' and factory_id=(select id from core.factory where code=v_prefix||'CL'))
     or not exists(select 1 from plm.erp_vendor where vendor_code=v_prefix||'EX')
     or exists(select 1 from core.factory_source_ref where source_system='coldlion' and source_table='vendors' and source_id=v_prefix||'EX')
     or (select status::text from core.factory where id=(select factory_id from core.factory_source_ref where source_system='coldlion' and source_table='vendors' and source_id=v_prefix||'M1' limit 1))<>'active'
     or (select status::text from core.factory where code=v_prefix||'IN')<>'inactive'
     or exists(select 1 from core.factory_source_ref where source_system='coldlion' and source_table='vendors' and source_id=v_prefix||'BL') then
    raise exception 'E: vendor name-linking, exclusion, multi-code status, inactive status, blank-name skip, or silver mirror failed';
  end if;

  -- F: both jobs keep their named schedules and the seven-call job includes each importer.
  if to_regclass('cron.job') is not null and (
    not exists(select 1 from cron.job where jobname='coldlion-core-property-sync' and schedule='30 15 * * *')
     or not exists(select 1 from cron.job where jobname='coldlion-nightly-masters-sync' and schedule='30 6 * * *'
      and command like '%sync_core_licensor_from_coldlion%' and command like '%sync_core_property_from_coldlion%'
      and command like '%sync_core_merch_group_from_coldlion%' and command like '%sync_core_product_size_from_coldlion%'
      and command like '%sync_erp_vendor_from_landing%' and command like '%import_coldlion_salespersons%'
      and command like '%import_coldlion_seasons%')) then
    raise exception 'F: ColdLion property or seven-call nightly cron schedule is missing';
  end if;

  foreach v_oid in array array[
    'plm.sync_core_merch_group_from_coldlion(boolean)'::regprocedure,
    'plm.sync_core_product_size_from_coldlion(boolean)'::regprocedure,
    'plm.sync_erp_vendor_from_landing(boolean)'::regprocedure
  ] loop
    select prosecdef into v_definer from pg_proc where oid=v_oid;
    if not v_definer or has_function_privilege('anon',v_oid,'EXECUTE') or has_function_privilege('authenticated',v_oid,'EXECUTE')
       or not has_function_privilege('service_role',v_oid,'EXECUTE') then
      raise exception 'ACL/security contract failed for %',v_oid;
    end if;
  end loop;
end
$contract$;

rollback;
