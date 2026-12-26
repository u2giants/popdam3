-- =====================================================================================
-- Align eight CRM customer and contact functions with the published owner rule.
-- Work issue popcre/shared-db#8479.
-- derived-from: 20260708143000, 20260825215931, 20260828030532, 20261028191645
-- derived-from: 20261106144600, 20261225010406, 20261226014202, 20261226014604
--
-- Owner rule (Albert Hazan, 2026-12-24): docs/business-rules/
-- customers-contacts-and-organizations.md, "Who may add and change customers and contacts".
--
-- Each function is recreated from its current definition with only its authorization check
-- aligned. The guard refuses any other starting body. CREATE OR REPLACE keeps the owner and
-- the grants. No rows are changed.
--
-- ROLLBACK (forward fix): a new migration that restores the bodies of the versions above.
-- =====================================================================================
begin;
set local lock_timeout = '2s';
set local statement_timeout = '60s';

do $guard$
declare
  v_drift text;
begin
  select string_agg(e.sig, ', ') into v_drift
  from (values
    ('api.crm_create_contact(text, text, text, text, uuid, uuid, text)', '59adb4af445a5c01c99948d64830f6c6'),
    ('api.crm_create_customer(text, text, text, text, text, text)', '7b3bda3bbde1471a71945e93b3e29b99'),
    ('api.crm_import_buyer_department(uuid, uuid, uuid, uuid)', '0bd75bb692071bc65467385a981c7ce2'),
    ('api.crm_set_customer_logo(uuid, text)', 'babbab5748ef8a36569711763df8de02'),
    ('api.crm_set_prospect_enabled(uuid, boolean)', 'b3c935a7c433544fdfdec793375b600c'),
    ('api.crm_update_contact(uuid, text, text, text, text, text, text, uuid, uuid, text, text, boolean, boolean, boolean, boolean, boolean, boolean, boolean)', '8ed1ee706757e3bcd799e4de45bfe251'),
    ('api.crm_update_customer(uuid, text, text, text, text, text, text, text, boolean)', '47fc5f2b444e91d70e9172624cd9f2b6'),
    ('api.crm_update_ingested_domain(uuid, text)', '94e1cb958749a13542e05eb176c7f697')
  ) as e(sig, body_md5)
  left join pg_catalog.pg_proc p on p.oid = to_regprocedure(e.sig)
  where md5(p.prosrc) is distinct from e.body_md5;
  if v_drift is not null then
    raise exception 'missing or differs from the reviewed body: %; reconcile rather than overwrite', v_drift;
  end if;
end $guard$;

