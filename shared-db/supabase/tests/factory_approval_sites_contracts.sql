-- Verification for migration 20261225163800_core_factory_approval_sites (popcre/shared-db#7555).
-- Proves: one exporter keeps one site per facility number printed on its forms; a renewal of
-- the same facility updates its site; the exporter row keeps its old behaviour; renewal
-- reminders are per site; core.merge_factory moves sites. Rolls back.
begin;

do $$
declare
  v_exp uuid; v_other uuid;
  f0 uuid; f1 uuid; f2 uuid; f3 uuid; v_recipient uuid;
  v_sites int; v_expiry date; v_current uuid;
begin
  insert into core.factory (name, code) values ('Sites Exporter #7555', 'T7555A') returning id into v_exp;
  insert into core.factory (name, code) values ('Sites Loser #7555', 'T7555B') returning id into v_other;

  insert into core.factory_approval_form (factory_id, program, storage_path)
  values (v_exp, 'disney', 't7555/a.pdf') returning id into f1;
  insert into core.factory_approval_form (factory_id, program, storage_path, uploaded_at)
  values (v_exp, 'disney', 't7555/b.pdf', now() + interval '1 minute') returning id into f2;
  perform core.record_factory_approval_form_ocr(f1, 'text', 'Xianju Zhongcheng', ' fac-000001 ', current_date + 35, null, 'indra', current_date - 330);
  perform core.record_factory_approval_form_ocr(f2, 'text', 'Jinhua Zhuotai', 'FAC-000002', null, null, 'indra', current_date - 10);

  select count(*) into v_sites from core.factory_approval_site where factory_id = v_exp and program = 'disney';
  if v_sites <> 2 then raise exception '#7555: expected 2 sites, got %', v_sites; end if;
  if not exists (select 1 from core.factory_approval_site where factory_id = v_exp and facility_number = 'FAC-000001'
                   and approved_name = 'Xianju Zhongcheng' and expires_on = current_date + 35 and current_form_id = f1) then
    raise exception '#7555: site FAC-000001 not filled from its form';
  end if;
  select current_form_id into v_current from core.factory_approval where factory_id = v_exp and program = 'disney';
  if v_current is distinct from f2 then raise exception '#7555: exporter row must still follow the newest form'; end if;

  -- Renewal of the same facility updates its site, no third site.
  insert into core.factory_approval_form (factory_id, program, storage_path, uploaded_at)
  values (v_exp, 'disney', 't7555/c.pdf', now() + interval '2 minutes') returning id into f3;
  perform core.record_factory_approval_form_ocr(f3, 'text', 'Xianju Zhongcheng', 'FAC-000001', null, null, 'indra', current_date);
  select count(*) into v_sites from core.factory_approval_site where factory_id = v_exp;
  select expires_on into v_expiry from core.factory_approval_site where factory_id = v_exp and facility_number = 'FAC-000001';
  if v_sites <> 2 or v_expiry <> (current_date + interval '1 year')::date then
    raise exception '#7555: renewal must update the existing site (sites %, expiry %)', v_sites, v_expiry;
  end if;
  -- An older form processed late never overwrites a newer one. It must be a form still
  -- waiting to be read: a done form is read once (#7576).
  insert into core.factory_approval_form (factory_id, program, storage_path, uploaded_at)
  values (v_exp, 'disney', 't7555/older.pdf', now() - interval '1 minute') returning id into f0;
  perform core.record_factory_approval_form_ocr(f0, 'text', 'Old', 'FAC-000001', current_date + 35, null, 'indra', current_date - 330);
  if (select current_form_id from core.factory_approval_site where factory_id = v_exp and facility_number = 'FAC-000001') <> f3 then
    raise exception '#7555: an older form replaced the newer one on its site';
  end if;

  -- A reminder is marked only when somebody receives it (#7560), so give it a recipient.
  insert into app.profile (email, status) values ('t7555-recipient@fixture.invalid', 'active') returning id into v_recipient;
  insert into app.user_role (profile_id, role_id) select v_recipient, id from app.role where slug = 'licensing';

  -- Reminders: FAC-000002 is not due; make both due on the same date and expect two reminders.
  update core.factory_approval_site set expires_on = current_date + 7 where factory_id = v_exp;
  perform core.queue_factory_approval_reminders();
  select count(*) into v_sites from core.factory_approval_reminder where factory_id = v_exp;
  if v_sites <> 2 then raise exception '#7555: expected one reminder per site, got %', v_sites; end if;
  perform core.queue_factory_approval_reminders();
  if (select count(*) from core.factory_approval_reminder where factory_id = v_exp) <> 2 then
    raise exception '#7555: reminders must not repeat';
  end if;

  -- Merge: the loser's sites move to the survivor.
  insert into core.factory_approval_site (factory_id, program, facility_number, approved_name, expires_on)
  values (v_other, 'nbcu', 'L-99999', 'Jinhua Da-King', current_date + 200);
  perform core.merge_factory(v_other, v_exp, false);
  if not exists (select 1 from core.factory_approval_site where factory_id = v_exp and facility_number = 'L-99999') then
    raise exception '#7555: merge_factory lost a site';
  end if;

  -- Facility numbers are stored normalised.
  begin
    insert into core.factory_approval_site (factory_id, program, facility_number) values (v_exp, 'disney', 'fac-3');
    raise exception '#7555: lower-case facility number accepted';
  exception when check_violation then null;
  end;
end $$;

rollback;
