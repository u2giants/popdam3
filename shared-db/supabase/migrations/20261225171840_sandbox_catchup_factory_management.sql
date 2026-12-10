-- Work issue: popcre/shared-db#7607. Application: popcre/designflow-frontend#817.
-- Sandbox catch-up (#7607): DesignFlow sandbox (xupnyeifmpsacrqahwwm) ONLY.
-- Never apply to shared preview or production. Same executable SQL as 20261225171839.
-- derived-from: 20261225171138
begin;

create table plm.factory_management_profile (
  factory_id uuid primary key references core.factory (id) on delete cascade,
  local_name text check (char_length(local_name) <= 250),
  capabilities text check (char_length(capabilities) <= 4000),
  capacity_units integer check (capacity_units >= 0),
  capacity_period text check (capacity_period in ('week', 'month', 'year')),
  minimum_order_units integer check (minimum_order_units >= 0),
  lead_time_days integer check (lead_time_days >= 0),
  payment_terms text check (char_length(payment_terms) <= 500),
  shipping_terms text check (char_length(shipping_terms) <= 500),
  updated_at timestamptz not null default now(),
  check ((capacity_units is null) = (capacity_period is null))
);

create table plm.factory_compliance_document (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references core.factory (id) on delete cascade,
  kind text not null check (kind in ('audit', 'certificate')),
  title text not null check (char_length(btrim(title)) between 1 and 250),
  issuer text check (char_length(issuer) <= 250),
  result text check (char_length(result) <= 1000),
  reference_number text check (char_length(reference_number) <= 150),
  issued_on date,
  expires_on date,
  document_url text check (char_length(document_url) <= 2048 and document_url like 'https://%'),
  renewal_owner text check (char_length(renewal_owner) <= 120),
  updated_at timestamptz not null default now(),
  check (issued_on is null or expires_on is null or expires_on >= issued_on)
);

create index factory_compliance_document_factory_id_idx
  on plm.factory_compliance_document (factory_id, expires_on);

alter table plm.factory_management_profile enable row level security;
alter table plm.factory_compliance_document enable row level security;

-- Backend-only projection. The owner resolves protected shared business rows;
-- the staff API enforces the individual application role. No browser role can read it.
create view plm.designflow_factory_directory
  with (security_invoker = false, security_barrier = true) as
select f.id,
       f.code,
       f.name as legal_name,
       f.display_name as nickname,
       f.trade_name,
       profile.local_name,
       f.party_type,
       f.country,
       f.status::text as status,
       f.orders_completed,
       f.orders_with_problem,
       coalesce(ids.legacy_ids, '{}'::integer[]) as legacy_ids,
       coalesce(categories.names, '{}'::text[]) as product_categories,
       coalesce(relationships.companies, '[]'::jsonb) as related_companies
from core.factory f
left join plm.factory_management_profile profile on profile.factory_id = f.id
left join lateral (
  select
    array_agg(distinct case
      when s.source_system in ('designflow_plm','designflow') and s.source_table = 'Factory'
        and s.source_id ~ '^[0-9]{1,9}$' then s.source_id::integer end)
      filter (where s.source_system in ('designflow_plm','designflow') and s.source_table = 'Factory'
        and s.source_id ~ '^[0-9]{1,9}$') as legacy_ids
  from core.factory_source_ref s
  where s.factory_id = f.id
) ids on true
left join lateral (
  select array_agg(pc.name order by category.rank, pc.name) as names
  from core.factory_product_category category
  join core.product_category pc on pc.id = category.product_category_id
  where category.factory_id = f.id
) categories on true
left join lateral (
  select jsonb_agg(jsonb_build_object('id', related.id, 'name', related.name, 'relationship', link.relationship)
    order by related.name, related.id) as companies
  from (
    select r.factory_id as related_id, 'production_site' as relationship
    from core.factory_representation r where r.trading_company_id = f.id
    union all
    select r.trading_company_id, 'trading_company'
    from core.factory_representation r where r.factory_id = f.id
  ) link
  join core.factory related on related.id = link.related_id
) relationships on true;

-- Show recorded dates as recorded. The API does not infer performance from missing dates.
create function plm.designflow_factory_order_history(p_factory_id uuid)
returns table (
  order_number text,
  order_date date,
  planned_ship_date date,
  actual_ship_date date
)
language sql
stable
security definer
set search_path = ''
as $function$
  select distinct
         h."prodOrderNo"::text,
         h."prodOrderDate"::date,
         h."origShipDate"::date,
         h.actual_etd::date
  from plm."ProdOrderHeader" h
  where h."prodOrderNo" is not null
    and h."vendorCode" in (
      select s.source_code
      from core.factory_source_ref s
      where s.factory_id = p_factory_id and s.source_system = 'coldlion'
        and nullif(btrim(s.source_code), '') is not null
    )
  order by 2 desc nulls last, 1 desc
  limit 50
$function$;

revoke all on plm.designflow_factory_directory from public, anon, authenticated;
revoke all on function plm.designflow_factory_order_history(uuid) from public, anon, authenticated;
revoke all on plm.factory_management_profile, plm.factory_compliance_document from public, anon, authenticated;

do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'designflow_prod_backend_grants') then
    grant select on plm.designflow_factory_directory to designflow_prod_backend_grants;
    grant execute on function plm.designflow_factory_order_history(uuid) to designflow_prod_backend_grants;
    grant select, insert, update on plm.factory_management_profile, plm.factory_compliance_document
      to designflow_prod_backend_grants;
    create policy factory_management_backend_read on plm.factory_management_profile
      for select to designflow_prod_backend_grants using (true);
    create policy factory_management_backend_insert on plm.factory_management_profile
      for insert to designflow_prod_backend_grants with check (true);
    create policy factory_management_backend_update on plm.factory_management_profile
      for update to designflow_prod_backend_grants using (true) with check (true);
    create policy factory_compliance_backend_read on plm.factory_compliance_document
      for select to designflow_prod_backend_grants using (true);
    create policy factory_compliance_backend_insert on plm.factory_compliance_document
      for insert to designflow_prod_backend_grants with check (true);
    create policy factory_compliance_backend_update on plm.factory_compliance_document
      for update to designflow_prod_backend_grants using (true) with check (true);
  end if;
