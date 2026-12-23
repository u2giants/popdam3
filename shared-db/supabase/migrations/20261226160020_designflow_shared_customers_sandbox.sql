-- derived-from: none
-- #4253: the DesignFlow NON-PRODUCTION half of 20261226014705 (sandbox and develop
-- share this project). DesignFlow stops keeping its own customer list here too and
-- reads core.customer, so prospects can be proven on a sandbox RFQ first.
--
-- Same table, view, functions and triggers as production, in schema dflow.
-- Differences, all deliberate:
--   * No production row corrections: RFQ customers are not repointed and no dilution changes.
--   * Twelve shared customers carry a missing or old CRM type in this project's copy.
--     They get the type production has (read 2026-12-23); without it At Home, Kohl's,
--     Homegoods and others would stop being offered.
--   * A customer used by either copy of the RFQ, sample or group tables (dflow or plm)
--     cannot be deleted.
--   * core.merge_customer is not redefined, so production's stays the only definition.
--     Merging a customer whose number is used is refused here by keep_used.
-- Rollback (forward fix): archive.designflow_customers_4253 holds the old rows and
-- archive.customer_type_4253 the old CRM types.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

-- Its own statement: the sandbox lane refuses one that names dflow_prod beside a live schema.
do $target$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#4253/20261226160020 self-check: schema dflow_prod exists here; DesignFlow non-production only'
      using errcode = 'feature_not_supported';
  end if;
end $target$;

do $pre$
begin
  if (select relkind from pg_class where oid = to_regclass('dflow.customers')) is distinct from 'r' then
    raise exception '#4253: dflow.customers is not a table';
  end if;
  if exists (select 1 from pg_class where oid = 'dflow.customers'::regclass and relrowsecurity) then
    raise exception '#4253: row policies on dflow.customers need separate review';
  end if;
  if (select count(*) from dflow.customers
       where (customers_id, customers_name) in ((6, 'TJX'), (18, 'B&N'), (28, 'General'), (30, 'Forman Mills'),
             (35, 'Barnes & Noble'), (48, 'Shoppers World'), (55, 'New Development'), (56, 'HomeSense'))) <> 8 then
    raise exception '#4253: DesignFlow customers changed since 2026-12-23; review before running';
  end if;
end $pre$;

create table archive.designflow_customers_4253 as table dflow.customers;
create table archive.customer_type_4253 as
select c.id, c.customer_status from core.customer c
 where c.id in (
   '6c9f70b7-9e31-4e53-a4f0-0aae04aaa3ee', -- At Home
   'e0ce87a7-3cf1-4910-9c55-1120dfed53ba', -- Homegoods
   'a4ae34cd-0809-40c9-896f-f4e7fe3681b9', -- Kroger
   'a57057cd-f7b0-4c4b-b454-0438a3a0b1b2', -- Barnes & Noble
   '17704eb1-262b-4fc1-9322-a68f9954dcd8', -- FYE
   'cbfd892d-37ac-41f5-960c-bd300d51078f', -- Dollar Tree
   'f1befb58-847d-4b8f-ab39-eec8ae15c45e', -- Kohl's
   '0940b56d-0f87-4977-bf01-90a7396c99f3', -- Urban Outfitters
   '1a7f7e55-6ac3-4863-84fe-8272ba502bda', -- Ocean State
   '35f2121f-a92d-4262-af71-cd800c60d64c', -- CVS
   'd7dbc4ee-b898-4cf6-89a5-21af84a4ae0b', -- Meijer
   'b6cbdd27-6e6e-4831-93ee-ab26c1786a48') -- Costco
   and c.customer_status is distinct from 'POTENTIAL_CUSTOMER';
revoke all on archive.designflow_customers_4253, archive.customer_type_4253
  from public, anon, authenticated, service_role;
update core.customer c set customer_status = 'POTENTIAL_CUSTOMER'
  from archive.customer_type_4253 a where a.id = c.id;

