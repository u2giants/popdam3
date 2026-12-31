-- =====================================================================================
-- Allow Sales Assistants to merge duplicate contacts and mark/unmark contacts defunct
-- in POP CRM, while keeping contact archiving limited to administrators and sales.
-- Work issue popcre/shared-db#8624, claim #8625.
-- derived-from: 20261106144600, 20261226193000
--
-- Owner rule (Albert Hazan, 2026-12-28, Questions for Albert Q14):
-- "Allow Sales Assistants to merge, and mark contacts defunct in POP CRM"
-- Recorded in docs/business-rules/customers-contacts-and-organizations.md
-- ("Who may add and change customers and contacts in CRM").
--
-- - api.crm_merge_contacts: recreated from its current live definition (20261106144600)
--   with only the authorization check widened to administrator, sales, sales_assistant.
-- - crm.contact_ext (crm_write policy): altered from 20261226193000 so sales_assistant
--   with CRM access can insert/update/delete unarchived defunct rows (archived_at is null
--   and archived_by is null), while preventing direct archive/unarchive writes.
-- - api.crm_archive_contact is untouched (remains administrator and sales only).
--
-- ROLLBACK (forward fix): a new migration restoring api.crm_merge_contacts from
-- 20261106144600 and crm.contact_ext crm_write from 20261226193000.
-- =====================================================================================
begin;
set local lock_timeout = '2s';
set local statement_timeout = '60s';

-- Acquire the table lock with a bounded wait so ordinary CRM reads are never held up.
do $lock$
declare v_try int;
begin
  perform set_config('lock_timeout', '1s', true);
  for v_try in 1..20 loop
    begin
      lock table crm.contact_ext in access exclusive mode;
      exit;
    exception when lock_not_available or deadlock_detected then
      if v_try = 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
  perform set_config('lock_timeout', '2s', true);
end $lock$;

-- Refuse to apply if either starting object drifted from its reviewed live definition.
do $guard$
declare
  v_fn_md5 text;
  v_pol_ok boolean;
begin
  select md5(p.prosrc) into v_fn_md5
  from pg_catalog.pg_proc p
  where p.oid = to_regprocedure('api.crm_merge_contacts(uuid, uuid)');

  if v_fn_md5 is distinct from 'cb60c66b27ac747a39019b4ab753470c' then
    raise exception '8624: api.crm_merge_contacts(uuid, uuid) missing or differs from reviewed body (%); reconcile rather than overwrite', coalesce(v_fn_md5, '<missing>');
  end if;

  select exists (
    select 1 from pg_policies p
    where p.schemaname = 'crm'
      and p.tablename = 'contact_ext'
      and p.policyname = 'crm_write'
      and p.cmd = 'ALL'
      and p.permissive = 'PERMISSIVE'
      and p.roles = array['authenticated']::name[]
      and p.qual = '(( SELECT app.has_app_access(''crm''::app.app_name) AS has_app_access) AND ( SELECT app.has_any_role(ARRAY[''administrator''::app.app_role, ''sales''::app.app_role]) AS has_any_role))'
      and p.with_check = p.qual
  ) into v_pol_ok;

  if not v_pol_ok then
    raise exception '8624: crm.contact_ext policy crm_write differs from reviewed definition; nothing was applied';
  end if;
end $guard$;

alter policy crm_write on crm.contact_ext
  using (
    (select app.has_app_access('crm'::app.app_name))
    and (
      (select app.has_any_role(array['administrator', 'sales']::app.app_role[]))
      or (
        (select app.has_role('sales_assistant'::app.app_role))
        and archived_at is null
        and archived_by is null
      )
    )
  )
  with check (
    (select app.has_app_access('crm'::app.app_name))
    and (
      (select app.has_any_role(array['administrator', 'sales']::app.app_role[]))
      or (
        (select app.has_role('sales_assistant'::app.app_role))
        and archived_at is null
        and archived_by is null
      )
    )
  );

create or replace function api.crm_merge_contacts(p_keep_id uuid, p_drop_id uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'app', 'core', 'crm', 'public'
as $function$
declare
  v_drop core.contact;
begin
  if not (coalesce(app.has_app_access('crm'), false)
          and app.has_any_role(array['administrator', 'sales', 'sales_assistant']::app.app_role[])) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if p_keep_id = p_drop_id then
    raise exception 'crm: cannot merge a contact into itself' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from core.contact ct where ct.id = p_keep_id) then
    raise exception 'crm: contact % not found', p_keep_id using errcode = 'no_data_found';
  end if;
  select * into v_drop from core.contact ct where ct.id = p_drop_id;
  if not found then
    raise exception 'crm: contact % not found', p_drop_id using errcode = 'no_data_found';
  end if;
  if exists (select 1 from crm.contact_ext xe
             where xe.contact_id in (p_keep_id, p_drop_id)
               and xe.archived_at is not null) then
    raise exception 'crm: cannot merge archived contacts; restore them first'
      using errcode = 'check_violation';
  end if;

  -- Fill blank fields on the kept contact from the dropped one.
  update core.contact ct set
    first_name = coalesce(ct.first_name, v_drop.first_name),
    last_name = coalesce(ct.last_name, v_drop.last_name),
    full_name = coalesce(ct.full_name, v_drop.full_name),
    email = coalesce(ct.email, v_drop.email),
    phone = coalesce(ct.phone, v_drop.phone),
    title = coalesce(ct.title, v_drop.title)
  where ct.id = p_keep_id;

  -- core.contact_company: drop rows the kept contact already has, move the rest.
  delete from core.contact_company cc
   where cc.contact_id = p_drop_id
     and exists (select 1 from core.contact_company k
                 where k.contact_id = p_keep_id
                   and k.company_id = cc.company_id
                   and k.relationship_type = cc.relationship_type);
  update core.contact_company set contact_id = p_keep_id where contact_id = p_drop_id;

  update core.contact_source_ref set contact_id = p_keep_id where contact_id = p_drop_id;

  -- core.vendor_contact: unique (factory_id, contact_id, role) — drop collisions.
  delete from core.vendor_contact vc
   where vc.contact_id = p_drop_id
     and exists (select 1 from core.vendor_contact k
                 where k.factory_id = vc.factory_id
                   and k.contact_id = p_keep_id
                   and k.role is not distinct from vc.role);
  update core.vendor_contact set contact_id = p_keep_id where contact_id = p_drop_id;

  update crm.department set primary_contact_id = p_keep_id where primary_contact_id = p_drop_id;
  update crm.email_message set contact_id = p_keep_id where contact_id = p_drop_id;
  update crm.meeting_note set contact_id = p_keep_id where contact_id = p_drop_id;
  update crm.note set contact_id = p_keep_id where contact_id = p_drop_id;
  update crm.opportunity set contact_id = p_keep_id where contact_id = p_drop_id;
  update crm.task set contact_id = p_keep_id where contact_id = p_drop_id;
  update pim.product set buyer_contact_id = p_keep_id where buyer_contact_id = p_drop_id;
  update pim.project set primary_contact_id = p_keep_id where primary_contact_id = p_drop_id;

  -- Hide the dropped contact from CRM lists; undo = clear archived_at.
  insert into crm.contact_ext (contact_id, archived_at, archived_by)
  values (p_drop_id, now(), auth.uid())
  on conflict (contact_id) do update
    set archived_at = now(),
        archived_by = excluded.archived_by;

  return p_keep_id;
end;
$function$;

commit;
