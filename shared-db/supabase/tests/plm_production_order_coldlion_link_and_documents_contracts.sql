-- #4710 contracts: plm.production_order_coldlion_link and plm.production_order_document.
-- Synthetic rows only; CI wraps in begin/rollback.
do $$
declare
  v_exact uuid;
  v_prefix uuid;
  v_run uuid := gen_random_uuid();
  v_methods text;
begin
  foreach v_methods in array array['plm.production_order_document', 'plm.production_order_coldlion_link'] loop
    if to_regclass(v_methods) is null then
      raise exception '% missing', v_methods;
    end if;
    if has_table_privilege('anon', v_methods, 'select') or has_table_privilege('authenticated', v_methods, 'select') then
      raise exception 'browser roles must not read %', v_methods;
    end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'plm.production_order_document'::regclass) then
    raise exception 'RLS must be enabled on plm.production_order_document';
  end if;

  insert into plm.production_order (production_order_number) values ('ZZ9001') returning id into v_exact;
  insert into plm.production_order (production_order_number) values ('D99001') returning id into v_prefix;

  insert into coldlion.sync_run (id, endpoint, requested_by)
  values (v_run, '/zztest/prod-history', 'zztest #4710 contract');

  insert into coldlion.prod_history_line
    (company_code, prod_order_no, prod_line_seq, requested_stage_code, stage_code,
     source_observed_at, line_source_hash, run_id, fetched_at, prod_reference_no)
  values
    ('ZZTEST', 990001, 1, 'ISS', 'ISS', now(), repeat('a', 64), v_run, now(), ' zz9001 '),
    ('ZZTEST', 990002, 1, 'ISS', 'ISS', now(), repeat('b', 64), v_run, now(), 'D99001COS'),
    ('ZZTEST', 990003, 1, 'ISS', 'ISS', now(), repeat('c', 64), v_run, now(), 'D990011'),
    ('ZZTEST', 990004, 1, 'ISS', 'ISS', now(), repeat('d', 64), v_run, now(), '');

  select string_agg(coldlion_prod_order_no || ':' || match_method || ':' || production_order_id::text, ','
                    order by coldlion_prod_order_no)
    into v_methods
  from plm.production_order_coldlion_link where coldlion_company_code = 'ZZTEST';
  if v_methods is distinct from
     '990001:reference_exact:' || v_exact || ',990002:reference_prefix:' || v_prefix then
    raise exception 'unexpected link rows: %', v_methods;
  end if;

  insert into plm.production_order_document (production_order_id, document_type) values (v_exact, 'qc');
  begin
    insert into plm.production_order_document (production_order_id, document_type) values (v_exact, 'qc');
    raise exception 'duplicate document accepted';
  exception when unique_violation then null;
  end;
  begin
    insert into plm.production_order_document (production_order_id, document_type) values (v_exact, 'xyz');
    raise exception 'unknown document type accepted';
  exception when check_violation then null;
  end;
  begin
    insert into plm.production_order_document (production_order_id, document_type) values (gen_random_uuid(), 'pl');
    raise exception 'orphan document accepted';
  exception when foreign_key_violation then null;
  end;
end
$$;
