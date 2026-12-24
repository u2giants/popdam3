-- Contract test for migrations 20261226163802 and 20261226163905 (#4253): a DesignFlow factory gets
-- the ColdLion vendor codes of its own shared factory, and no other.
-- Rule: docs/business-rules/customers-contacts-and-organizations.md, "no factory
-- should ever see what another factory is doing".
-- All fixtures roll back.
begin;

do $$
declare
  v_tag text := left(replace(gen_random_uuid()::text, '-', ''), 10);
  v_base integer;
  v_a uuid; v_b uuid; v_none uuid;
  v_codes text[];
  v_state text;
begin
  if has_table_privilege('anon', 'dflow_prod.factory_vendor_code', 'select')
     or has_table_privilege('authenticated', 'dflow_prod.factory_vendor_code', 'select') then
    raise exception 'factory vendor codes must not be readable by anon or authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'designflow_prod_tracking_grants')
     and not has_table_privilege('designflow_prod_tracking_grants', 'dflow_prod.factory_vendor_code', 'select') then
    raise exception 'tracking cannot read the factory vendor codes';
  end if;

  select coalesce(max(id), 0) + 1000 into v_base from dflow_prod."Factory";
  insert into dflow_prod."Factory" (id, factory_name) overriding system value values
    (v_base, 'ZZ A ' || v_tag), (v_base + 1, 'ZZ A second entry ' || v_tag),
    (v_base + 2, 'ZZ B ' || v_tag), (v_base + 3, 'ZZ unlinked ' || v_tag);
  insert into core.factory (name, code, status) values ('ZZ A ' || v_tag, 'ZZA' || v_tag, 'active') returning id into v_a;
  insert into core.factory (name, code, status) values ('ZZ B ' || v_tag, 'ZZB' || v_tag, 'active') returning id into v_b;
  insert into core.factory (name, code, status) values ('ZZ none ' || v_tag, 'ZZN' || v_tag, 'active') returning id into v_none;
  insert into core.factory_source_ref (factory_id, source_system, source_table, source_id, confidence) values
    (v_a, 'designflow_plm', 'Factory', v_base::text, 'verified'),
    (v_a, 'designflow_plm', 'Factory', (v_base + 1)::text, 'verified'),
    (v_a, 'coldlion', 'vendors', 'ZZA1' || v_tag, 'verified'),
    (v_a, 'coldlion', 'vendors', 'ZZA2' || v_tag, 'verified'),
    (v_b, 'designflow_plm', 'Factory', (v_base + 2)::text, 'verified'),
    (v_b, 'coldlion', 'vendors', 'ZZB1' || v_tag, 'verified'),
    (v_none, 'designflow_plm', 'Factory', (v_base + 3)::text, 'verified');

  -- include: both entries of the same factory get all of its codes
  select array_agg(vendor_code order by vendor_code) into v_codes
    from dflow_prod.factory_vendor_code where factory_id = v_base;
  if v_codes is distinct from array['ZZA1' || v_tag, 'ZZA2' || v_tag] then
    raise exception 'a factory did not get its own codes: %', v_codes;
  end if;
  select array_agg(vendor_code order by vendor_code) into v_codes
    from dflow_prod.factory_vendor_code where factory_id = v_base + 1;
  if v_codes is distinct from array['ZZA1' || v_tag, 'ZZA2' || v_tag] then
    raise exception 'a second entry of the same factory did not get its codes: %', v_codes;
  end if;

  -- exclude: another factory gets only its own, and an unlinked factory none
  select array_agg(vendor_code order by vendor_code) into v_codes
    from dflow_prod.factory_vendor_code where factory_id = v_base + 2;
  if v_codes is distinct from array['ZZB1' || v_tag] then
    raise exception 'a factory got codes that are not its own: %', v_codes;
  end if;
  if exists (select 1 from dflow_prod.factory_vendor_code where factory_id = v_base + 3) then
    raise exception 'a factory without a ColdLion link got a code';
  end if;

  -- exclude: a probable, possible, unmatched or rejected link gives nothing, on either side
  foreach v_state in array array['probable', 'possible', 'unmatched', 'rejected'] loop
    update core.factory_source_ref set confidence = v_state::app.source_confidence
     where source_system = 'designflow_plm' and source_table = 'Factory' and source_id = (v_base + 2)::text;
    if exists (select 1 from dflow_prod.factory_vendor_code where factory_id = v_base + 2) then
      raise exception 'a % factory link got a code', v_state;
    end if;
    update core.factory_source_ref set confidence = 'verified'
     where source_system = 'designflow_plm' and source_table = 'Factory' and source_id = (v_base + 2)::text;
    update core.factory_source_ref set confidence = v_state::app.source_confidence
     where source_system = 'coldlion' and source_id = 'ZZB1' || v_tag;
    if exists (select 1 from dflow_prod.factory_vendor_code where factory_id = v_base + 2) then
      raise exception 'a % vendor link got a code', v_state;
    end if;
    update core.factory_source_ref set confidence = 'verified'
     where source_system = 'coldlion' and source_id = 'ZZB1' || v_tag;
  end loop;

  -- a code ColdLion does not list is not active
  if exists (select 1 from dflow_prod.factory_vendor_code where factory_id = v_base and is_active) then
    raise exception 'a code absent from ColdLion was reported active';
  end if;
end $$;

rollback;
