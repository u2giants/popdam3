-- DesignFlow reads the shared customer list (#4253).
-- Disposable database transaction only; harness owns BEGIN/ROLLBACK.
-- Break-the-suite check: dropping the allocation trigger, offering an inactive
-- customer, unmarking a prospect or widening the grants must fail a phase here.

do $phase1$
begin
  if (select string_agg(attname || ' ' || format_type(atttypid, atttypmod), ',' order by attnum)
        from pg_attribute where attrelid = 'dflow_prod.customers'::regclass and attnum > 0 and not attisdropped)
     is distinct from 'customers_id integer,customers_name character varying(255),customers_email character varying(255),customers_level character varying(255),customers_notes character varying(255),customers_passw character varying(255),customers_expire character varying(255),customers_status character varying(255),customers_auditlog character varying(255),customers_dilution character varying(255),customers_lastname character varying(255),customers_phonenum character varying(255),customers_subscription character varying(255),customers_logistic_load character varying(255),customers_subleveladmin character varying(255),customers_notificationsms character varying(255),customers_notificationemail character varying(255),customers_airbyte_emitted_at timestamp with time zone,customers_airbyte_customers_hashid text,customers_code character varying,customers_logo character varying(500)' then
    raise exception 'phase 1: the customer columns DesignFlow reads changed';
  end if;
end $phase1$;

do $phase2$
declare
  v_prospect uuid; v_active uuid; v_off uuid; v_on uuid; v_otherco uuid; v_unlabelled uuid; v_live integer;
  r record;
begin
  insert into core.customer (name, status, is_potential, customer_status) values ('T4253 Prospect', 'potential', true, 'POTENTIAL_CUSTOMER') returning id into v_prospect;
  insert into core.customer (name, nickname, status, is_potential, dilution, customer_status) values ('T4253 ACTIVE INC', 'T4253 Active', 'active', false, 6.6, 'ACTIVE_CUSTOMER') returning id into v_active;
  insert into core.customer (name, status, is_potential, customer_status) values ('T4253 Off', 'inactive', true, 'POTENTIAL_CUSTOMER') returning id into v_off;
  insert into core.customer (name, status, is_potential, customer_status) values ('T4253 Switched On', 'active', false, 'POTENTIAL_CUSTOMER') returning id into v_on;
  insert into core.customer (name, status, is_potential, customer_status) values ('T4253 Other', 'active', false, 'OTHER') returning id into v_otherco;
  insert into core.customer (name, status, is_potential) values ('T4253 Unlabelled', 'active', false) returning id into v_unlabelled;

  -- A prospect switched on with an active status is still a prospect (factories never see it).
  select v.* into r from dflow_prod.customers v join dflow_prod.customer_number n using (customers_id) where n.customer_id = v_on;
  if r.customers_status is distinct from 'ACTIVE' or r.customers_level is distinct from 'POTENTIAL' then
    raise exception 'phase 2: an active-status prospect lost its mark: %', r;
  end if;
  -- Companies CRM labels other, or not at all, are not customers (owner rule 2026-12-17).
  if exists (select 1 from dflow_prod.customer_number where customer_id in (v_otherco, v_unlabelled)) then
    raise exception 'phase 2: a company that is not a customer got a number';
  end if;

  select v.* into r from dflow_prod.customers v join dflow_prod.customer_number n using (customers_id) where n.customer_id = v_prospect;
  if r.customers_status is distinct from 'ACTIVE' or r.customers_level is distinct from 'POTENTIAL' or r.customers_dilution is not null then
    raise exception 'phase 2: prospect not offered, not marked, or given a dilution: %', r;
  end if;
  select v.* into r from dflow_prod.customers v join dflow_prod.customer_number n using (customers_id) where n.customer_id = v_active;
  if r.customers_name is distinct from 'T4253 Active' or r.customers_level is not null or r.customers_dilution is distinct from '6.6' then
    raise exception 'phase 2: active customer differs: %', r;
  end if;
  if exists (select 1 from dflow_prod.customer_number where customer_id = v_off) then
    raise exception 'phase 2: a switched-off prospect got a number';
  end if;

  update core.customer set status = 'potential' where id = v_off;
  if not exists (select 1 from dflow_prod.customers v join dflow_prod.customer_number n using (customers_id)
                  where n.customer_id = v_off and v.customers_status = 'ACTIVE') then
    raise exception 'phase 2: a reactivated prospect is not offered';
  end if;
  update core.customer set status = 'inactive' where id = v_off;
  if not exists (select 1 from dflow_prod.customers v join dflow_prod.customer_number n using (customers_id)
                  where n.customer_id = v_off and v.customers_status = 'INACTIVE' and v.customers_name = 'T4253 Off') then
    raise exception 'phase 2: a switched-off customer is offered, or its number stopped resolving';
  end if;
  -- A customer CRM reclassifies as other stops being offered.
  select customers_id into v_live from dflow_prod.customer_number where customer_id = v_active;
  update core.customer set customer_status = 'OTHER' where id = v_active;
  if (select customers_status from dflow_prod.customers where customers_id = v_live) is distinct from 'INACTIVE' then
    raise exception 'phase 2: a company reclassified as other is still offered';
  end if;
  update core.customer set customer_status = 'ACTIVE_CUSTOMER' where id = v_active;
end $phase2$;

do $phase3$
declare
  v_id integer; v_customer uuid; v_other uuid; v_other_id integer;
begin
  insert into dflow_prod.customers (customers_name, customers_dilution, customers_code)
  values ('T4253 From DesignFlow', '2.5', 'T42') returning customers_id into v_id;
  select customer_id into v_customer from dflow_prod.customer_number where customers_id = v_id;
  if not exists (select 1 from core.customer where id = v_customer and status = 'potential' and is_potential and dilution = 2.5) then
    raise exception 'phase 3: a customer added in DesignFlow is not a shared prospect';
  end if;
  begin
    insert into dflow_prod.customers (customers_name) values ('t4253  from designflow');
    raise exception 'phase 3: a duplicate customer was accepted';
  exception when unique_violation then null;
  end;

  update dflow_prod.customers set customers_dilution = '3', customers_name = 'T4253 Renamed' where customers_id = v_id;
  if not exists (select 1 from core.customer where id = v_customer and dilution = 3 and nickname = 'T4253 Renamed') then
    raise exception 'phase 3: an edit did not reach the shared customer';
  end if;
  delete from dflow_prod.customers where customers_id = v_id;
  if not exists (select 1 from dflow_prod.customers where customers_id = v_id and customers_status = 'INACTIVE')
     or not exists (select 1 from core.customer where id = v_customer and status = 'potential') then
    raise exception 'phase 3: delete must hide the number only';
  end if;
  update dflow_prod.customers set customers_status = 'ACTIVE' where customers_id = v_id;
  update core.customer set status = 'inactive' where id = v_customer;
  update dflow_prod.customers set customers_status = 'INACTIVE' where customers_id = v_id;
  begin
    update dflow_prod.customers set customers_status = 'ACTIVE' where customers_id = v_id;
  exception when check_violation then null;
  end;
  if (select customers_status from dflow_prod.customers where customers_id = v_id) is distinct from 'INACTIVE' then
    raise exception 'phase 3: DesignFlow switched on a customer that is off in the shared list';
  end if;

  insert into core.customer (name, status, is_potential, customer_status) values ('T4253 Survivor', 'active', false, 'ACTIVE_CUSTOMER') returning id into v_other;
  select customers_id into v_other_id from dflow_prod.customer_number where customer_id = v_other;
  begin
    update dflow_prod.customers set customers_phonenum = '555' where customers_id = v_id;
    raise exception 'phase 3: a contact detail was accepted and would be lost';
  exception when check_violation then null;
  end;
  -- Contact details live in CRM only (owner rule): an email is refused, never kept here.
  begin
    update dflow_prod.customers set customers_email = 'buyer@example.com' where customers_id = v_id;
    raise exception 'phase 3: an email was accepted outside CRM';
  exception when check_violation then null;
  end;
  update dflow_prod.customers set customers_email = '' where customers_id = v_id;
  perform core.merge_customer(v_customer, v_other, false);
  begin
    update dflow_prod.customers set customers_status = 'ACTIVE' where customers_id = v_id;
    raise exception 'phase 3: a combined number was switched back on';
  exception when check_violation then null;
  end;
  if (select customer_id from dflow_prod.customer_number where customers_id = v_id) is distinct from v_other
     or (select customers_status from dflow_prod.customers where customers_id = v_id) is distinct from 'INACTIVE'
     or (select customers_name from dflow_prod.customers where customers_id = v_id) is null
     or (select customers_status from dflow_prod.customers where customers_id = v_other_id) is distinct from 'ACTIVE' then
    raise exception 'phase 3: merged customer numbers differ';
  end if;
end $phase3$;

do $delete$
declare
  v_unused uuid; v_used uuid; v_id integer;
begin
  insert into core.customer (name, status, customer_status) values ('T4253 Unused', 'potential', 'POTENTIAL_CUSTOMER') returning id into v_unused;
  insert into core.customer (name, status, customer_status) values ('T4253 Used', 'potential', 'POTENTIAL_CUSTOMER') returning id into v_used;
  select customers_id into v_id from dflow_prod.customer_number where customer_id = v_used;
  insert into dflow_prod.item_customer_selling (item_id, customer_id, selling_signal) values (-4253, v_id, 'green');
  delete from core.customer where id = v_unused;
  if exists (select 1 from dflow_prod.customer_number where customer_id = v_unused) then
    raise exception 'delete: an unused customer left its number behind';
  end if;
  begin
    delete from core.customer where id = v_used;
    raise exception 'delete: a customer used in DesignFlow was deleted';
  exception when foreign_key_violation then null;
  end;
end $delete$;

do $phase4$
begin
  if exists (select 1 from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p
              where has_table_privilege('designflow_prod_backend_grants', 'dflow_prod.customers', p) is distinct from (p <> 'TRUNCATE')
                 or has_table_privilege('designflow_prod_item_master_grants', 'dflow_prod.customers', p) is distinct from (p = 'SELECT')
                 or has_table_privilege('designflow_prod_tracking_grants', 'dflow_prod.customers', p) is distinct from (p = 'SELECT')
                 or has_table_privilege('designflow_prod_backend_grants', 'dflow_prod.customer_number', p)
                 or has_table_privilege('authenticated', 'dflow_prod.customers', p)
                 or has_table_privilege('anon', 'dflow_prod.customers', p)) then
    raise exception 'phase 4: customer grants differ';
  end if;
end $phase4$;
