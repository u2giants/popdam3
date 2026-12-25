-- derived-from: none
-- popcre/shared-db#8160: run the role check in 31 core access rules once per query
-- instead of once per row. Each helper call with constant arguments is placed in a
-- scalar sub-select; roles, commands, grants and the logic of every rule stay the same.
-- Generated from the live rules by scripts/rls-request-constant-wrap.mjs. No rule in
-- core passes a row's column to a helper, so none had to be left out for that reason.
-- Proof that nobody's access changes: supabase/tests/rls_request_constant_exposed_contracts.sql.
-- Rollback: a new migration with the same statements without the sub-selects.

-- Take every table lock together, waiting at most one second at a time so that
-- ordinary reads are never held up for longer than that.
do $lock$
declare v_try int;
begin
  perform set_config('lock_timeout', '1s', true);
  for v_try in 1..20 loop
    begin
      lock table core.company_source_ref, core.contact, core.contact_company, core.contact_source_ref,
        core.customer, core.customer_alias, core.factory, core.factory_alias,
        core.factory_approval, core.factory_approval_form, core.factory_approval_site,
        core.factory_product_category, core.factory_rep, core.factory_representation,
        core.factory_source_ref, core.factory_vendor_login, core.licensor, core.merch_group,
        core.product_category, core.product_material, core.product_subtype, core.product_type,
        core.property, core.sku_ref, core.style_guide, core.style_guide_character,
        core.taxonomy_source_ref, core.vendor_contact
        in access exclusive mode;
      exit;
    exception when lock_not_available or deadlock_detected then
      if v_try = 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
end $lock$;

-- Remember every rule on these tables with any wrapping removed.
do $before$
declare
  v_wrapped constant text := '\( SELECT (app\.(has_role|has_any_role|has_app_access|current_profile_id)\([^()]*\)) AS \2\)';
begin
  perform set_config('pop.rls_8160', (
    select jsonb_object_agg(p.polrelid::regclass::text || '/' || p.polname, jsonb_build_array(p.polcmd, p.polpermissive, p.polroles::text,
          regexp_replace(pg_get_expr(p.polqual, p.polrelid), v_wrapped, '\1', 'g'),
          regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), v_wrapped, '\1', 'g')))::text
    from pg_policy p where p.polrelid = any (array[
      'core.company_source_ref', 'core.contact', 'core.contact_company', 'core.contact_source_ref',
      'core.customer', 'core.customer_alias', 'core.factory', 'core.factory_alias',
      'core.factory_approval', 'core.factory_approval_form', 'core.factory_approval_site',
      'core.factory_product_category', 'core.factory_rep', 'core.factory_representation',
      'core.factory_source_ref', 'core.factory_vendor_login', 'core.licensor', 'core.merch_group',
      'core.product_category', 'core.product_material', 'core.product_subtype', 'core.product_type',
      'core.property', 'core.sku_ref', 'core.style_guide', 'core.style_guide_character',
      'core.taxonomy_source_ref', 'core.vendor_contact']::regclass[])), true);
end $before$;

alter policy admin_only on core.company_source_ref
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.contact
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.contact_company
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_only on core.contact_source_ref
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.customer
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.customer_alias
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.factory
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.factory_alias
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy approval_manage on core.factory_approval
  using ((select app.has_any_role(ARRAY['administrator'::app.app_role, 'licensing'::app.app_role, 'production'::app.app_role])))
  with check ((select app.has_any_role(ARRAY['administrator'::app.app_role, 'licensing'::app.app_role, 'production'::app.app_role])));
alter policy approval_read on core.factory_approval
  using ((select app.has_any_role(ARRAY['administrator'::app.app_role, 'sales'::app.app_role, 'licensing'::app.app_role, 'production'::app.app_role, 'designer'::app.app_role, 'viewer'::app.app_role])));
alter policy form_read on core.factory_approval_form
  using ((select app.has_any_role(ARRAY['administrator'::app.app_role, 'licensing'::app.app_role, 'production'::app.app_role])));
alter policy form_upload on core.factory_approval_form
  with check (((select app.has_any_role(ARRAY['administrator'::app.app_role, 'licensing'::app.app_role, 'production'::app.app_role])) AND (ocr_status = 'pending'::text)));
alter policy approval_site_manage on core.factory_approval_site
  using ((select app.has_any_role(ARRAY['administrator'::app.app_role, 'licensing'::app.app_role, 'production'::app.app_role])))
  with check ((select app.has_any_role(ARRAY['administrator'::app.app_role, 'licensing'::app.app_role, 'production'::app.app_role])));
alter policy approval_site_read on core.factory_approval_site
  using ((select app.has_any_role(ARRAY['administrator'::app.app_role, 'sales'::app.app_role, 'licensing'::app.app_role, 'production'::app.app_role, 'designer'::app.app_role, 'viewer'::app.app_role])));
alter policy admin_write on core.factory_product_category
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.factory_rep
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.factory_representation
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_only on core.factory_source_ref
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.factory_vendor_login
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.licensor
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.merch_group
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.product_category
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.product_material
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.product_subtype
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.product_type
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.property
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.sku_ref
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.style_guide
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.style_guide_character
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_only on core.taxonomy_source_ref
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));
alter policy admin_write on core.vendor_contact
  using ((select app.has_role('administrator'::app.app_role)))
  with check ((select app.has_role('administrator'::app.app_role)));

-- Stop, and undo everything above, unless wrapping is the only difference.
do $after$
declare
  v_wrapped constant text := '\( SELECT (app\.(has_role|has_any_role|has_app_access|current_profile_id)\([^()]*\)) AS \2\)';
  v_now jsonb;
begin
  select jsonb_object_agg(p.polrelid::regclass::text || '/' || p.polname, jsonb_build_array(p.polcmd, p.polpermissive, p.polroles::text,
        regexp_replace(pg_get_expr(p.polqual, p.polrelid), v_wrapped, '\1', 'g'),
        regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), v_wrapped, '\1', 'g'))) into v_now
    from pg_policy p where p.polrelid = any (array[
      'core.company_source_ref', 'core.contact', 'core.contact_company', 'core.contact_source_ref',
      'core.customer', 'core.customer_alias', 'core.factory', 'core.factory_alias',
      'core.factory_approval', 'core.factory_approval_form', 'core.factory_approval_site',
      'core.factory_product_category', 'core.factory_rep', 'core.factory_representation',
      'core.factory_source_ref', 'core.factory_vendor_login', 'core.licensor', 'core.merch_group',
      'core.product_category', 'core.product_material', 'core.product_subtype', 'core.product_type',
      'core.property', 'core.sku_ref', 'core.style_guide', 'core.style_guide_character',
      'core.taxonomy_source_ref', 'core.vendor_contact']::regclass[]);
  if v_now is distinct from current_setting('pop.rls_8160')::jsonb then
    raise exception '8160: an access rule changed by more than its wrapping; nothing was applied';
  end if;
end $after$;
