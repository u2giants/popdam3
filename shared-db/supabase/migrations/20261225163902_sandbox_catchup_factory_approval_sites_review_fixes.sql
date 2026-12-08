-- Sandbox catch-up (#7555): DesignFlow sandbox (xupnyeifmpsacrqahwwm) ONLY. Never apply to shared preview or production.
-- Same executable SQL as 20261225163901; its base 20261225163800 is the sandbox's 20261225163801.
-- derived-from: 20261225163801
-- Issue #7555: fixes the three blocking review findings on PR #7556 (#7557).
-- 1. Every facility with a read form gets a site, not only the exporter's newest one.
-- 2. A hand edit on the exporter row (today's live screen) reaches the matching site,
--    including renewals and withdrawals, so reminders follow it.
-- 3. A form re-read with a corrected facility number releases the old site.

insert into core.factory_approval_site
  (factory_id, program, facility_number, is_approved, approved_name, issued_on, expires_on,
   form_reference, value_source, current_form_id, updated_by)
select distinct on (factory_id, program, extracted_number)
       factory_id, program, extracted_number, true, extracted_name, extracted_issued_on,
       extracted_expires_on, extracted_form_reference, 'ocr', id, null
  from core.factory_approval_form
 where ocr_status = 'done' and extracted_number is not null
 order by factory_id, program, extracted_number, uploaded_at desc, id desc
on conflict do nothing;

create function core.factory_approval_sync_site()
returns trigger language plpgsql security definer set search_path = pg_catalog, core as $$
declare
  v_number text := nullif(upper(btrim(new.facility_number)), '');
  v_moved boolean := nullif(upper(btrim(new.facility_number)), '')
                     is distinct from nullif(upper(btrim(old.facility_number)), '');
begin
  if new.value_source <> 'manual' or new.program not in ('disney','nbcu') or v_number is null then
    return new;
  end if;
  if (new.is_approved, new.approved_name, new.facility_number, new.issued_on, new.expires_on, new.form_reference)
     is not distinct from
     (old.is_approved, old.approved_name, old.facility_number, old.issued_on, old.expires_on, old.form_reference) then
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
create trigger factory_approval_sync_site after update on core.factory_approval
  for each row execute function core.factory_approval_sync_site();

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

  -- #7555 review fix: a re-read that moves this form to another facility number releases
  -- the old site to that facility's latest other form, or withdraws it if none is left.
  for v_site in select * from core.factory_approval_site x
            where x.current_form_id = f.id
              and x.facility_number is distinct from f.extracted_number loop
    select * into v_prev from core.factory_approval_form o
     where o.factory_id = v_site.factory_id and o.program = v_site.program and o.id <> f.id
       and o.extracted_number = v_site.facility_number and o.ocr_status = 'done'
     order by o.uploaded_at desc, o.id desc
     limit 1;
    if found then
      update core.factory_approval_site
         set approved_name = coalesce(v_prev.extracted_name, approved_name),
             issued_on = coalesce(v_prev.extracted_issued_on, issued_on),
             expires_on = coalesce(v_prev.extracted_expires_on, expires_on),
             form_reference = coalesce(v_prev.extracted_form_reference, form_reference),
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
