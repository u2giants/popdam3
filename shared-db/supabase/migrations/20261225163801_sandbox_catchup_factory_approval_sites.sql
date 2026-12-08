-- Sandbox catch-up (#7555): DesignFlow sandbox (xupnyeifmpsacrqahwwm) ONLY. Never apply to shared preview or production.
-- Same executable SQL as 20261225163800, whose merge_factory base 20261225130500 is not in the sandbox ledger;
-- the sandbox holds the identical body from its catch-up 20261225130600.
-- derived-from: 20261225130600
-- Issue #7555 (follow-up to #7070). One exporter (trading company) can hold several
-- production factories under Disney FAMA / NBCU LMS, each with its own form, facility
-- number and expiry. A site is keyed by the facility number printed on the form, so a
-- renewal of the same facility updates it and a new facility adds one.
-- The exporter-level core.factory_approval row keeps its current behaviour, so the live
-- DesignFlow screen keeps working until its new version ships. Renewal reminders become
-- per site. core.merge_factory moves sites (body = 20261225130500 plus the #7555 block).

create table core.factory_approval_site (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references core.factory(id) on delete cascade,
  program text not null check (program in ('disney','nbcu')),
  facility_number text not null
    check (facility_number = upper(btrim(facility_number)) and facility_number <> ''),
  is_approved boolean not null default true,
  approved_name text,
  issued_on date,
  expires_on date,
  form_reference text,
  value_source text not null default 'manual' check (value_source in ('manual','ocr')),
  current_form_id uuid references core.factory_approval_form(id) on delete set null,
  updated_by uuid default app.current_profile_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (factory_id, program, facility_number)
);
comment on table core.factory_approval_site is
  'Production factories approved under an exporter (core.factory) for Disney FAMA or NBCU LMS, one row per facility number printed on the form (e.g. FAC-099456, L-12813). Indra OCR of the newest form for that facility fills name, dates and reference; licensing and production may edit by hand.';
create index factory_approval_site_current_form_idx on core.factory_approval_site (current_form_id);
create trigger set_updated_at before update on core.factory_approval_site
  for each row execute function app.set_updated_at();

alter table core.factory_approval_site enable row level security;
create policy approval_site_manage on core.factory_approval_site for all to authenticated
  using (app.has_any_role(array['administrator','licensing','production']::app.app_role[]))
  with check (app.has_any_role(array['administrator','licensing','production']::app.app_role[]));
create policy approval_site_read on core.factory_approval_site for select to authenticated
  using (app.has_any_role(array['administrator','sales','licensing','production','designer','viewer']::app.app_role[]));
grant select, insert, update on core.factory_approval_site to authenticated;
grant all on core.factory_approval_site to service_role;

-- Existing form-backed or hand-entered licensor approvals become their exporter's first site.
insert into core.factory_approval_site
  (factory_id, program, facility_number, is_approved, approved_name, issued_on, expires_on,
   form_reference, value_source, current_form_id, updated_by)
select factory_id, program, upper(btrim(facility_number)), is_approved, approved_name, issued_on,
       expires_on, form_reference, value_source, current_form_id, updated_by
  from core.factory_approval
 where program in ('disney','nbcu') and nullif(btrim(facility_number), '') is not null
on conflict do nothing;

-- Indra result: also upsert the site for the facility printed on the form.
create or replace function core.record_factory_approval_form_ocr(
  p_form_id uuid, p_ocr_text text, p_name text, p_number text, p_expires_on date,
  p_error text default null, p_engine text default 'indra',
  p_issued_on date default null, p_form_reference text default null, p_aliases text[] default null)
returns void language plpgsql security definer set search_path = pg_catalog, core as $$
declare f core.factory_approval_form;
begin
  update core.factory_approval_form
     set ocr_status = case when p_error is null then 'done' else 'failed' end,
         ocr_engine = p_engine, ocr_text = p_ocr_text,
         extracted_name = nullif(btrim(p_name), ''),
         extracted_number = nullif(upper(btrim(p_number)), ''),
         extracted_issued_on = p_issued_on,
         -- FAMA prints no expiry: it lapses 1 year after issuance.
         extracted_expires_on = coalesce(p_expires_on,
           case when program = 'disney' and p_issued_on is not null
                then (p_issued_on + interval '1 year')::date end),
         extracted_form_reference = nullif(btrim(p_form_reference), ''),
         extracted_aliases = p_aliases,
         ocr_error = p_error, ocr_processed_at = now()
   where id = p_form_id
  returning * into f;
  if not found then raise exception 'factory approval form % not found', p_form_id; end if;
  if p_error is not null then return; end if;

  if not exists (select 1 from core.factory_approval_form n
                  where n.factory_id = f.factory_id and n.program = f.program
                    and n.ocr_status = 'done' and n.uploaded_at > f.uploaded_at) then
    update core.factory_approval a
       set is_approved = true,
           approved_name = coalesce(f.extracted_name, a.approved_name),
           facility_number = coalesce(f.extracted_number, a.facility_number),
           issued_on = coalesce(f.extracted_issued_on, a.issued_on),
           expires_on = coalesce(f.extracted_expires_on, a.expires_on),
           form_reference = coalesce(f.extracted_form_reference, a.form_reference),
           value_source = 'ocr', current_form_id = f.id, updated_by = null
     where a.factory_id = f.factory_id and a.program = f.program;
  end if;

  -- #7555: the newest processed form for a facility drives that facility's site.
  if f.extracted_number is not null
     and not exists (select 1 from core.factory_approval_form n
                      where n.factory_id = f.factory_id and n.program = f.program
                        and n.extracted_number = f.extracted_number
                        and n.ocr_status = 'done' and n.uploaded_at > f.uploaded_at) then
    insert into core.factory_approval_site as s
      (factory_id, program, facility_number, is_approved, approved_name, issued_on, expires_on,
       form_reference, value_source, current_form_id, updated_by)
    values (f.factory_id, f.program, f.extracted_number, true, f.extracted_name, f.extracted_issued_on,
            f.extracted_expires_on, f.extracted_form_reference, 'ocr', f.id, null)
    on conflict (factory_id, program, facility_number) do update set
      is_approved = true,
      approved_name = coalesce(excluded.approved_name, s.approved_name),
      issued_on = coalesce(excluded.issued_on, s.issued_on),
      expires_on = coalesce(excluded.expires_on, s.expires_on),
      form_reference = coalesce(excluded.form_reference, s.form_reference),
      value_source = 'ocr', current_form_id = excluded.current_form_id, updated_by = null;
  end if;
end $$;

-- Reminders: one per site (facility) and expiry date. Exporter rows without sites still remind.
alter table core.factory_approval_reminder add column facility_key text not null default '';
alter table core.factory_approval_reminder drop constraint factory_approval_reminder_pkey;
alter table core.factory_approval_reminder
  add constraint factory_approval_reminder_pkey primary key (factory_id, program, facility_key, expires_on);
update core.factory_approval_reminder r
   set facility_key = upper(btrim(a.facility_number))
  from core.factory_approval a
 where a.factory_id = r.factory_id and a.program = r.program
   and nullif(btrim(a.facility_number), '') is not null;

create or replace view core.factory_approval_renewal_due with (security_invoker = true) as
select s.factory_id, fa.name as factory_name, s.program,
       case s.program when 'disney' then 'FAMA' else 'LMS' end as form_name,
       s.approved_name, s.facility_number, s.expires_on,
       s.expires_on - current_date as days_left
  from core.factory_approval_site s
  join core.factory fa on fa.id = s.factory_id
 where s.is_approved and s.expires_on is not null
   and s.expires_on <= current_date + 42
union all
select a.factory_id, fa.name, a.program,
       case a.program when 'disney' then 'FAMA' else 'LMS' end,
       a.approved_name, a.facility_number, a.expires_on,
       a.expires_on - current_date
  from core.factory_approval a
  join core.factory fa on fa.id = a.factory_id
 where a.is_approved and a.program in ('disney','nbcu')
   and a.expires_on is not null
   and a.expires_on <= current_date + 42
   and not exists (select 1 from core.factory_approval_site s
                    where s.factory_id = a.factory_id and s.program = a.program);

create or replace function core.queue_factory_approval_reminders()
returns integer language plpgsql security definer set search_path = pg_catalog, core, app as $$
declare v_count integer := 0; v_rows integer; r record; v_label text;
begin
  for r in
    select d.*, coalesce(upper(btrim(d.facility_number)), '') as facility_key
      from core.factory_approval_renewal_due d
     where not exists (select 1 from core.factory_approval_reminder s
                        where s.factory_id = d.factory_id and s.program = d.program
                          and s.facility_key = coalesce(upper(btrim(d.facility_number)), '')
                          and s.expires_on = d.expires_on)
  loop
    v_label := case when r.approved_name is not null and lower(r.approved_name) <> lower(r.factory_name)
                    then format('%s (%s)', r.factory_name, r.approved_name) else r.factory_name end;
    insert into app.notification (profile_id, app, target_schema, target_table, target_id, title, body, payload)
    select distinct ur.profile_id, 'plm'::app.app_name, 'core', 'factory', r.factory_id,
           format('Updated %s form needed: %s', r.form_name, v_label),
           format('The %s approval for %s expires %s. Please obtain and upload an updated %s form.',
                  case r.program when 'disney' then 'Disney' else 'NBCUniversal' end,
                  v_label, to_char(r.expires_on, 'Mon DD, YYYY'), r.form_name),
           jsonb_build_object('kind','factory_approval_renewal','program',r.program,
                              'expires_on',r.expires_on,'facility_number',r.facility_number)
      from app.user_role ur join app.role ro on ro.id = ur.role_id
     where ro.slug in ('licensing','production') and ur.revoked_at is null;
    get diagnostics v_rows = row_count;
    v_count := v_count + v_rows;
    insert into core.factory_approval_reminder (factory_id, program, facility_key, expires_on)
    values (r.factory_id, r.program, r.facility_key, r.expires_on)
    on conflict do nothing;
  end loop;
  return v_count;
end $$;
revoke all on function core.queue_factory_approval_reminders() from public, anon, authenticated;
grant execute on function core.queue_factory_approval_reminders() to service_role;

-- DesignFlow backend login: read and edit sites (no delete), like core.factory_approval.
do $g$
begin
  if to_regrole('designflow_prod_backend_grants') is null then
    raise notice '#7555: designflow_prod_backend_grants absent; nothing to grant';
    return;
  end if;
  grant select, insert, update on core.factory_approval_site to designflow_prod_backend_grants;
  create policy factory_approval_site_dflow_prod_backend_select on core.factory_approval_site
    for select to designflow_prod_backend_grants using (true);
  create policy factory_approval_site_dflow_prod_backend_insert on core.factory_approval_site
    for insert to designflow_prod_backend_grants with check (true);
  create policy factory_approval_site_dflow_prod_backend_update on core.factory_approval_site
    for update to designflow_prod_backend_grants using (true) with check (true);
end
$g$;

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