alter table dflow.customers rename to customer_number;
alter table dflow.customer_number rename constraint customers_pkey to customer_number_pkey;
alter table dflow.customer_number rename column customers_name to legacy_name;
alter table dflow.customer_number
  add column customer_id uuid references core.customer (id) on delete cascade,
  add column is_primary boolean not null default true,
  add column offer text not null default 'shared'
    constraint customer_number_offer_check check (offer in ('shared', 'always', 'never')),
  drop column customers_email, drop column customers_status, drop column customers_level, drop column customers_notes,
  drop column customers_passw, drop column customers_expire, drop column customers_auditlog,
  drop column customers_dilution, drop column customers_lastname, drop column customers_phonenum,
  drop column customers_subscription, drop column customers_logistic_load,
  drop column customers_subleveladmin, drop column customers_notificationsms,
  drop column customers_notificationemail, drop column customers_airbyte_emitted_at,
  drop column customers_airbyte_customers_hashid;
revoke all on dflow.customer_number
  from public, anon, authenticated, service_role;

comment on table dflow.customer_number is
  'DesignFlow number for a shared customer (#4253). Holds no customer facts: name, status, dilution and logistic load come from core.customer. Services read the dflow.customers view.';
comment on column dflow.customer_number.legacy_name is
  'Name DesignFlow used before 2026-12; null for numbers issued since. Shown only for placeholders and for numbers no longer offered.';

-- Link the existing numbers.
update dflow.customer_number n
   set customer_id = r.company_id
  from core.company_source_ref r
 where r.source_system = 'designflow_plm' and r.source_table = 'customers'
   and r.source_id = n.customers_id::text;

-- Numbers that share one customer (owner, 2026-12-20): Shoppers World is Forman
-- Mills, B&N is Barnes & Noble, HomeSense belongs to TJX Canada. The old numbers
-- keep resolving. General and New Development stay selectable.
do $links$
declare v_tjx_canada uuid;
begin
  select id into strict v_tjx_canada from core.customer where name = 'TJX Canada';
  update core.company_source_ref set company_id = v_tjx_canada
   where source_system = 'designflow_plm' and source_table = 'customers' and source_id = '56';
  update dflow.customer_number set customer_id = v_tjx_canada where customers_id = 56;
  update dflow.customer_number set is_primary = false, offer = 'never' where customers_id in (18, 48);
  update dflow.customer_number set offer = 'always' where customers_id = 28;
end $links$;

-- A number with no shared customer can only be a placeholder.
update dflow.customer_number set offer = 'always' where customer_id is null and offer = 'shared';
alter table dflow.customer_number
  add constraint customer_number_link_check check (customer_id is not null or offer <> 'shared');
create unique index customer_number_one_primary
  on dflow.customer_number (customer_id) where is_primary;
create index customer_number_customer_id on dflow.customer_number (customer_id);

-- Every company CRM labels Active Customer or Potential Customer, and that is
-- switched on, has a number (owner rule 2026-12-17, buyer eligibility: other and
-- missing labels are excluded).
create function dflow.customer_number_allocate()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
begin
  insert into dflow.customer_number (customer_id) values (new.id)
  on conflict (customer_id) where is_primary do nothing;
  return null;
end
$fn$;
revoke all on function dflow.customer_number_allocate() from public, anon, authenticated, service_role;

create trigger allocate_designflow_number
  after insert or update of status, customer_status on core.customer
  for each row when (new.status in ('active', 'potential') and new.customer_status in ('ACTIVE_CUSTOMER', 'POTENTIAL_CUSTOMER'))
  execute function dflow.customer_number_allocate();

-- An unused customer can still be deleted; one on an RFQ or sample cannot.
create function dflow.customer_number_keep_used()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
begin
  if exists (select 1 from plm."RFQItem" where "rfqItem_customer" = old.customers_id)
     or exists (select 1 from dflow."RFQItem" where "rfqItem_customer" = old.customers_id)
     or exists (select 1 from plm.sample where customer_id_fk = old.customers_id)
     or exists (select 1 from dflow.sample where customer_id_fk = old.customers_id)
     or exists (select 1 from plm."StandardizedGroup" where customer_id_fk = old.customers_id)
     or exists (select 1 from dflow."StandardizedGroup" where customer_id_fk = old.customers_id)
     or exists (select 1 from dflow.item_customer_selling where customer_id = old.customers_id) then
    raise exception 'Customer is used in DesignFlow (number %). Merge or switch it off instead.', old.customers_id
      using errcode = 'foreign_key_violation';
  end if;
  return old;
