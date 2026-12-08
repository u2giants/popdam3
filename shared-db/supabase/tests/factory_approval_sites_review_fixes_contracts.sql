-- Verification for migration 20261225163901_core_factory_approval_sites_review_fixes (popcre/shared-db#7555, #7557).
-- Proves: a hand edit on the exporter row renews or withdraws the matching site; an edit that
-- touches no site field leaves the site alone; a form re-read with a corrected facility number
-- withdraws the old site (or hands it to the facility's other form). Rolls back.
begin;

do $$
declare
  v_exp uuid; f1 uuid; f2 uuid; f3 uuid;
  v_ok boolean; v_expiry date; v_form uuid;
begin
  insert into core.factory (name, code) values ('Sites Fix Exporter #7555', 'T7555F') returning id into v_exp;

  -- Today's live screen: renew, then withdraw, through the exporter row.
  update core.factory_approval
     set is_approved = true, facility_number = 'fac-500', expires_on = current_date + 300, value_source = 'manual'
   where factory_id = v_exp and program = 'disney';
  if not exists (select 1 from core.factory_approval_site where factory_id = v_exp and facility_number = 'FAC-500'
                   and is_approved and expires_on = current_date + 300) then
    raise exception '#7557: a hand-entered exporter approval must create its site';
  end if;
  update core.factory_approval set expires_on = current_date + 400 where factory_id = v_exp and program = 'disney';
  select expires_on into v_expiry from core.factory_approval_site where factory_id = v_exp and facility_number = 'FAC-500';
  if v_expiry <> current_date + 400 then raise exception '#7557: a hand renewal must reach the site (got %)', v_expiry; end if;
  update core.factory_approval_site set approved_name = 'Edited on site' where factory_id = v_exp and facility_number = 'FAC-500';
  update core.factory_approval set is_approved = false where factory_id = v_exp and program = 'disney';
  select is_approved into v_ok from core.factory_approval_site where factory_id = v_exp and facility_number = 'FAC-500';
  if v_ok then raise exception '#7557: a hand withdrawal must reach the site'; end if;
  if (select approved_name from core.factory_approval_site where factory_id = v_exp and facility_number = 'FAC-500') <> 'Edited on site' then
    raise exception '#7557: an unchanged exporter field must not overwrite the site';
  end if;

  -- A re-read with a corrected number withdraws the wrongly read site.
  insert into core.factory_approval_form (factory_id, program, storage_path) values (v_exp, 'nbcu', 't7557/a.pdf') returning id into f1;
  perform core.record_factory_approval_form_ocr(f1, 't', 'Jinhua Da-King', 'L-1', current_date + 200);
  perform core.record_factory_approval_form_ocr(f1, 't', 'Jinhua Da-King', 'L-7', current_date + 200);
  select is_approved, current_form_id into v_ok, v_form from core.factory_approval_site where factory_id = v_exp and facility_number = 'L-1';
  if v_ok or v_form is not null then raise exception '#7557: the wrongly read facility must be withdrawn'; end if;
  if not exists (select 1 from core.factory_approval_site where factory_id = v_exp and facility_number = 'L-7' and is_approved and current_form_id = f1) then
    raise exception '#7557: the corrected facility must be approved from the form';
  end if;

  -- When the old facility has another form, the site falls back to it instead.
  insert into core.factory_approval_form (factory_id, program, storage_path, uploaded_at)
  values (v_exp, 'nbcu', 't7557/b.pdf', now() - interval '1 day') returning id into f2;
  perform core.record_factory_approval_form_ocr(f2, 't', 'Jinhua Zhuotai', 'L-9', current_date + 50);
  insert into core.factory_approval_form (factory_id, program, storage_path) values (v_exp, 'nbcu', 't7557/c.pdf') returning id into f3;
  perform core.record_factory_approval_form_ocr(f3, 't', 'Jinhua Zhuotai', 'L-9', current_date + 365);
  perform core.record_factory_approval_form_ocr(f3, 't', 'Other', 'L-10', current_date + 365);
  select current_form_id, expires_on into v_form, v_expiry from core.factory_approval_site where factory_id = v_exp and facility_number = 'L-9';
  if v_form <> f2 or v_expiry <> current_date + 50 then
    raise exception '#7557: the site must fall back to its other form (form %, expiry %)', v_form, v_expiry;
  end if;
end $$;

rollback;
