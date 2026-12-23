-- Retire plm.customer_import, a frozen copy of DesignFlow's customers (#4253,
-- popcre/designflow-data-syncing#356 step 1.5). Its importer was removed by
-- 20260917102139 and no row changed since 2026-08-25. core.customer is the one
-- shared customer list; DesignFlow's numbers are in dflow_prod.customer_number.
--
-- Readers move first: the CRM lists used only its logo, which no row had;
-- DB Data Admin's DesignFlow status now says whether DesignFlow offers the
-- customer today.
--
-- Rollback: archive.customer_import_356 keeps every row.
-- derived-from: 20260722163000, 20260717160023, 20261106144600, 20261226014705
begin;

create table archive.customer_import_356 as table plm.customer_import;
revoke all on archive.customer_import_356 from public, anon, authenticated, service_role;
comment on table archive.customer_import_356 is
  'Recoverable copy of plm.customer_import, retired 2026-12 (#4253).';

do $pre$
begin
  if exists (select 1 from plm.customer_import ci join core.customer c on c.id = ci.company_id
              where nullif(ci.logo_url, '') is not null and nullif(c.metadata ->> 'crm_logo_url', '') is null) then
    raise exception '#4253: plm.customer_import holds a logo CRM would lose';
  end if;
end $pre$;

create or replace view api.crm_customer_list with (security_invoker = false) as
select c.id,
       c.name,
       c.domain,
       api.crm_customer_logo_url(c.metadata, null::text) as logo_url,
       c.customer_status,
       c.chain_type,
       c.routing_aliases,
       c.so_patterns,
       c.company_type,
       c.status,
       c.primary_salesperson_profile_id,
       c.account_owner_profile_id,
       c.updated_at,
       c.is_potential,
       c.display_name
  from core.customer c
 where (select app.has_app_access('crm'::app.app_name))
   and not exists (select 1 from crm.customer_ext xe
                    where xe.customer_id = c.id and xe.archived_at is not null);

create or replace function api.crm_customer_segment_list(p_segment text default 'active'::text, p_limit integer default null::integer)
returns table(id uuid, name text, domain text, logo_url text, customer_status text, chain_type text, routing_aliases text, so_patterns text, company_type text, status text, primary_salesperson_profile_id uuid, account_owner_profile_id uuid, updated_at timestamp with time zone, is_potential boolean, display_name text)
language sql
security definer
set search_path to 'api', 'core', 'crm', 'plm', 'app', 'public'
as $function$
  with checked as (
    select case
      when app.has_app_access('crm') then least(greatest(coalesce(nullif(p_limit, -1), 5000), 1), 5000)
      else null::integer
    end as row_limit
  )
  select
    c.id,
    c.name,
    c.domain,
    api.crm_customer_logo_url(c.metadata, null::text) as logo_url,
    c.customer_status,
    c.chain_type,
    c.routing_aliases,
    c.so_patterns,
    c.company_type,
    c.status,
    c.primary_salesperson_profile_id,
    c.account_owner_profile_id,
    c.updated_at,
    c.is_potential,
    c.display_name
  from core.customer c, checked
  where checked.row_limit is not null
    and (
      coalesce(p_segment, 'active') = 'all'
      or (
        coalesce(p_segment, 'active') = 'active'
        and c.customer_status in ('ACTIVE_CUSTOMER', 'POTENTIAL_CUSTOMER')
      )
      or (
        coalesce(p_segment, 'active') = 'dismissed'
        and c.customer_status = 'OTHER'
      )
    )
  order by c.name nulls last, c.id
  limit (select row_limit from checked);
$function$;

-- Null when DesignFlow has no number for the customer.
create or replace function app.db_data_admin_latest_plm_customer_status(p_company_id uuid)
returns text
language sql
stable
security definer
set search_path to 'app', 'public'
as $function$
  select v.customers_status::text
  from dflow_prod.customers v
  where v.customers_id = (
    select n.customers_id from dflow_prod.customer_number n
    where n.customer_id = p_company_id and n.is_primary);
$function$;

create or replace function core.merge_customer(p_loser uuid, p_survivor uuid, p_alias_loser_name boolean default true)
returns void
language plpgsql
security definer
set search_path to 'core', 'crm', 'pim', 'dam', 'plm', 'app', 'public'
as $function$
declare
  v_loser_name text;
  v_loser_display text;
