-- Part 1: three E2E test companies.
-- DATA ONLY, no structure, permission, policy or trigger change. Work: popcre/designflow-data-syncing#356.
-- Deletes three test companies made by the CRM end-to-end test on 2026-11-06 (web addresses end in ".test") and
-- their two test opportunities. Their crm.customer_ext and dflow_prod.customer_number rows go by cascade.
-- Owner approval: Albert Hazan, chat, 2026-12-23, 1:47 PM EST, "yes, delete them", to the question naming the
-- three companies and their two test opportunities.
-- Guards, before the first delete: the eleven rows equal the saved copy, by fingerprint; nothing else points at one.
-- A database that never held them is skipped with a NOTICE; one that holds only part, or changed rows, refuses.
-- Rollback: the previous values are in app.db_data_admin_audit_event (action 'delete_saved_for_reversal') and in
-- Dropbox ai/backups-e2e-test-customers-20261223. Reinsert core.customer, then crm.customer_ext,
-- dflow_prod.customer_number (the allocation trigger issues a new number first) and crm.opportunity.
--
-- Part 2: ZZ-PROOF HIGH32.
-- DATA ONLY, no structure, permission, policy or trigger change. Work: popcre/designflow-data-syncing#356.
-- Deletes the test company "ZZ-PROOF HIGH32", made and archived in CRM on 2026-11-19. Its crm.customer_ext,
-- dflow_prod.customer_number and two core.contact_company rows go by cascade.
-- Kept: both contacts, and the Verizon advertising emails that CRM filed under it by web address. The emails only
-- lose the link to this company.
-- Owner approval: Albert Hazan, chat, 2026-12-23, 2:00 PM EST, "Yes, delete it", to the question naming it.
-- Guards, before the delete: its own rows equal the saved copy, by fingerprint; every email under it is from
-- Verizon and tied to no contact, opportunity or department; nothing else points at it.
-- A database that never held it is skipped with a NOTICE.
-- Rollback: the previous values and the email ids are in app.db_data_admin_audit_event (action
-- 'delete_saved_for_reversal') and in Dropbox ai/backups-e2e-test-customers-20261223.

set lock_timeout = '5s';
set statement_timeout = '60s';

-- Part 1
do $e2e$
declare
  v_customers constant uuid[] := array[
    '35d695b5-8500-4c60-a6a7-11e30318af40', '79ae63f5-3e03-4fc8-97d9-ee9a2231270d',
    '9be82e4e-e680-4213-a71b-27e0280ff200']::uuid[];
  v_opportunities constant uuid[] := array[
    '217f1aa0-2775-470b-93ad-376299c42b7a', '2b33df77-1b58-4dc8-b19b-7823affb5296']::uuid[];
  v_rows jsonb;
  v_n bigint;
  v_total bigint;
  r record;
begin
  if to_regclass('core.customer') is null or to_regclass('crm.opportunity') is null
     or to_regclass('crm.customer_ext') is null or to_regclass('dflow_prod.customer_number') is null then
    raise notice 'E2E test customers: tables absent; nothing to do';
    return;
  end if;
  if not exists (select from core.customer t where t.id = any (v_customers))
     and not exists (select from crm.opportunity t where t.id = any (v_opportunities)) then
    raise notice 'E2E test customers: this database never held them; skipped';
    return;
  end if;

  -- The fingerprint covers timestamps as text. Holding the parent rows keeps new child rows out.
  perform set_config('TimeZone', 'America/New_York', true);
  perform 1 from core.customer t where t.id = any (v_customers) for update;
  perform 1 from crm.opportunity t where t.id = any (v_opportunities) for update;

  select jsonb_build_object(
    'core.customer', (select jsonb_agg(to_jsonb(t) order by t.id) from core.customer t where t.id = any (v_customers)),
    'crm.customer_ext', (select jsonb_agg(to_jsonb(t) order by t.customer_id) from crm.customer_ext t where t.customer_id = any (v_customers)),
    'dflow_prod.customer_number', (select jsonb_agg(to_jsonb(t) order by t.customers_id) from dflow_prod.customer_number t where t.customer_id = any (v_customers)),
    'crm.opportunity', (select jsonb_agg(to_jsonb(t) order by t.id) from crm.opportunity t where t.company_id = any (v_customers) or t.id = any (v_opportunities)))
    into v_rows;
  if md5(v_rows::text) is distinct from '99729eb83ab65a6808fd5450e7c4e5d2' then
    raise exception 'E2E test customers: the rows differ from the saved copy; refusing';
  end if;

  -- Every declared link to a row that would go, except from the rows that go with it. Covers tables added later.
  for r in select k.conrelid::regclass::text tab, a.attname col, k.confrelid = 'core.customer'::regclass is_customer
             from pg_catalog.pg_constraint k
             join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
            where k.contype = 'f' and k.confrelid in ('core.customer'::regclass, 'crm.opportunity'::regclass)
              and k.conrelid not in ('crm.customer_ext'::regclass, 'dflow_prod.customer_number'::regclass, 'crm.opportunity'::regclass) loop
    execute format('select count(*) from %s t where t.%I = any ($1)', r.tab, r.col)
      into v_n using case when r.is_customer then v_customers else v_opportunities end;
    if v_n <> 0 then raise exception 'E2E test customers: % rows in % still point at one; refusing', v_n, r.tab; end if;
  end loop;

  select count(*) into v_total from core.customer;

  insert into app.db_data_admin_audit_event (operation_id, entity_type, entity_id, action, old_snapshot, reason, succeeded)
  values (gen_random_uuid(), 'customer', v_customers[1], 'delete_saved_for_reversal', v_rows,
          'designflow-data-syncing#356: three E2E test companies deleted (owner approval 2026-12-23)', true);

  delete from crm.opportunity t where t.id = any (v_opportunities);
  get diagnostics v_n = row_count;
  if v_n <> 2 then raise exception 'E2E test customers: % opportunities deleted, expected 2', v_n; end if;

  -- crm.customer_ext and dflow_prod.customer_number follow; keep_used refuses a number that is in use.
  delete from core.customer t where t.id = any (v_customers);
  get diagnostics v_n = row_count;
  if v_n <> 3 then raise exception 'E2E test customers: % companies deleted, expected 3', v_n; end if;

  if (select count(*) from core.customer) <> v_total - 3
     or exists (select from crm.customer_ext t where t.customer_id = any (v_customers))
     or exists (select from dflow_prod.customer_number t where t.customer_id = any (v_customers)) then
    raise exception 'E2E test customers: the result is not exactly three companies fewer';
  end if;
  raise notice 'E2E test customers: 3 companies and 2 opportunities deleted';
