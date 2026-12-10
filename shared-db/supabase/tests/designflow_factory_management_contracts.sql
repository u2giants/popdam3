begin;

do $test$
declare
  site uuid;
  trader uuid;
  category uuid;
  actual record;
  order_schema text;
  other_schema text;
begin
  if has_table_privilege('anon', 'plm.designflow_factory_directory', 'select')
    or has_table_privilege('authenticated', 'plm.designflow_factory_directory', 'select')
    or has_table_privilege('authenticated', 'plm.factory_management_profile', 'select')
    or has_table_privilege('authenticated', 'plm.factory_compliance_document', 'select')
    or has_function_privilege('authenticated', 'plm.designflow_factory_order_history(uuid)', 'execute')
  then
    raise exception 'Factory management data must be restricted to the backend role';
  end if;

  insert into core.factory (name, code, party_type) values ('Test production site 7607', 'T7607S', 'factory') returning id into site;
  insert into core.factory (name, code, party_type) values ('Test trading company 7607', 'T7607T', 'trading_company') returning id into trader;
  insert into core.factory_representation (trading_company_id, factory_id) values (trader, site);
  insert into core.product_category (name) values ('Test category 7607') returning id into category;
  insert into core.factory_product_category (factory_id, product_category_id, rank) values (trader, category, 1);
  insert into plm.factory_management_profile (factory_id, local_name, capacity_units, capacity_period)
    values (trader, 'Local company test name', 120, 'month');
  insert into plm.factory_compliance_document (factory_id, kind, title, issued_on, expires_on)
    values (trader, 'certificate', 'Example certificate', current_date, current_date + 20);
  select * into strict actual from plm.designflow_factory_directory where id = trader;
  if actual.party_type is distinct from 'trading_company'
    or actual.local_name is distinct from 'Local company test name'
    or actual.product_categories is distinct from array['Test category 7607']
    or actual.related_companies->0->>'id' is distinct from site::text
    or actual.related_companies->0->>'relationship' is distinct from 'production_site'
  then raise exception 'Incorrect canonical directory projection'; end if;

  select * into strict actual from plm.designflow_factory_directory where id = site;
  if actual.related_companies->0->>'id' is distinct from trader::text
    or actual.related_companies->0->>'relationship' is distinct from 'trading_company'
  then raise exception 'Missing reverse trading company relationship'; end if;

  if exists (select 1 from plm.designflow_factory_order_history(trader))
  then raise exception 'An unmapped test vendor must not show order history'; end if;

  insert into core.factory_source_ref (factory_id, source_system, source_table, source_id, source_code)
    values (trader, 'coldlion', 'Vendor', 'test-7609', 'T7609');
  -- The full ephemeral replay ends with the sandbox migration. This fixture
  -- also runs against production-only and sandbox-only migration selections.
  if position('from dflow_prod."ProdOrderHeader"'
       in pg_get_functiondef('plm.designflow_factory_order_history(uuid)'::regprocedure)) > 0 then
    order_schema := 'dflow_prod';
    other_schema := 'plm';
  else
    order_schema := 'plm';
    other_schema := 'dflow_prod';
  end if;
  execute format($fixture$
    insert into %I."ProdOrderHeader" (id, "prodOrderNo", "vendorCode") overriding system value
    values (-7609, 'T7609-OTHER', 'T7609')
  $fixture$, other_schema);
  execute format($fixture$
    insert into %I."ProdOrderHeader"
      (id, "prodOrderNo", "vendorCode", "prodOrderDate", "origShipDate", actual_etd) overriding system value
    values
      (-7609, 'T7609-ORDER', 'T7609', '2026-01-07', 'bad date', '2026-02-01'),
      (-7610, 'T7609-OLD', 'T7609', '', '2026-02-01', 'bad date')
  $fixture$, order_schema);

  select * into strict actual from plm.designflow_factory_order_history(trader) where order_number = 'T7609-ORDER';
  if actual.order_date is distinct from date '2026-01-07' or actual.planned_ship_date is not null
    or actual.actual_ship_date is distinct from date '2026-02-01'
  then raise exception 'Order history must preserve valid dates and tolerate malformed dates'; end if;

  select * into strict actual from plm.designflow_factory_order_history(trader) where order_number = 'T7609-OLD';
  if actual.order_date is not null or actual.planned_ship_date is distinct from date '2026-02-01'
    or actual.actual_ship_date is not null
  then raise exception 'Order history must retain orders with blank or malformed dates'; end if;

  if exists (select 1 from plm.designflow_factory_order_history(trader) where order_number = 'T7609-OTHER')
  then raise exception 'Order history must exclude the other order source'; end if;
end;
$test$;

rollback;
