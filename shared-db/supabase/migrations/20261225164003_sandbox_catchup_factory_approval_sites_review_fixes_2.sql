-- Sandbox catch-up (#7555): DesignFlow sandbox (xupnyeifmpsacrqahwwm) ONLY. Never apply to shared preview or production.
-- Same executable SQL as 20261225164002; its base 20261225163901 is the sandbox's 20261225163902.
-- derived-from: 20261225163902
-- Issue #7555: fixes the five blocking review findings on PR #7559 (#7561).
-- 1. The upload trigger's automatic re-approval is not a hand edit: it no longer reaches a site.
-- 2. A hand edit that changes or clears the facility number withdraws the old hand-entered site.
-- 3. A re-read that finds no facility number keeps the site it found before.
-- 4. A site that falls back to another form takes that form's values only.
-- 5. A factory merge keeps the site result it chose (later expiry) when it reconciles exporters.

create or replace function core.factory_approval_sync_site()
returns trigger language plpgsql security definer set search_path = pg_catalog, core as $$
declare
  v_number text := nullif(upper(btrim(new.facility_number)), '');
  v_old text := nullif(upper(btrim(old.facility_number)), '');
  v_moved boolean := nullif(upper(btrim(new.facility_number)), '')
                     is distinct from nullif(upper(btrim(old.facility_number)), '');
begin
  -- #7561: skip updates made by another trigger (form upload) or by core.merge_factory.
  if pg_trigger_depth() > 1 or current_setting('core.factory_merge', true) = 'on' then
    return new;
  end if;
  if new.value_source <> 'manual' or new.program not in ('disney','nbcu') then
    return new;
  end if;
  if (new.is_approved, new.approved_name, new.facility_number, new.issued_on, new.expires_on, new.form_reference)
     is not distinct from
     (old.is_approved, old.approved_name, old.facility_number, old.issued_on, old.expires_on, old.form_reference) then
    return new;
  end if;
  -- #7561: a changed or cleared number withdraws the old hand-entered site (a form-backed one stays).
  if v_moved and v_old is not null then
    update core.factory_approval_site
       set is_approved = false, value_source = 'manual', updated_by = new.updated_by
     where factory_id = new.factory_id and program = new.program
       and facility_number = v_old and current_form_id is null;
  end if;
  if v_number is null then
    return new;
  end if;
  insert into core.factory_approval_site as s
    (factory_id, program, facility_number, is_approved, approved_name, issued_on, expires_on,
     form_reference, value_source, updated_by)
  values (new.factory_id, new.program, v_number, new.is_approved, new.approved_name, new.issued_on,
          new.expires_on, new.form_reference, 'manual', new.updated_by)
  on conflict (factory_id, program, facility_number) do update set
    is_approved = case when v_moved or new.is_approved is distinct from old.is_approved then new.is_approved else s.is_approved end,
    approved_name = case when v_moved or new.approved_name is distinct from old.approved_name then new.approved_name else s.approved_name end,
    issued_on = case when v_moved or new.issued_on is distinct from old.issued_on then new.issued_on else s.issued_on end,
    expires_on = case when v_moved or new.expires_on is distinct from old.expires_on then new.expires_on else s.expires_on end,
    form_reference = case when v_moved or new.form_reference is distinct from old.form_reference then new.form_reference else s.form_reference end,
    value_source = 'manual', updated_by = new.updated_by;
  return new;
end $$;
revoke all on function core.factory_approval_sync_site() from public, anon, authenticated;

create or replace function core.record_factory_approval_form_ocr(
  p_form_id uuid, p_ocr_text text, p_name text, p_number text, p_expires_on date,
  p_error text default null, p_engine text default 'indra',
  p_issued_on date default null, p_form_reference text default null, p_aliases text[] default null)
returns void language plpgsql security definer set search_path = pg_catalog, core as $$
declare f core.factory_approval_form; v_prev core.factory_approval_form; v_site core.factory_approval_site;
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

  -- #7555 review fixes (#7557, #7561): a re-read that moves this form to another facility number releases
  -- the old site to that facility's latest other form (its values only), or withdraws it if none is left.
  for v_site in select * from core.factory_approval_site x
            where x.current_form_id = f.id and f.extracted_number is not null
              and x.facility_number <> f.extracted_number loop
    select * into v_prev from core.factory_approval_form o
     where o.factory_id = v_site.factory_id and o.program = v_site.program and o.id <> f.id
       and o.extracted_number = v_site.facility_number and o.ocr_status = 'done'
     order by o.uploaded_at desc, o.id desc
     limit 1;
    if found then
      update core.factory_approval_site
         set approved_name = v_prev.extracted_name, issued_on = v_prev.extracted_issued_on,
             expires_on = v_prev.extracted_expires_on, form_reference = v_prev.extracted_form_reference,
             value_source = 'ocr', current_form_id = v_prev.id, updated_by = null
       where id = v_site.id;
    else
      update core.factory_approval_site
         set is_approved = false, current_form_id = null, updated_by = null
       where id = v_site.id;
    end if;
  end loop;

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

-- core.merge_factory: body = 20261225163800 plus the #7561 lines.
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
-- #7561: the exporter copy below must not overwrite the sites merged above.
perform set_config('core.factory_merge', 'on', true);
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
perform set_config('core.factory_merge', '', true);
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