end $e2e$;

-- Part 2
do $zz$
declare
  v_customer constant uuid := '6117c0b9-39fb-4061-b59d-c3d88061d137';
  v_rows jsonb;
  v_emails uuid[];
  v_contacts uuid[];
  v_n bigint;
  v_total bigint;
  r record;
begin
  if to_regclass('core.customer') is null or to_regclass('crm.email_message') is null
     or to_regclass('crm.customer_ext') is null or to_regclass('core.contact_company') is null
     or to_regclass('dflow_prod.customer_number') is null then
    raise notice 'ZZ-PROOF: tables absent; nothing to do';
    return;
  end if;
  if not exists (select from core.customer t where t.id = v_customer) then
    raise notice 'ZZ-PROOF: this database never held it; skipped';
    return;
  end if;

  -- The fingerprint covers timestamps as text. Holding the company row keeps new child rows out.
  perform set_config('TimeZone', 'America/New_York', true);
  perform 1 from core.customer t where t.id = v_customer for update;

  select jsonb_build_object(
    'core.customer', (select jsonb_agg(to_jsonb(t)) from core.customer t where t.id = v_customer),
    'crm.customer_ext', (select jsonb_agg(to_jsonb(t)) from crm.customer_ext t where t.customer_id = v_customer),
    'dflow_prod.customer_number', (select jsonb_agg(to_jsonb(t)) from dflow_prod.customer_number t where t.customer_id = v_customer),
    'core.contact_company', (select jsonb_agg(to_jsonb(t) order by t.id) from core.contact_company t where t.company_id = v_customer))
    into v_rows;
  if md5(v_rows::text) is distinct from '271cce6f92a7438540b6eb38ccd14e15' then
    raise exception 'ZZ-PROOF: the rows differ from the saved copy; refusing';
  end if;

  if exists (select from crm.email_message m where m.company_id = v_customer
              and (m.sender is null or m.sender !~* '@([a-z0-9-]+\.)*verizon\.com$'
                   or m.contact_id is not null or m.opportunity_id is not null or m.department_id is not null)) then
    raise exception 'ZZ-PROOF: an email that is not Verizon advertising is filed under it; refusing';
  end if;
  select coalesce(array_agg(m.id order by m.id), '{}') into v_emails from crm.email_message m where m.company_id = v_customer;
  select array_agg(t.contact_id) into v_contacts from core.contact_company t where t.company_id = v_customer;

  -- Every other declared link to the company. Covers tables added later.
  for r in select k.conrelid::regclass::text tab, a.attname col
             from pg_catalog.pg_constraint k
             join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
            where k.contype = 'f' and k.confrelid = 'core.customer'::regclass
              and k.conrelid not in ('crm.customer_ext'::regclass, 'dflow_prod.customer_number'::regclass,
                                     'core.contact_company'::regclass, 'crm.email_message'::regclass) loop
    execute format('select count(*) from %s t where t.%I = $1', r.tab, r.col) into v_n using v_customer;
    if v_n <> 0 then raise exception 'ZZ-PROOF: % rows in % still point at it; refusing', v_n, r.tab; end if;
  end loop;

  select count(*) into v_total from core.customer;

  insert into app.db_data_admin_audit_event (operation_id, entity_type, entity_id, action, old_snapshot, reason, succeeded)
  values (gen_random_uuid(), 'customer', v_customer, 'delete_saved_for_reversal',
          v_rows || jsonb_build_object('crm.email_message.id', to_jsonb(v_emails)),
          'designflow-data-syncing#356: test company ZZ-PROOF HIGH32 deleted (owner approval 2026-12-23)', true);

  -- keep_used refuses a DesignFlow number that is in use.
  delete from core.customer t where t.id = v_customer;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'ZZ-PROOF: % companies deleted, expected 1', v_n; end if;

  if (select count(*) from core.customer) <> v_total - 1
     or exists (select from crm.customer_ext t where t.customer_id = v_customer)
     or exists (select from dflow_prod.customer_number t where t.customer_id = v_customer)
     or exists (select from core.contact_company t where t.company_id = v_customer)
     or (select count(*) from crm.email_message m where m.id = any (v_emails) and m.company_id is null) <> cardinality(v_emails)
     or (select count(*) from core.contact t where t.id = any (v_contacts)) <> cardinality(v_contacts) then
    raise exception 'ZZ-PROOF: the result is not exactly one company fewer with its emails and contacts kept';
  end if;
  raise notice 'ZZ-PROOF: 1 company deleted, % emails unlinked and kept', cardinality(v_emails);
end $zz$;
