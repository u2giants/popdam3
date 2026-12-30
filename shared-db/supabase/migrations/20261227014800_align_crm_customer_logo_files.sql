-- derived-from: 20260708143000
-- popcre/shared-db#8580: align the crm-customer-logos bucket with the published owner rule
-- (docs/business-rules/customers-contacts-and-organizations.md, "Who may add and change
-- customers and contacts in CRM", 2026-12-24) and with the image types the CRM screens accept.
-- Each check is a scalar sub-select, so it runs once per query. Reading, the size limit and
-- the stored files stay as they are.
-- Tests: supabase/tests/crm_customer_logo_files_contracts.sql.
-- Rollback: a new migration with the previous expressions and image types.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- Stop unless the policies and the bucket are exactly the ones this file was written against.
do $before$
declare
  v_same int;
  v_check constant text := '((bucket_id = ''crm-customer-logos''::text) AND app.has_app_access(''crm''::app.app_name))';
begin
  select count(*) into v_same
  from pg_policies p
  join (values
    ('crm_customer_logos_insert', 'INSERT', null, v_check),
    ('crm_customer_logos_update', 'UPDATE', v_check, v_check),
    ('crm_customer_logos_delete', 'DELETE', v_check, null)
  ) as e(name, cmd, qual, with_check) on e.name = p.policyname
  where p.schemaname = 'storage' and p.tablename = 'objects'
    and p.cmd = e.cmd and p.permissive = 'PERMISSIVE' and p.roles = array['authenticated']::name[]
    and p.qual is not distinct from e.qual
    and p.with_check is not distinct from e.with_check;
  if v_same <> 3 then
    raise exception '8580: the crm-customer-logos policies are not the expected 3; nothing was applied';
  end if;

  if not exists (
    select 1 from storage.buckets b
    where b.id = 'crm-customer-logos' and b.public and b.file_size_limit = 5242880
      and b.allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
  ) then
    raise exception '8580: the crm-customer-logos bucket is not as expected; nothing was applied';
  end if;
end $before$;

alter policy crm_customer_logos_insert on storage.objects
  with check (bucket_id = 'crm-customer-logos'
    and (select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','sales_assistant']::app.app_role[])));

alter policy crm_customer_logos_update on storage.objects
  using (bucket_id = 'crm-customer-logos'
    and (select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','sales_assistant']::app.app_role[])))
  with check (bucket_id = 'crm-customer-logos'
    and (select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','sales_assistant']::app.app_role[])));

alter policy crm_customer_logos_delete on storage.objects
  using (bucket_id = 'crm-customer-logos'
    and (select app.has_app_access('crm'::app.app_name))
    and (select app.has_any_role(array['administrator','sales','sales_assistant']::app.app_role[])));

update storage.buckets
set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp']
where id = 'crm-customer-logos';

commit;
