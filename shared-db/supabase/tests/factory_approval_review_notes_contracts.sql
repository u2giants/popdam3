-- Review follow-ups popcre/shared-db#7560 and #7576. Proves: forms uploaded at the same instant
-- have one winner whatever order they are read in; a reminder is marked only when somebody
-- receives it, once per recipient; a merge never replaces an approved site with an unapproved
-- one. Rolls back.
begin;

do $$
declare
  v_exp uuid; v_los uuid;
  f_low uuid := '00000000-0000-4000-8000-000000007560';
  f_high uuid := 'ffffffff-0000-4000-8000-000000007560';
  v_one uuid; v_two uuid;
  r core.factory_approval_site;
begin
  insert into core.factory (name, code) values ('Review Notes #7560', 'T7560A') returning id into v_exp;

  -- 1. Same uploaded_at: the higher id is the newer form, even when it is read first.
  insert into core.factory_approval_form (id, factory_id, program, storage_path)
  values (f_low, v_exp, 'disney', 't7560/low.pdf'), (f_high, v_exp, 'disney', 't7560/high.pdf');
  perform core.record_factory_approval_form_ocr(f_high, 't', 'Winner', 'FAC-1', current_date + 7);
  perform core.record_factory_approval_form_ocr(f_low, 't', 'Loser', 'FAC-1', current_date + 8);
  select * into r from core.factory_approval_site where factory_id = v_exp and program = 'disney' and facility_number = 'FAC-1';
  if not found or r.current_form_id is distinct from f_high or r.expires_on is distinct from current_date + 7 then
    raise exception '#7560: the older of two same-instant forms replaced the newer on its site';
  end if;
  if (select current_form_id from core.factory_approval where factory_id = v_exp and program = 'disney') is distinct from f_high then
    raise exception '#7560: the older of two same-instant forms replaced the newer on the exporter';
  end if;

  -- 2. Nobody to notify: nothing is marked, so the reminder is not lost.
  update app.user_role set revoked_at = now()
   where revoked_at is null and role_id in (select id from app.role where slug in ('licensing', 'production'));
  perform core.queue_factory_approval_reminders();
  if exists (select 1 from core.factory_approval_reminder where factory_id = v_exp) then
    raise exception '#7560: a reminder nobody received was marked as sent';
  end if;

  -- 3. A later run reaches each recipient once, including one holding both roles.
  insert into app.profile (email, status) values ('t7560-one@fixture.invalid', 'active') returning id into v_one;
  insert into app.profile (email, status) values ('t7560-two@fixture.invalid', 'active') returning id into v_two;
  insert into app.user_role (profile_id, role_id)
  select v_one, id from app.role where slug in ('licensing', 'production');
  insert into app.user_role (profile_id, role_id)
  select v_two, id from app.role where slug = 'production';
  perform core.queue_factory_approval_reminders();
  perform core.queue_factory_approval_reminders();
  if (select count(*) from app.notification where target_id = v_exp and profile_id = v_one) <> 1
     or (select count(*) from app.notification where target_id = v_exp and profile_id = v_two) <> 1
     or (select count(*) from app.notification where target_id = v_exp) <> 2
     or (select count(*) from core.factory_approval_reminder where factory_id = v_exp) <> 1 then
    raise exception '#7560: expected one notification per recipient and one mark';
  end if;

  -- 4. A merge keeps the approved site, whichever side holds it and whatever the dates.
  insert into core.factory (name, code) values ('Review Notes Loser #7576', 'T7576B') returning id into v_los;
  insert into core.factory_approval_site (factory_id, program, facility_number, is_approved, expires_on)
  values (v_exp, 'nbcu', 'M-1', true, current_date + 100), (v_los, 'nbcu', 'M-1', false, current_date + 400),
         (v_exp, 'nbcu', 'M-2', false, current_date + 400), (v_los, 'nbcu', 'M-2', true, current_date + 100);
  perform core.merge_factory(v_los, v_exp, false);
  select * into r from core.factory_approval_site where factory_id = v_exp and program = 'nbcu' and facility_number = 'M-1';
  if not found or not r.is_approved or r.expires_on is distinct from current_date + 100 then
    raise exception '#7576: the merge replaced an approved site with an unapproved one';
  end if;
  select * into r from core.factory_approval_site where factory_id = v_exp and program = 'nbcu' and facility_number = 'M-2';
  if not found or not r.is_approved or r.expires_on is distinct from current_date + 100 then
    raise exception '#7576: the merge must take the approved site from the loser';
  end if;
end $$;

rollback;
