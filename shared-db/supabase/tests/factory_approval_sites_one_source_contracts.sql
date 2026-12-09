-- Verification for migration 20261225171137_core_factory_approval_sites_one_source (popcre/shared-db#7555).
-- Replaces the #7557/#7561 sync tests. Proves: the exporter row creates only the first site and
-- never edits one afterwards; a site entered directly is in renewals; an
-- upload never touches a site; a form is read once; a merge keeps the later site expiry. Rolls back.
begin;

do $$
declare
  v_exp uuid; v_los uuid; f1 uuid;
  r core.factory_approval_site;
begin
  insert into core.factory (name, code) values ('Sites One Source #7555', 'T7555S') returning id into v_exp;

  -- 1. First hand entry creates the site; later exporter edits change no site.
  update core.factory_approval set is_approved = true, facility_number = 'fac-1', expires_on = current_date + 30, value_source = 'manual'
   where factory_id = v_exp and program = 'disney';
  select * into r from core.factory_approval_site where factory_id = v_exp and program = 'disney' and facility_number = 'FAC-1';
  if not found or not r.is_approved or r.expires_on is distinct from current_date + 30 then
    raise exception '#7555: the first hand entry must create its site';
  end if;
  update core.factory_approval set facility_number = 'FAC-2', expires_on = current_date + 300 where factory_id = v_exp and program = 'disney';
  if (select count(*) from core.factory_approval_site where factory_id = v_exp and program = 'disney') <> 1 then
    raise exception '#7555: an exporter edit must not add a site once one exists';
  end if;
  select * into r from core.factory_approval_site where factory_id = v_exp and facility_number = 'FAC-1';
  if not found or r.expires_on is distinct from current_date + 30 then
    raise exception '#7555: an exporter edit must not change an existing site';
  end if;

  -- 2. An approved site entered directly on a new factory (exporter row still seeded not
  --    approved) is in renewals (#7578).
  insert into core.factory (name, code) values ('Sites Direct #7555', 'T7555D') returning id into v_los;
  insert into core.factory_approval_site (factory_id, program, facility_number, is_approved, expires_on, value_source)
  values (v_los, 'disney', 'D-1', true, current_date + 1, 'manual');
  if not exists (select 1 from core.factory_approval_renewal_due where factory_id = v_los and facility_number = 'D-1') then
    raise exception '#7578: a directly entered approved site due soon must be in renewals';
  end if;

  -- 3. An upload re-approves the exporter but never touches a site.
  update core.factory_approval set is_approved = false where factory_id = v_exp and program = 'disney';
  update core.factory_approval_site set is_approved = false where factory_id = v_exp and facility_number = 'FAC-1';
  insert into core.factory_approval_form (factory_id, program, storage_path) values (v_exp, 'disney', 't7555s/a.pdf') returning id into f1;
  select * into r from core.factory_approval_site where factory_id = v_exp and facility_number = 'FAC-1';
  if not found or r.is_approved then raise exception '#7555: an upload must not reapprove a withdrawn site'; end if;

  -- 4. A form is read once.
  perform core.record_factory_approval_form_ocr(f1, 't', 'Jinhua Zhuotai', 'FAC-7', current_date + 200);
  perform core.record_factory_approval_form_ocr(f1, 't', 'Other', null, current_date + 9);
  if (select extracted_number from core.factory_approval_form where id = f1) is distinct from 'FAC-7' then
    raise exception '#7555: a second OCR result must not change a done form';
  end if;
  select * into r from core.factory_approval_site where factory_id = v_exp and facility_number = 'FAC-7';
  if not found or not r.is_approved or r.current_form_id is distinct from f1 or r.expires_on is distinct from current_date + 200 then
    raise exception '#7555: a second OCR result must not change the site';
  end if;

  -- 5. A merge keeps the later site expiry when it copies the loser's exporter approval.
  insert into core.factory (name, code) values ('Sites One Source Loser #7555', 'T7555T') returning id into v_los;
  insert into core.factory_approval_site (factory_id, program, facility_number, is_approved, expires_on, value_source)
  values (v_exp, 'nbcu', 'M-1', true, current_date + 400, 'manual');
  update core.factory_approval set is_approved = true, facility_number = 'M-1', expires_on = current_date + 100, value_source = 'manual'
   where factory_id = v_los and program = 'nbcu';
  perform core.merge_factory(v_los, v_exp);
  select * into r from core.factory_approval_site where factory_id = v_exp and program = 'nbcu' and facility_number = 'M-1';
  if not found or r.expires_on is distinct from current_date + 400 then
    raise exception '#7555: the merge must keep the later site expiry (got %)', r.expires_on;
  end if;
end $$;

rollback;