end
$fn$;
revoke all on function dflow.customer_number_keep_used() from public, anon, authenticated, service_role;
create trigger keep_used before delete on dflow.customer_number
  for each row execute function dflow.customer_number_keep_used();

insert into dflow.customer_number (customer_id)
select c.id from core.customer c
 where c.status in ('active', 'potential') and c.customer_status in ('ACTIVE_CUSTOMER', 'POTENTIAL_CUSTOMER')
 order by c.name
on conflict (customer_id) where is_primary do nothing;

create view dflow.customers with (security_barrier = true) as
select
  n.customers_id,
  (case when c.id is null or (not n.is_primary and n.legacy_name is not null) then n.legacy_name
        else coalesce(nullif(btrim(c.nickname), ''), nullif(btrim(c.display_name), ''), c.name)
   end)::varchar(255) as customers_name,
  null::varchar(255) as customers_email,
  (case when c.customer_status = 'POTENTIAL_CUSTOMER' and n.legacy_name is null then 'POTENTIAL' end)::varchar(255) as customers_level,
  null::varchar(255) as customers_notes,
  null::varchar(255) as customers_passw,
  null::varchar(255) as customers_expire,
  (case when n.offer = 'always' then 'ACTIVE'
        when n.offer = 'shared' and c.status in ('active', 'potential') and c.customer_status in ('ACTIVE_CUSTOMER', 'POTENTIAL_CUSTOMER') then 'ACTIVE'
        else 'INACTIVE' end)::varchar(255) as customers_status,
  null::varchar(255) as customers_auditlog,
  (case when c.id is null then '0' else trim_scale(c.dilution)::text end)::varchar(255) as customers_dilution,
  null::varchar(255) as customers_lastname,
  null::varchar(255) as customers_phonenum,
  null::varchar(255) as customers_subscription,
  (case when c.id is null then '0' else trim_scale(c.logistic_load)::text end)::varchar(255) as customers_logistic_load,
  null::varchar(255) as customers_subleveladmin,
  null::varchar(255) as customers_notificationsms,
  null::varchar(255) as customers_notificationemail,
  null::timestamptz as customers_airbyte_emitted_at,
  null::text as customers_airbyte_customers_hashid,
  n.customers_code,
  n.customers_logo
from dflow.customer_number n
left join core.customer c on c.id = n.customer_id;

comment on view dflow.customers is
  'The shared customer list in DesignFlow''s column names (#4253). Writes go to core.customer through dflow.customers_write().';

-- DesignFlow's customer screen keeps working, but edits the shared customer.
create function dflow.customers_write()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
declare
  v_customer uuid;
  v_name text := nullif(btrim(regexp_replace(coalesce(new.customers_name, ''), '\s+', ' ', 'g')), '');