CREATE OR REPLACE FUNCTION api.crm_create_contact(p_full_name text, p_email text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_job_title text DEFAULT NULL::text, p_company_id uuid DEFAULT NULL::uuid, p_crm_department_id uuid DEFAULT NULL::uuid, p_scope text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'app', 'core', 'crm', 'public'
AS $function$
declare
  v_name text := nullif(btrim(coalesce(p_full_name, '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_title text := nullif(btrim(coalesce(p_job_title, '')), '');
  v_scope text := upper(coalesce(btrim(coalesce(p_scope, '')), ''));
  v_scope_db text;
  v_contact_id uuid;
  v_dup text;
begin
  if not (coalesce(app.has_app_access('crm'), false)
          and app.has_any_role(array['administrator', 'sales', 'sales_assistant']::app.app_role[])) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if v_name is null then
    raise exception 'crm: contact name required' using errcode = 'check_violation';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'crm: valid contact email required' using errcode = 'check_violation';
  end if;
  if v_scope not in ('', 'COMPANY_WIDE', 'DEPARTMENT', 'IGNORED') then
    raise exception 'crm: contact scope must be COMPANY_WIDE or DEPARTMENT'
      using errcode = 'check_violation';
  end if;
  v_scope_db := nullif(v_scope, '');

  if p_company_id is not null
     and not exists (select 1 from core.customer c where c.id = p_company_id) then
    raise exception 'crm: customer % not found', p_company_id using errcode = 'no_data_found';
  end if;
  if p_crm_department_id is not null
     and not exists (select 1 from crm.department d where d.id = p_crm_department_id) then
    raise exception 'crm: department % not found', p_crm_department_id using errcode = 'no_data_found';
  end if;

  if v_email is not null then
    select coalesce(ct.full_name, nullif(btrim(concat_ws(' ', ct.first_name, ct.last_name)), ''), ct.email::text)
      into v_dup
      from core.contact ct
      where ct.email = v_email
      limit 1;
    if found then
      raise exception 'crm: a contact with email % already exists (%)', v_email, v_dup
        using errcode = 'unique_violation';
    end if;
  end if;

  insert into core.contact (full_name, email, phone, title, status)
  values (v_name, v_email::extensions.citext, v_phone, v_title, 'active')
  returning id into v_contact_id;

  if p_company_id is not null then
    insert into core.contact_company
      (contact_id, company_id, relationship_type, title, scope, crm_department_id)
    values (v_contact_id, p_company_id, 'buyer', v_title, v_scope_db, p_crm_department_id);
  end if;

  return v_contact_id;
end;
$function$;

CREATE OR REPLACE FUNCTION api.crm_create_customer(p_name text, p_domain text, p_customer_status text DEFAULT 'POTENTIAL_CUSTOMER'::text, p_display_name text DEFAULT NULL::text, p_chain_type text DEFAULT NULL::text, p_routing_aliases text DEFAULT NULL::text)
 RETURNS core.customer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'app', 'core', 'crm', 'public'
AS $function$
declare
  v_name   text := nullif(btrim(coalesce(p_name, '')), '');
  v_domain text := lower(trim(both '.' from regexp_replace(btrim(coalesce(p_domain, '')), '^(https?://)?(www\.)?([^/:?#]*).*$', '\3', 'i')));
  v_status text := upper(btrim(coalesce(p_customer_status, 'POTENTIAL_CUSTOMER')));
  v_chain  text := nullif(upper(btrim(coalesce(p_chain_type, ''))), '');
  v_owner  text;
  result   core.customer;
begin
  if not (coalesce(app.has_app_access('crm'), false)
          and app.has_any_role(array['administrator', 'sales', 'sales_assistant']::app.app_role[])) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if v_name is null then
    raise exception 'crm: customer name is required' using errcode = 'check_violation';
  end if;

  if v_domain = '' or position('.' in v_domain) = 0 or v_domain ~ '\s' then
    raise exception 'crm: a valid customer domain is required' using errcode = 'check_violation';
  end if;

  if v_status not in ('ACTIVE_CUSTOMER', 'POTENTIAL_CUSTOMER') then
    raise exception 'crm: customer status must be ACTIVE_CUSTOMER or POTENTIAL_CUSTOMER'
      using errcode = 'check_violation';
  end if;

  if v_chain is not null and v_chain not in
     ('OFF_PRICE', 'SPECIALTY', 'VALUE', 'MASS_MARKET', 'GROCERY_DRUG', 'ECOM', 'CLUB', 'OTHER') then
    raise exception 'crm: unknown chain type %', p_chain_type using errcode = 'check_violation';
  end if;

  -- Serialize concurrent creates for the same domain, then refuse a domain an
  -- existing customer already owns (same normalisation as the #4936 matcher).
  perform pg_advisory_xact_lock(hashtextextended('crm_create_customer:' || v_domain, 0));

  select c.name into v_owner
  from core.customer c
  where lower(trim(both '.' from regexp_replace(btrim(coalesce(c.domain, '')), '^(https?://)?(www\.)?([^/:?#]*).*$', '\3', 'i'))) = v_domain
  limit 1;
  if found then
    raise exception 'crm: domain % already belongs to customer "%"', v_domain, v_owner
      using errcode = 'unique_violation';
  end if;

  insert into core.customer (
    name, display_name, domain, status, is_potential,
    customer_status, chain_type, routing_aliases, metadata
  )
  values (
    v_name,
    nullif(btrim(coalesce(p_display_name, '')), ''),
    v_domain,
    case when v_status = 'ACTIVE_CUSTOMER' then 'active'::app.entity_status else 'potential'::app.entity_status end,
    v_status = 'POTENTIAL_CUSTOMER',
    v_status,
    v_chain,
    nullif(btrim(coalesce(p_routing_aliases, '')), ''),
    jsonb_build_object('source', 'crm_create_customer', 'created_by', auth.uid())
  )
  returning * into result;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION api.crm_import_buyer_department(p_contact_id uuid, p_company_id uuid, p_department_id uuid, p_expected_department_id uuid DEFAULT NULL::uuid)
 RETURNS core.contact
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'app', 'core', 'crm', 'public'
AS $function$
declare
  v_contact core.contact;
  v_cc_id uuid;
  v_cc_dept_id uuid;
  v_contact_archived_at timestamptz;
  v_company_archived_at timestamptz;
  v_customer_status text;
  v_dept_company_id uuid;
  v_dept_active boolean;
begin
  if not (coalesce(app.has_app_access('crm'), false)
          and app.has_any_role(array['administrator', 'sales', 'sales_assistant']::app.app_role[])) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if p_contact_id is null or p_company_id is null or p_department_id is null then
    raise exception 'crm: contact, company, and department are required'
      using errcode = 'invalid_parameter_value';
  end if;

  select ct.* into v_contact
  from core.contact ct
  where ct.id = p_contact_id
  for update;

  if not found then
    raise exception 'crm: contact % not found', p_contact_id
      using errcode = 'no_data_found';
  end if;

  select xe.archived_at into v_contact_archived_at
  from crm.contact_ext xe
  where xe.contact_id = p_contact_id
  limit 1
  for share;

  if v_contact_archived_at is not null then
    raise exception 'crm: contact % is archived', p_contact_id
      using errcode = 'check_violation';
  end if;

  -- Evaluate the requested company relationship separately (Albert Hazan, 2026-12-17).
  select x.id, x.crm_department_id
    into v_cc_id, v_cc_dept_id
  from core.contact_company x
  where x.contact_id = p_contact_id
    and x.company_id = p_company_id
  order by x.is_primary desc nulls last, x.id
  limit 1
  for update;

  if v_cc_id is null then
    raise exception 'crm: contact % is not linked to company %', p_contact_id, p_company_id
      using errcode = 'check_violation';
  end if;

  if v_cc_dept_id is distinct from p_expected_department_id then
    -- Use PT409 (HTTP 409 Conflict) instead of 40001 (serialization_failure):
    -- PostgREST automatically retries 40001 in a loop, hanging deterministic
    -- optimistic-concurrency mismatches.
    raise exception 'crm: buyer department changed before save'
      using errcode = 'PT409';
  end if;

  select c.customer_status into v_customer_status
  from core.customer c
  where c.id = p_company_id
  for share;

  select xe.archived_at into v_company_archived_at
  from crm.customer_ext xe
  where xe.customer_id = p_company_id
  limit 1
  for share;

  if v_company_archived_at is not null then
    raise exception 'crm: company % is archived', p_company_id
      using errcode = 'check_violation';
  end if;

  if v_customer_status is null
     or v_customer_status not in ('ACTIVE_CUSTOMER', 'POTENTIAL_CUSTOMER') then
    raise exception 'crm: company % is not an eligible customer', p_company_id
      using errcode = 'check_violation';
  end if;

  select d.company_id, coalesce(d.is_active, true)
    into v_dept_company_id, v_dept_active
  from crm.department d
  where d.id = p_department_id
  for share;

  if v_dept_company_id is null then
    raise exception 'crm: department % not found', p_department_id
      using errcode = 'no_data_found';
  end if;

  if not v_dept_active then
    raise exception 'crm: department % is inactive', p_department_id
      using errcode = 'check_violation';
  end if;

  if v_dept_company_id <> p_company_id then
    raise exception 'crm: department % belongs to a different company', p_department_id
      using errcode = 'foreign_key_violation';
  end if;

  update core.contact_company cc
  set crm_department_id = p_department_id,
      scope = 'DEPARTMENT'
  where cc.id = v_cc_id;

  return v_contact;
end;
$function$;

CREATE OR REPLACE FUNCTION api.crm_set_customer_logo(p_customer_id uuid, p_logo_url text DEFAULT NULL::text)
 RETURNS core.customer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'app', 'core', 'crm', 'public'
AS $function$
declare
  result core.customer;
  next_metadata jsonb;
begin
  if not (coalesce(app.has_app_access('crm'), false)
          and app.has_any_role(array['administrator', 'sales', 'sales_assistant']::app.app_role[])) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if nullif(btrim(coalesce(p_logo_url, '')), '') is null then
    update core.customer c
    set metadata = coalesce(c.metadata, '{}'::jsonb) - 'crm_logo_url'
    where c.id = p_customer_id
    returning c.* into result;
  else
    next_metadata := jsonb_set(
      coalesce((select c.metadata from core.customer c where c.id = p_customer_id), '{}'::jsonb),
      '{crm_logo_url}',
      to_jsonb(btrim(p_logo_url)),
      true
    );

    update core.customer c
    set metadata = next_metadata
    where c.id = p_customer_id
    returning c.* into result;
  end if;

  if not found then
    raise exception 'crm: customer % not found', p_customer_id using errcode = 'no_data_found';
  end if;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION api.crm_set_prospect_enabled(p_customer_id uuid, p_enabled boolean)
 RETURNS core.customer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'app', 'core', 'crm', 'public'
AS $function$
declare
  v_status app.entity_status;
  v_result core.customer;
begin
  if not (coalesce(app.has_app_access('crm'), false)
          and app.has_any_role(array['administrator', 'sales', 'sales_assistant']::app.app_role[])) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if p_customer_id is null or p_enabled is null then
    raise exception 'crm: customer and on/off value are required'
      using errcode = 'invalid_parameter_value';
  end if;

  select c.* into v_result from core.customer c where c.id = p_customer_id for update;
  if not found then
    raise exception 'crm: customer % not found', p_customer_id using errcode = 'no_data_found';
  end if;

  if v_result.customer_status is distinct from 'POTENTIAL_CUSTOMER' then
    raise exception 'crm: only a potential customer can be switched on or off'
      using errcode = 'check_violation';
  end if;

  v_status := case when p_enabled then 'potential' else 'inactive' end;

  -- Already on (potential or active) or already off: nothing to write.
  if (p_enabled and v_result.status in ('active', 'potential'))
     or (not p_enabled and v_result.status = 'inactive') then
    return v_result;
  end if;

  -- Only unconfirmed prospects may move from active to inactive.
  if v_result.status not in ('inactive', 'potential', 'active')
     or (v_result.status = 'active' and (
       v_result.is_potential is not true
       or v_result.metadata ->> 'was_active_customer' is not null
     )) then
    raise exception 'crm: a customer with status % cannot be switched here', v_result.status
      using errcode = 'check_violation';
  end if;

  update core.customer c
  set status = v_status,
      metadata = coalesce(c.metadata, '{}'::jsonb) || jsonb_build_object(
        'prospect_switch', jsonb_build_object(
          'enabled', p_enabled, 'at', now(), 'by', app.current_profile_id()))
  where c.id = p_customer_id
  returning c.* into v_result;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION api.crm_update_contact(p_contact_id uuid, p_first_name text DEFAULT NULL::text, p_last_name text DEFAULT NULL::text, p_full_name text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_job_title text DEFAULT NULL::text, p_company_id uuid DEFAULT NULL::uuid, p_crm_department_id uuid DEFAULT NULL::uuid, p_contact_type text DEFAULT NULL::text, p_scope text DEFAULT NULL::text, p_clear_company boolean DEFAULT false, p_clear_crm_department boolean DEFAULT false, p_clear_contact_type boolean DEFAULT false, p_clear_scope boolean DEFAULT false, p_clear_email boolean DEFAULT false, p_clear_phone boolean DEFAULT false, p_clear_job_title boolean DEFAULT false)
 RETURNS core.contact
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'app', 'core', 'crm', 'public'
AS $function$
declare
  result core.contact;
  v_dept_company uuid;
  -- Same normalization as api.crm_create_contact (20261106144600): trim (and
  -- for email lowercase) before storing, so both RPCs write identical shapes.
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_title text := nullif(btrim(coalesce(p_job_title, '')), '');
begin
  if not (coalesce(app.has_app_access('crm'), false)
          and app.has_any_role(array['administrator', 'sales', 'sales_assistant']::app.app_role[])) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if p_crm_department_id is not null then
    select d.company_id into v_dept_company
    from crm.department d
    where d.id = p_crm_department_id;

    if v_dept_company is null then
      raise exception 'crm: department % not found', p_crm_department_id using errcode = 'no_data_found';
    end if;

    if p_company_id is not null and p_company_id <> v_dept_company then
      raise exception 'crm: department % belongs to a different company', p_crm_department_id using errcode = 'foreign_key_violation';
    end if;
  end if;

  -- Precedence: a p_clear_* flag beats a same-call value. Passing both is
  -- defined as "clear" (the value is ignored), which also keeps the
  -- auto-attach trigger from ever seeing an address on a clearing save.
  update core.contact ct
  set
    first_name = coalesce(p_first_name, ct.first_name),
    last_name  = coalesce(p_last_name, ct.last_name),
    full_name  = coalesce(
      p_full_name,
      nullif(trim(concat_ws(' ', coalesce(p_first_name, ct.first_name), coalesce(p_last_name, ct.last_name))), ''),
      ct.full_name
    ),
    email      = case when p_clear_email then null else coalesce(v_email::extensions.citext, ct.email) end,
    phone      = case when p_clear_phone then null else coalesce(v_phone, ct.phone) end,
    title      = case when p_clear_job_title then null else coalesce(v_title, ct.title) end
  where ct.id = p_contact_id
  returning ct.* into result;

  if not found then
    raise exception 'crm: contact % not found', p_contact_id using errcode = 'no_data_found';
  end if;

  if p_clear_company then
    delete from core.contact_company cc
    where cc.contact_id = p_contact_id
      and cc.relationship_type = 'buyer';
  end if;

  if p_company_id is not null then
    update core.contact_company cc
    set is_primary = false
    where cc.contact_id = p_contact_id
      and cc.relationship_type = 'buyer'
      and cc.company_id <> p_company_id;

    insert into core.contact_company (
      contact_id,
      company_id,
      relationship_type,
      contact_type,
      scope,
      crm_department_id,
      is_primary
    )
    values (
      p_contact_id,
      p_company_id,
      'buyer',
      case when p_clear_contact_type then null else p_contact_type end,
      case
        when p_clear_scope then null
        when p_scope is not null then p_scope
        when p_crm_department_id is not null then 'DEPARTMENT'
        else null
      end,
      case when p_clear_crm_department then null else p_crm_department_id end,
      true
    )
    on conflict (contact_id, company_id, relationship_type) do update
    set
      contact_type = case
        when p_clear_contact_type then null
        when excluded.contact_type is not null then excluded.contact_type
        else core.contact_company.contact_type
      end,
      scope = case
        when p_clear_scope then null
        when p_scope is not null then p_scope
        when p_crm_department_id is not null then 'DEPARTMENT'
        when p_clear_crm_department and core.contact_company.scope = 'DEPARTMENT' then 'COMPANY_WIDE'
        else core.contact_company.scope
      end,
      crm_department_id = case
        when p_clear_crm_department then null
        when excluded.crm_department_id is not null then excluded.crm_department_id
        else core.contact_company.crm_department_id
      end,
      is_primary = true;
  elsif not p_clear_company and (
    p_clear_crm_department
    or p_clear_contact_type
    or p_clear_scope
    or p_crm_department_id is not null
    or p_contact_type is not null
    or p_scope is not null
  ) then
    update core.contact_company cc
    set
      contact_type = case
        when p_clear_contact_type then null
        when p_contact_type is not null then p_contact_type
        else cc.contact_type
      end,
      scope = case
        when p_clear_scope then null
        when p_scope is not null then p_scope
        when p_crm_department_id is not null then 'DEPARTMENT'
        when p_clear_crm_department and cc.scope = 'DEPARTMENT' then 'COMPANY_WIDE'
        else cc.scope
      end,
      crm_department_id = case
        when p_clear_crm_department then null
        when p_crm_department_id is not null then p_crm_department_id
        else cc.crm_department_id
      end
    where cc.id = (
      select x.id
      from core.contact_company x
      where x.contact_id = p_contact_id
        and x.relationship_type = 'buyer'
      order by x.is_primary desc nulls last, x.id
      limit 1
    );

    -- A department-only call for a contact with no buyer relation row used to
    -- land here, match nothing, and still report success. Create the row from
    -- the department's own company, the same inherit rule the flyout applies.
    -- (p_contact_type-only / p_scope-only calls on a relation-less contact stay
    -- intentional no-ops: there is no relation row to carry them.)
    if not found and p_crm_department_id is not null then
      insert into core.contact_company (
        contact_id,
        company_id,
        relationship_type,
        contact_type,
        scope,
        crm_department_id,
        is_primary
      )
      values (
        p_contact_id,
        v_dept_company,
        'buyer',
        case when p_clear_contact_type then null else p_contact_type end,
        case
          when p_clear_scope then null
          when p_scope is not null then p_scope
          else 'DEPARTMENT'
        end,
        case when p_clear_crm_department then null else p_crm_department_id end,
        not exists (
          select 1 from core.contact_company x
          where x.contact_id = p_contact_id
            and x.relationship_type = 'buyer'
            and x.is_primary
        )
      );
    end if;
  end if;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION api.crm_update_customer(p_customer_id uuid, p_name text DEFAULT NULL::text, p_domain text DEFAULT NULL::text, p_customer_status text DEFAULT NULL::text, p_chain_type text DEFAULT NULL::text, p_routing_aliases text DEFAULT NULL::text, p_so_patterns text DEFAULT NULL::text, p_display_name text DEFAULT NULL::text, p_clear_domain boolean DEFAULT false)
 RETURNS core.customer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'app', 'core', 'crm', 'public'
AS $function$
declare
  result core.customer;
begin
  if not (coalesce(app.has_app_access('crm'), false)
          and app.has_any_role(array['administrator', 'sales', 'sales_assistant']::app.app_role[])) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if coalesce(p_clear_domain, false)
     and not coalesce(app.has_role('administrator'), false) then
    raise exception 'crm: administrator required to clear customer domain'
      using errcode = 'insufficient_privilege';
  end if;

  update core.customer c
  set
    name            = coalesce(p_name, c.name),
    domain          = case when p_clear_domain then null else coalesce(p_domain, c.domain) end,
    customer_status = coalesce(p_customer_status, c.customer_status),
    chain_type      = coalesce(p_chain_type, c.chain_type),
    routing_aliases = coalesce(p_routing_aliases, c.routing_aliases),
    so_patterns     = coalesce(p_so_patterns, c.so_patterns),
    display_name    = coalesce(p_display_name, c.display_name)
  where c.id = p_customer_id
  returning c.* into result;

  if not found then
    raise exception 'crm: customer % not found', p_customer_id using errcode = 'no_data_found';
  end if;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION api.crm_update_ingested_domain(p_ingested_domain_id uuid, p_status text DEFAULT NULL::text)
 RETURNS crm.ingested_domain
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'app', 'crm', 'public'
AS $function$
declare
  result crm.ingested_domain;
begin
  if not (coalesce(app.has_app_access('crm'), false)
          and app.has_any_role(array['administrator', 'sales', 'sales_assistant']::app.app_role[])) then
    raise exception 'crm: not authorized' using errcode = 'insufficient_privilege';
  end if;

  if p_status is not null
     and p_status not in ('new', 'ACTIVE_CUSTOMER', 'POTENTIAL_CUSTOMER', 'OTHER') then
    raise exception 'crm: invalid ingested-domain status %', p_status
      using errcode = 'check_violation';
  end if;

  update crm.ingested_domain d
  set status = coalesce(p_status, d.status)
  where d.id = p_ingested_domain_id
  returning d.* into result;

  if not found then
    raise exception 'crm: ingested domain % not found', p_ingested_domain_id
      using errcode = 'no_data_found';
  end if;

  return result;
end;
$function$;

comment on function api.crm_create_customer(text, text, text, text, text, text) is
  'Human-reviewed CRM customer creation (#4982). Requires CRM access and the administrator, sales or sales assistant role. Creates one core.customer (ACTIVE_CUSTOMER or POTENTIAL_CUSTOMER) with a normalized domain; refuses a blank name or a domain another customer already owns. Existing insert triggers link ingested domains and attach unattached contacts on the domain.';

comment on function api.crm_set_prospect_enabled(uuid, boolean) is
  'CRM: switch a POTENTIAL_CUSTOMER on (status potential, offered in shared pickers) or off (status inactive). Active rows require an unconfirmed prospect with no active customer history. Archived and deleted records are refused. Requires CRM access and the administrator, sales or sales assistant role; records who and when in metadata.prospect_switch.';

comment on function api.crm_update_customer(uuid, text, text, text, text, text, text, text, boolean) is
  'Guarded CRM customer update RPC. Ordinary updates require CRM access and the administrator, sales or sales assistant role. Intentional domain clearing with p_clear_domain=true additionally requires the established Administrator role; false, NULL, or omitted preserves the domain unless p_domain supplies a replacement.';

commit;
