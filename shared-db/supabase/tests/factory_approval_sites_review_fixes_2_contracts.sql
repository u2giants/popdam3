-- Verification for migration 20261225164002_core_factory_approval_sites_review_fixes_2 (popcre/shared-db#7555, #7561).
-- Proves: a form upload does not reapprove a withdrawn hand-entered site; a changed or cleared
-- number withdraws the old hand-entered site; a re-read with no number keeps its site; a fallback
-- takes only the other form's values; a factory merge keeps the later site expiry. Rolls back.
begin;

do $$
declare
  v_exp uuid; v_los uuid; f1 uuid; f2 uuid; f3 uuid;
  r core.factory_approval_site;
begin
  insert into core.factory (name, code) values ('Sites Fix2 Exporter #7561', 'T7561A') returning id into v_exp;

  -- 1. Withdrawn hand-entered site A stays withdrawn when a form for another facility is uploaded.
  update core.factory_approval set is_approved = true, facility_number = 'A-1', value_source = 'manual'
   where factory_id = v_exp and program = 'disney';
  update core.factory_approval set is_approved = false where factory_id = v_exp and program = 'disney';
  insert into core.factory_approval_form (factory_id, program, storage_path) values (v_exp, 'disney', 't7561/a.pdf') returning id into f1;
  select * into r from core.factory_approval_site where factory_id = v_exp and program = 'disney' and facility_number = 'A-1';
  if not found or r.is_approved then raise exception '#7561/1: an upload must not reapprove withdrawn site A-1'; end if;

  -- 2a. Typo fix A-1 -> A-2 withdraws the mistyped hand-entered site.
  update core.factory_approval set is_approved = true, facility_number = 'A-9', value_source = 'manual'
   where factory_id = v_exp and program = 'nbcu';
  update core.factory_approval set facility_number = 'A-2' where factory_id = v_exp and program = 'nbcu';
  select * into r from core.factory_approval_site where factory_id = v_exp and program = 'nbcu' and facility_number = 'A-9';
  if not found or r.is_approved then raise exception '#7561/2: the mistyped site A-9 must be withdrawn'; end if;
  select * into r from core.factory_approval_site where factory_id = v_exp and program = 'nbcu' and facility_number = 'A-2';
  if not found or not r.is_approved then raise exception '#7561/2: the corrected site A-2 must be approved'; end if;
  -- 2b. Withdraw and clear the number in one save.
  update core.factory_approval set is_approved = false, facility_number = null where factory_id = v_exp and program = 'nbcu';
  select * into r from core.factory_approval_site where factory_id = v_exp and program = 'nbcu' and facility_number = 'A-2';
  if not found or r.is_approved then raise exception '#7561/2: clearing the number must withdraw site A-2'; end if;

  -- 3. A re-read that finds no number keeps the site.
  insert into core.factory_approval_form (factory_id, program, storage_path) values (v_exp, 'nbcu', 't7561/b.pdf') returning id into f1;
  perform core.record_factory_approval_form_ocr(f1, 't', 'Xianju Zhongcheng', 'L-20', current_date + 200);
  perform core.record_factory_approval_form_ocr(f1, 't', 'Xianju Zhongcheng', null, current_date + 200);
  select * into r from core.factory_approval_site where factory_id = v_exp and facility_number = 'L-20';
  if not found or not r.is_approved or r.current_form_id is distinct from f1 then
    raise exception '#7561/3: a re-read without a number must keep site L-20';
  end if;

  -- 4. Fallback takes only the other form's values, blanks included.
  insert into core.factory_approval_form (factory_id, program, storage_path, uploaded_at)
  values (v_exp, 'nbcu', 't7561/c.pdf', now() - interval '1 day') returning id into f2;
  perform core.record_factory_approval_form_ocr(f2, 't', null, 'L-30', null);
  insert into core.factory_approval_form (factory_id, program, storage_path) values (v_exp, 'nbcu', 't7561/d.pdf') returning id into f3;
  perform core.record_factory_approval_form_ocr(f3, 't', 'Jinhua Zhuotai', 'L-30', current_date + 365, null, 'indra', current_date, 'REF-1');
  perform core.record_factory_approval_form_ocr(f3, 't', 'Jinhua Zhuotai', 'L-31', current_date + 365, null, 'indra', current_date, 'REF-1');
  select * into r from core.factory_approval_site where factory_id = v_exp and facility_number = 'L-30';
  if not found or r.current_form_id is distinct from f2 or r.expires_on is not null or r.approved_name is not null
     or r.issued_on is not null or r.form_reference is not null then
    raise exception '#7561/4: site L-30 must carry only form f2 values (got %)', row_to_json(r);
  end if;

  -- 5. A merge keeps the later site expiry even when it copies the loser's exporter approval.
  insert into core.factory (name, code) values ('Sites Fix2 Loser #7561', 'T7561B') returning id into v_los;
  insert into core.factory_approval_site (factory_id, program, facility_number, is_approved, expires_on, value_source)
  values (v_exp, 'disney', 'M-1', true, current_date + 400, 'manual');
  update core.factory_approval set is_approved = true, facility_number = 'M-1', expires_on = current_date + 100, value_source = 'manual'
   where factory_id = v_los and program = 'disney';
  update core.factory_approval set is_approved = false where factory_id = v_exp and program = 'disney';
  perform core.merge_factory(v_los, v_exp);
  select * into r from core.factory_approval_site where factory_id = v_exp and program = 'disney' and facility_number = 'M-1';
  if not found or r.expires_on is distinct from current_date + 400 then
    raise exception '#7561/5: the merge must keep the later site expiry (got %)', r.expires_on;
  end if;
  if current_setting('core.factory_merge', true) = 'on' then
    raise exception '#7561/5: the merge must clear its flag';
  end if;
end $$;

rollback;