end;
$grants$;

-- Preserve profile and compliance rows during the existing canonical vendor merge.
CREATE OR REPLACE FUNCTION core.merge_factory(p_loser uuid, p_survivor uuid, p_alias_loser_name boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'core', 'crm', 'pim', 'dam', 'plm', 'app', 'public'
AS $function$
declare
  v_loser_name text;
  v_loser_display text;
  v_loser core.factory%rowtype;
begin
  if p_loser = p_survivor then
    raise exception 'merge_factory: loser and survivor are the same (%).', p_loser;
  end if;
  if not exists (select 1 from core.factory where id = p_survivor) then
    raise exception 'merge_factory: survivor % does not exist.', p_survivor;
  end if;
  select name, display_name into v_loser_name, v_loser_display
  from core.factory where id = p_loser;
  if not found then
    raise exception 'merge_factory: loser % does not exist.', p_loser;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(least(p_loser::text, p_survivor::text), 1));
  perform pg_advisory_xact_lock(hashtextextended(greatest(p_loser::text, p_survivor::text), 1));

  perform core.reconcile_merge_extension_row('crm.factory_ext', 'factory_id', p_loser, p_survivor);
  perform core.reconcile_merge_extension_row('pim.factory_ext', 'factory_id', p_loser, p_survivor);
  perform core.reconcile_merge_extension_row('dam.factory_ext', 'factory_id', p_loser, p_survivor);
  perform core.reconcile_merge_extension_row('plm.factory_management_profile', 'factory_id', p_loser, p_survivor);
  update plm.factory_compliance_document set factory_id = p_survivor where factory_id = p_loser;
-- #7555: production-factory sites move too; on the same facility the later expiry wins.
insert into core.factory_approval_site as s
  (factory_id, program, facility_number, is_approved, approved_name, issued_on, expires_on,
   form_reference, value_source, current_form_id, updated_by, created_at)
select p_survivor, program, facility_number, is_approved, approved_name, issued_on, expires_on,
       form_reference, value_source, current_form_id, updated_by, created_at
  from core.factory_approval_site where factory_id = p_loser
on conflict (factory_id, program, facility_number) do update set
  is_approved = excluded.is_approved, approved_name = excluded.approved_name,
  issued_on = excluded.issued_on, expires_on = excluded.expires_on,
  form_reference = excluded.form_reference, value_source = excluded.value_source,
  current_form_id = excluded.current_form_id
 where s.expires_on is null or excluded.expires_on > s.expires_on;
delete from core.factory_approval_site where factory_id = p_loser;
-- #7070: licensor and retailer approvals. Survivor keeps its own answer unless the loser was
-- approved and the survivor was not; all forms and reminder marks move over.
update core.factory_approval s
   set is_approved = true, approved_name = l.approved_name,
       facility_number = l.facility_number, issued_on = l.issued_on,
       expires_on = l.expires_on, form_reference = l.form_reference,
       value_source = l.value_source, current_form_id = l.current_form_id
  from core.factory_approval l
 where s.factory_id = p_survivor and l.factory_id = p_loser
   and s.program = l.program and l.is_approved and not s.is_approved;
insert into core.factory_approval (factory_id, program, is_approved, approved_name, facility_number, issued_on, expires_on, form_reference, value_source, current_form_id)
select p_survivor, program, is_approved, approved_name, facility_number, issued_on, expires_on, form_reference, value_source, current_form_id
  from core.factory_approval where factory_id = p_loser
