-- derived-from: 20261225163800, 20261225171137, 20261225171839
-- Factory approval sites: review follow-ups popcre/shared-db#7576 and #7560.
-- 1. core.record_factory_approval_form_ocr: newest form is ordered by (uploaded_at, id), and
--    readings for one factory and program run one at a time (#7560 item 4).
-- 2. core.queue_factory_approval_reminders: the reminder mark is claimed before the
--    notifications are written, and dropped again when there is nobody to notify, so a
--    reminder is never marked sent without reaching anyone (#7560 item 6).
-- 3. core.merge_factory: on the same facility an approved site is never replaced by an
--    unapproved one (#7576). Body otherwise equals 20261225171839.
-- Grants are unchanged: create or replace keeps them.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

create or replace function core.record_factory_approval_form_ocr(
  p_form_id uuid, p_ocr_text text, p_name text, p_number text, p_expires_on date,
  p_error text default null, p_engine text default 'indra',
  p_issued_on date default null, p_form_reference text default null, p_aliases text[] default null)
returns void language plpgsql security definer set search_path = pg_catalog, core as $$
declare f core.factory_approval_form;
begin
  -- #7560: one reading at a time per factory and program, so the newest-form checks below see
  -- every reading that committed before this one.
  perform pg_advisory_xact_lock(hashtextextended(factory_id::text || ':' || program, 7560))
     from core.factory_approval_form where id = p_form_id;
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
   where id = p_form_id and ocr_status <> 'done'
  returning * into f;
  if not found then
    -- #7555 cleanup: a form is read once; a second result for a done form changes nothing.
    if exists (select 1 from core.factory_approval_form where id = p_form_id) then return; end if;
    raise exception 'factory approval form % not found', p_form_id;
  end if;
  if p_error is not null then return; end if;

  if not exists (select 1 from core.factory_approval_form n
                  where n.factory_id = f.factory_id and n.program = f.program
                    and n.ocr_status = 'done' and (n.uploaded_at, n.id) > (f.uploaded_at, f.id)) then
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
                        and n.ocr_status = 'done' and (n.uploaded_at, n.id) > (f.uploaded_at, f.id)) then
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

create or replace function core.queue_factory_approval_reminders()
returns integer language plpgsql security definer set search_path = pg_catalog, core, app as $$
declare v_count integer := 0; v_rows integer; r record; v_label text;
begin
  for r in
    select d.*, coalesce(upper(btrim(d.facility_number)), '') as facility_key
      from core.factory_approval_renewal_due d
  loop
    -- #7560: claim the mark before writing the notifications, so an overlapping run cannot write
    -- them too. All in one transaction: any failure also undoes the claim.
    insert into core.factory_approval_reminder (factory_id, program, facility_key, expires_on)
    values (r.factory_id, r.program, r.facility_key, r.expires_on)
    on conflict do nothing;
    if not found then continue; end if;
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
    -- #7560: nobody to tell yet, so keep no mark and try again on a later run.
    if v_rows = 0 then
      delete from core.factory_approval_reminder m
       where m.factory_id = r.factory_id and m.program = r.program
         and m.facility_key = r.facility_key and m.expires_on = r.expires_on;
    end if;
  end loop;
  return v_count;
end $$;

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
-- #7555: production-factory sites move too. On the same facility the approved site wins
-- (#7576); when both agree on approval, the later expiry wins.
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
 where case when excluded.is_approved <> s.is_approved then excluded.is_approved
            else s.expires_on is null or excluded.expires_on > s.expires_on end;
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

commit;