begin
  if concat(new.customers_email, new.customers_lastname, new.customers_phonenum, new.customers_notes, new.customers_expire,
            new.customers_subscription, new.customers_passw, new.customers_auditlog,
            new.customers_subleveladmin, new.customers_notificationsms, new.customers_notificationemail) <> '' then
    raise exception 'DesignFlow no longer keeps customer contact details. Record them in CRM.'
      using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    if v_name is null then
      raise exception 'Customer name is required' using errcode = 'check_violation';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('designflow_customer:' || lower(v_name), 0));
    if exists (select 1 from core.customer c
                where lower(v_name) in (c.normalized_name, lower(btrim(c.nickname)), lower(btrim(c.display_name)))) then
      raise exception 'Customer "%" already exists in the shared customer list. Switch it on in CRM.', v_name
        using errcode = 'unique_violation';
    end if;
    insert into core.customer (name, status, is_potential, customer_status, dilution, logistic_load, metadata)
    values (v_name, 'potential', true, 'POTENTIAL_CUSTOMER',
            nullif(btrim(new.customers_dilution), '')::numeric,
            nullif(btrim(new.customers_logistic_load), '')::numeric,
            jsonb_build_object('source', 'designflow'))
    returning id into v_customer;
    update dflow.customer_number
       set customers_code = new.customers_code, customers_logo = new.customers_logo
     where customer_id = v_customer and is_primary
     returning customers_id into new.customers_id;
    new.customers_status := 'ACTIVE';
    return new;
  end if;

  if tg_op = 'UPDATE' and new.customers_id is distinct from old.customers_id then
    raise exception 'A customer number cannot be changed' using errcode = 'check_violation';
  end if;
  select customer_id into v_customer from dflow.customer_number where customers_id = old.customers_id;
  if not (select is_primary from dflow.customer_number where customers_id = old.customers_id)
     and (new.customers_name, new.customers_dilution, new.customers_logistic_load, new.customers_status)
         is distinct from (old.customers_name, old.customers_dilution, old.customers_logistic_load, old.customers_status) then
    raise exception '"%" was combined into another customer. Edit that customer instead.', old.customers_name
      using errcode = 'check_violation';
  end if;

  if new.customers_name is distinct from old.customers_name then
    if v_name is null then
      raise exception 'Customer name is required' using errcode = 'check_violation';
    end if;
    if v_customer is null then
      update dflow.customer_number set legacy_name = v_name where customers_id = old.customers_id;
    else
      update core.customer set nickname = v_name where id = v_customer;
    end if;
  end if;

  if new.customers_dilution is distinct from old.customers_dilution
     or new.customers_logistic_load is distinct from old.customers_logistic_load then
    if v_customer is null then
      raise exception '"%" is a placeholder, so it has no dilution or logistic load', old.customers_name
        using errcode = 'check_violation';
    end if;
    update core.customer
       set dilution = nullif(btrim(new.customers_dilution), '')::numeric,
           logistic_load = nullif(btrim(new.customers_logistic_load), '')::numeric
     where id = v_customer;
  end if;

  if new.customers_status is distinct from old.customers_status then
    if new.customers_status = 'ACTIVE' and v_customer is not null and not exists (
         select 1 from core.customer where id = v_customer and status in ('active', 'potential') and customer_status in ('ACTIVE_CUSTOMER', 'POTENTIAL_CUSTOMER')) then
      raise exception 'Customer "%" is switched off in the shared customer list. Switch it on in CRM.', old.customers_name
        using errcode = 'check_violation';
    end if;
    update dflow.customer_number
       set offer = case when new.customers_status is distinct from 'ACTIVE' then 'never'
                        when v_customer is null then 'always' else 'shared' end
     where customers_id = old.customers_id;
  end if;

  update dflow.customer_number
     set customers_code = new.customers_code, customers_logo = new.customers_logo
   where customers_id = old.customers_id
     and (customers_code, customers_logo) is distinct from (new.customers_code, new.customers_logo);
  return new;
end
$fn$;
revoke all on function dflow.customers_write() from public, anon, authenticated, service_role;

-- Deleting used to leave RFQs pointing at nothing. It now stops offering the number.
create function dflow.customers_remove()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
begin
  update dflow.customer_number set offer = 'never' where customers_id = old.customers_id;
  return old;
end
$fn$;
revoke all on function dflow.customers_remove() from public, anon, authenticated, service_role;

create trigger customers_write instead of insert or update on dflow.customers
  for each row execute function dflow.customers_write();
create trigger customers_remove instead of delete on dflow.customers
  for each row execute function dflow.customers_remove();

revoke all on dflow.customers from public, anon, authenticated, service_role;

do $post$
begin
  if exists (select 1 from core.customer c where c.status in ('active', 'potential') and c.customer_status in ('ACTIVE_CUSTOMER', 'POTENTIAL_CUSTOMER')
               and not exists (select 1 from dflow.customer_number n where n.customer_id = c.id and n.is_primary)) then
    raise exception '#4253: a shared customer has no DesignFlow number';
  end if;
  if exists (select 1 from archive.designflow_customers_4253 a
              left join dflow.customers v using (customers_id)
              where v.customers_id is null or (a.customers_name is not null and v.customers_name is null)) then
    raise exception '#4253: an old customer number no longer resolves';
  end if;
  -- Nobody offered before may disappear, except prospects that are switched off
  -- and the two numbers combined into another customer.
  if exists (select 1 from archive.designflow_customers_4253 a
               join dflow.customer_number n using (customers_id)
               join dflow.customers v using (customers_id)
               left join core.customer c on c.id = n.customer_id
              where a.customers_status = 'ACTIVE' and v.customers_status <> 'ACTIVE'
                and n.is_primary and c.status is distinct from 'inactive') then
    raise exception '#4253: a customer offered before is no longer offered';
  end if;
end $post$;

commit;