on conflict (factory_id, program) do nothing;
delete from core.factory_approval where factory_id = p_loser;
update core.factory_approval_form set factory_id = p_survivor where factory_id = p_loser;
insert into core.factory_approval_reminder (factory_id, program, facility_key, expires_on, sent_at)
select p_survivor, program, facility_key, expires_on, sent_at from core.factory_approval_reminder where factory_id = p_loser
on conflict do nothing;
delete from core.factory_approval_reminder where factory_id = p_loser;

  delete from core.vendor_contact lc
  where lc.factory_id = p_loser
    and exists (
      select 1 from core.vendor_contact sc
      where sc.factory_id = p_survivor
        and sc.contact_id is not distinct from lc.contact_id
        and sc.role is not distinct from lc.role
    );
  update core.vendor_contact set factory_id = p_survivor where factory_id = p_loser;

  delete from core.factory_alias la
  where la.factory_id = p_loser
    and exists (
      select 1 from core.factory_alias sa
      where sa.factory_id = p_survivor
        and sa.normalized_alias = la.normalized_alias
    );
  update core.factory_alias set factory_id = p_survivor where factory_id = p_loser;

  update core.factory_source_ref set factory_id = p_survivor where factory_id = p_loser;

  update crm.opportunity set factory_id = p_survivor where factory_id = p_loser;
  update pim.product set factory_id = p_survivor where factory_id = p_loser;
  update pim.product_sample set factory_id = p_survivor where factory_id = p_loser;
  update plm.erp_vendor set factory_id = p_survivor where factory_id = p_loser;
  update plm.production_order set factory_id = p_survivor where factory_id = p_loser;
  update plm.rfq_vendor set factory_id = p_survivor where factory_id = p_loser;
  update plm.style_tracker_item_bridge set factory_id = p_survivor where factory_id = p_loser;

  -- #4708: owner-reviewed fields fill survivor gaps; link rows move and dedupe.
  select * into v_loser from core.factory where id = p_loser;
  update core.factory set designflow_vendor_id = null where id = p_loser;
  update core.factory s set
    designflow_vendor_id = coalesce(s.designflow_vendor_id, v_loser.designflow_vendor_id),
    party_type = coalesce(s.party_type, v_loser.party_type),
    trade_name = coalesce(s.trade_name, v_loser.trade_name),
    orders_completed = coalesce(s.orders_completed, v_loser.orders_completed),
    orders_with_problem = coalesce(s.orders_with_problem, v_loser.orders_with_problem)
  where s.id = p_survivor;

  insert into core.factory_rep (factory_id, name)
  select p_survivor, name from core.factory_rep where factory_id = p_loser
  on conflict (factory_id, name) do nothing;
  delete from core.factory_rep where factory_id = p_loser;

  update core.factory_vendor_login set factory_id = p_survivor where factory_id = p_loser;

  delete from core.factory_representation
  where (trading_company_id = p_loser and factory_id = p_survivor)
     or (trading_company_id = p_survivor and factory_id = p_loser);
  insert into core.factory_representation (trading_company_id, factory_id)
  select p_survivor, factory_id from core.factory_representation where trading_company_id = p_loser
  on conflict do nothing;
  insert into core.factory_representation (trading_company_id, factory_id)
  select trading_company_id, p_survivor from core.factory_representation where factory_id = p_loser
  on conflict do nothing;
  delete from core.factory_representation where trading_company_id = p_loser or factory_id = p_loser;

  -- Survivor's categories keep their ranks; the loser's extra ones follow, up to five.
  insert into core.factory_product_category (factory_id, product_category_id, rank)
  select p_survivor, l.product_category_id,
         (select coalesce(max(rank), 0) from core.factory_product_category where factory_id = p_survivor)
           + row_number() over (order by l.rank)
  from core.factory_product_category l
  where l.factory_id = p_loser
    and not exists (select 1 from core.factory_product_category s
                    where s.factory_id = p_survivor and s.product_category_id = l.product_category_id)
  order by l.rank
  limit greatest(0, 5 - (select count(*) from core.factory_product_category where factory_id = p_survivor));
  delete from core.factory_product_category where factory_id = p_loser;

  if p_alias_loser_name then
    insert into core.factory_alias (factory_id, alias, alias_type, source_system, notes)
    select p_survivor, v_loser_name, 'other', 'merge', 'from merged factory ' || p_loser
    on conflict (factory_id, normalized_alias) do nothing;
    if v_loser_display is not null and lower(v_loser_display) <> lower(v_loser_name) then
      insert into core.factory_alias (factory_id, alias, alias_type, source_system, notes)
      select p_survivor, v_loser_display, 'other', 'merge',
        'display name from merged factory ' || p_loser
      on conflict (factory_id, normalized_alias) do nothing;
    end if;
  end if;

  delete from core.factory where id = p_loser;
end;
$function$
;
revoke all on function core.merge_factory(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function core.merge_factory(uuid, uuid, boolean) to service_role;

commit;