begin
  if p_loser = p_survivor then
    raise exception 'merge_customer: loser and survivor are the same (%).', p_loser;
  end if;
  if not exists (select 1 from core.customer where id = p_survivor) then
    raise exception 'merge_customer: survivor % does not exist.', p_survivor;
  end if;
  select name, display_name into v_loser_name, v_loser_display
  from core.customer where id = p_loser;
  if not found then
    raise exception 'merge_customer: loser % does not exist.', p_loser;
  end if;

  -- Serialize concurrent attempts for the same pair in a stable order.
  perform pg_advisory_xact_lock(hashtextextended(least(p_loser::text, p_survivor::text), 0));
  perform pg_advisory_xact_lock(hashtextextended(greatest(p_loser::text, p_survivor::text), 0));

  -- Per-app 1:1 rows: move one-sided data, collapse identical rows, and stop
  -- before data loss when business fields differ.
  perform core.reconcile_merge_extension_row('crm.customer_ext', 'customer_id', p_loser, p_survivor);
  perform core.reconcile_merge_extension_row('pim.customer_ext', 'customer_id', p_loser, p_survivor);
  perform core.reconcile_merge_extension_row('dam.customer_ext', 'customer_id', p_loser, p_survivor);

  -- Customer Channels are set membership. Preserve the survivor assignment on
  -- duplicate membership and move every loser-only assignment.
  delete from core.customer_channel lc
  where lc.customer_id = p_loser
    and exists (
      select 1 from core.customer_channel sc
      where sc.customer_id = p_survivor and sc.channel_id = lc.channel_id
    );
  update core.customer_channel set customer_id = p_survivor where customer_id = p_loser;

  -- CRM department/company consistency must be resolved before ordinary FK
  -- repoints because enforcement triggers validate both columns together.
  update core.contact_company cc
  set company_id = p_survivor, crm_department_id = s.id
  from crm.department l
  join crm.department s on s.company_id = p_survivor and s.name = l.name
  where l.company_id = p_loser and cc.crm_department_id = l.id;

  update crm.opportunity o
  set company_id = p_survivor, department_id = s.id
  from crm.department l
  join crm.department s on s.company_id = p_survivor and s.name = l.name
  where l.company_id = p_loser and o.department_id = l.id;

  delete from crm.department l
  where l.company_id = p_loser
    and exists (
      select 1 from crm.department s
      where s.company_id = p_survivor and s.name = l.name
    );
  update crm.department set company_id = p_survivor where company_id = p_loser;

  delete from core.contact_company lc
  where lc.company_id = p_loser
    and exists (
      select 1 from core.contact_company sc
      where sc.company_id = p_survivor and sc.contact_id = lc.contact_id
    );
  update core.contact_company set company_id = p_survivor where company_id = p_loser;
  update crm.opportunity set company_id = p_survivor where company_id = p_loser;

  delete from core.customer_alias la
  where la.customer_id = p_loser
    and exists (
      select 1 from core.customer_alias sa
      where sa.customer_id = p_survivor
        and sa.normalized_alias = la.normalized_alias
    );
  update core.customer_alias set customer_id = p_survivor where customer_id = p_loser;

  update core.company_source_ref set company_id = p_survivor where company_id = p_loser;

  -- DesignFlow numbers (#4253): saved RFQs and samples keep the loser's number,
  -- now linked to the survivor. Only one number per customer is offered.
  update dflow_prod.customer_number l
     set is_primary = false, offer = 'never'
   where l.customer_id = p_loser and l.is_primary
     and exists (select 1 from dflow_prod.customer_number s
                  where s.customer_id = p_survivor and s.is_primary);
  update dflow_prod.customer_number set customer_id = p_survivor where customer_id = p_loser;

  update core.factory set company_id = p_survivor where company_id = p_loser;
  update crm.email_message set company_id = p_survivor where company_id = p_loser;
  update crm.ingested_domain set customer_id = p_survivor where customer_id = p_loser;
  update crm.licensor_approval_thread set company_id = p_survivor where company_id = p_loser;
  update crm.meeting_note set company_id = p_survivor where company_id = p_loser;
  update crm.note set company_id = p_survivor where company_id = p_loser;
  update crm.task set company_id = p_survivor where company_id = p_loser;
  update dam.asset set company_id = p_survivor where company_id = p_loser;
  update dam.style_group set company_id = p_survivor where company_id = p_loser;
  update dam.style_guide_file set company_id = p_survivor where company_id = p_loser;
  update pim.customer_order set company_id = p_survivor where company_id = p_loser;
  update pim.design_collection set company_id = p_survivor where company_id = p_loser;
  update pim.product set company_id = p_survivor where company_id = p_loser;
  update pim.project set company_id = p_survivor where company_id = p_loser;
  update plm.erp_customer set customer_id = p_survivor where customer_id = p_loser;
  update plm.item set company_id = p_survivor where company_id = p_loser;


  update plm.production_order set company_id = p_survivor where company_id = p_loser;
  update plm.rfq_group set company_id = p_survivor where company_id = p_loser;
  update plm.style_tracker_item_bridge set company_id = p_survivor where company_id = p_loser;
  update public.assets set customer_id = p_survivor where customer_id = p_loser;
  update public.style_groups set customer_id = p_survivor where customer_id = p_loser;
  update public.style_tracker_rows set customer_id = p_survivor where customer_id = p_loser;

  if p_alias_loser_name then
    insert into core.customer_alias (customer_id, alias, alias_type, source_system, notes)
    select p_survivor, v_loser_name, 'other', 'merge', 'from merged customer ' || p_loser
    on conflict (customer_id, normalized_alias) do nothing;
    if v_loser_display is not null and lower(v_loser_display) <> lower(v_loser_name) then
      insert into core.customer_alias (customer_id, alias, alias_type, source_system, notes)
      select p_survivor, v_loser_display, 'other', 'merge',
        'display name from merged customer ' || p_loser
      on conflict (customer_id, normalized_alias) do nothing;
    end if;
  end if;

  delete from core.customer where id = p_loser;
end;
$function$;

drop table plm.customer_import;

do $post$
begin
  if exists (select 1 from pg_proc p
              where p.prokind in ('f', 'p') and p.prosrc ~ 'plm[.]customer_import') then
    raise exception '#4253: a function still reads plm.customer_import';
  end if;
end $post$;

commit;
