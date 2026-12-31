-- An email can carry a proposed customer or program until staff confirm it (popcre/shared-db#8778).
-- derived-from: 20261226163500
--
-- crm.email_message gets four empty-by-default columns. company_id, department_id, opportunity_id,
-- routing_status and routing_method keep their meaning, so no stage, list or count changes and a
-- proposal never counts as filed. api.crm_email_suggestion_list is the only reader of the new columns.
--
-- Included in the list: a PENDING proposal on an email nobody filed by hand.
-- Excluded: REJECTED proposals, emails filed by hand (MANUAL), skipped emails, emails already in a
-- program, a customer proposal on an email that already has a customer, and archived customers and
-- programs, as in the other CRM lists.
--
-- core.merge_customer is copied from 20261226163500 with one added line, so a proposal follows a
-- merged customer. Existing grants are kept.
--
-- Rollback: a forward migration that drops the view, restores core.merge_customer from
-- 20261226163500, then drops the index and the four columns.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

do $guard$
begin
  if (select md5(prosrc) from pg_proc where oid = 'core.merge_customer(uuid,uuid,boolean)'::regprocedure)
     is distinct from '826fddadbd0b71c5c28fa61da1d5e827' then
    raise exception '#8778: core.merge_customer differs from the reviewed body; reconcile rather than overwrite';
  end if;
end $guard$;

alter table crm.email_message
  add column suggested_company_id uuid references core.customer(id) on delete set null,
  add column suggested_opportunity_id uuid references crm.opportunity(id) on delete set null,
  add column suggestion_method text,
  add column suggestion_state text
    constraint email_message_suggestion_state_check check (suggestion_state in ('PENDING', 'REJECTED'));

comment on column crm.email_message.suggested_company_id is
  'Customer proposed for this email, waiting for a person. Never means the email is filed.';
comment on column crm.email_message.suggested_opportunity_id is
  'Program proposed for this email, waiting for a person. Never means the email is filed.';
comment on column crm.email_message.suggestion_method is 'How the proposal was found, in routing_method terms.';
comment on column crm.email_message.suggestion_state is
  'PENDING until a person decides; REJECTED keeps a declined proposal from being offered again.';

create index crm_email_message_pending_suggestion_idx
  on crm.email_message (received_at desc nulls last, id)
  where suggestion_state = 'PENDING';

create view api.crm_email_suggestion_list with (security_invoker = true) as
select e.id,
       e.subject,
       e.sender,
       e.recipients,
       e.received_at,
       e.body_preview,
       e.routing_status,
       e.routing_method,
       e.company_id,
       e.department_id,
       e.suggestion_method,
       coalesce(o.company_id, sc.id) as suggested_company_id,
       coalesce(oc.name, sc.name) as suggested_company_name,
       o.department_id as suggested_department_id,
       d.name as suggested_department_name,
       o.id as suggested_opportunity_id,
       o.name as suggested_opportunity_name
  from crm.email_message e
  left join crm.opportunity o on o.id = e.suggested_opportunity_id
        and coalesce(o.status, '') <> 'archived'
  left join core.customer oc on oc.id = o.company_id
  left join crm.department d on d.id = o.department_id
  left join core.customer sc on sc.id = e.suggested_company_id
        and not exists (select 1 from crm.customer_ext x where x.customer_id = sc.id and x.archived_at is not null)
 where e.suggestion_state = 'PENDING'
   and e.opportunity_id is null
   and e.routing_method is distinct from 'MANUAL'
   and e.routing_status is distinct from 'SKIPPED'
   and (o.id is not null or (sc.id is not null and e.company_id is null));

comment on view api.crm_email_suggestion_list is
  'POP CRM Email Routing: emails with a proposed customer or program waiting for a person (#8778).';
revoke all on api.crm_email_suggestion_list from public, anon, authenticated;
grant select on api.crm_email_suggestion_list to authenticated, service_role;

create or replace function core.merge_customer(p_loser uuid, p_survivor uuid, p_alias_loser_name boolean default true)
returns void
language plpgsql
security definer
set search_path to 'core', 'crm', 'pim', 'dam', 'plm', 'app', 'public'
as $function$
declare
  v_loser_name text;
  v_loser_display text;
begin
  if p_loser = p_survivor then
    raise exception 'merge_customer: loser and survivor are the same (%).', p_loser;
  end if;
  if not exists (select 1 from core.customer where id = p_survivor) then
    raise exception 'merge_customer: survivor % does not exist.', p_survivor;
  end if;
  select name, display_name into v_loser_name, v_loser_display
  from core.customer where id = p_loser;
  if not found then
    raise exception 'merge_customer: loser % does not exist.', p_loser;
  end if;

  -- Serialize concurrent attempts for the same pair in a stable order.
  perform pg_advisory_xact_lock(hashtextextended(least(p_loser::text, p_survivor::text), 0));
  perform pg_advisory_xact_lock(hashtextextended(greatest(p_loser::text, p_survivor::text), 0));

  -- Per-app 1:1 rows: move one-sided data, collapse identical rows, and stop
  -- before data loss when business fields differ.
  perform core.reconcile_merge_extension_row('crm.customer_ext', 'customer_id', p_loser, p_survivor);
  perform core.reconcile_merge_extension_row('pim.customer_ext', 'customer_id', p_loser, p_survivor);
  perform core.reconcile_merge_extension_row('dam.customer_ext', 'customer_id', p_loser, p_survivor);

  -- Customer Channels are set membership. Preserve the survivor assignment on
  -- duplicate membership and move every loser-only assignment.
  delete from core.customer_channel lc
  where lc.customer_id = p_loser
    and exists (
      select 1 from core.customer_channel sc
      where sc.customer_id = p_survivor and sc.channel_id = lc.channel_id
    );
  update core.customer_channel set customer_id = p_survivor where customer_id = p_loser;

  -- CRM department/company consistency must be resolved before ordinary FK
  -- repoints because enforcement triggers validate both columns together.
  update core.contact_company cc
  set company_id = p_survivor, crm_department_id = s.id
  from crm.department l
  join crm.department s on s.company_id = p_survivor and s.name = l.name
  where l.company_id = p_loser and cc.crm_department_id = l.id;

  update crm.opportunity o
  set company_id = p_survivor, department_id = s.id
  from crm.department l
  join crm.department s on s.company_id = p_survivor and s.name = l.name
  where l.company_id = p_loser and o.department_id = l.id;

  delete from crm.department l
  where l.company_id = p_loser
    and exists (
      select 1 from crm.department s
      where s.company_id = p_survivor and s.name = l.name
    );
  update crm.department set company_id = p_survivor where company_id = p_loser;

  delete from core.contact_company lc
  where lc.company_id = p_loser
    and exists (
      select 1 from core.contact_company sc
      where sc.company_id = p_survivor and sc.contact_id = lc.contact_id
    );
  update core.contact_company set company_id = p_survivor where company_id = p_loser;
  update crm.opportunity set company_id = p_survivor where company_id = p_loser;

  delete from core.customer_alias la
  where la.customer_id = p_loser
    and exists (
      select 1 from core.customer_alias sa
      where sa.customer_id = p_survivor
        and sa.normalized_alias = la.normalized_alias
    );
  update core.customer_alias set customer_id = p_survivor where customer_id = p_loser;

  update core.company_source_ref set company_id = p_survivor where company_id = p_loser;

  -- DesignFlow numbers (#4253): saved RFQs and samples keep the loser's number,
  -- now linked to the survivor. Only one number per customer is offered.
  update dflow_prod.customer_number l
     set is_primary = false, offer = 'never'
   where l.customer_id = p_loser and l.is_primary
     and exists (select 1 from dflow_prod.customer_number s
                  where s.customer_id = p_survivor and s.is_primary);
  update dflow_prod.customer_number set customer_id = p_survivor where customer_id = p_loser;

  update core.factory set company_id = p_survivor where company_id = p_loser;
  update crm.email_message set company_id = p_survivor where company_id = p_loser;
  update crm.email_message set suggested_company_id = p_survivor where suggested_company_id = p_loser;
  update crm.ingested_domain set customer_id = p_survivor where customer_id = p_loser;
  update crm.licensor_approval_thread set company_id = p_survivor where company_id = p_loser;
  update crm.meeting_note set company_id = p_survivor where company_id = p_loser;
  update crm.note set company_id = p_survivor where company_id = p_loser;
  update crm.task set company_id = p_survivor where company_id = p_loser;
  update dam.asset set company_id = p_survivor where company_id = p_loser;
  update dam.style_group set company_id = p_survivor where company_id = p_loser;
  update dam.style_guide_file set company_id = p_survivor where company_id = p_loser;
  update pim.customer_order set company_id = p_survivor where company_id = p_loser;
  update pim.design_collection set company_id = p_survivor where company_id = p_loser;
  update pim.product set company_id = p_survivor where company_id = p_loser;
  update pim.project set company_id = p_survivor where company_id = p_loser;
  update plm.erp_customer set customer_id = p_survivor where customer_id = p_loser;
  update plm.item set company_id = p_survivor where company_id = p_loser;


  update plm.production_order set company_id = p_survivor where company_id = p_loser;
  update plm.rfq_group set company_id = p_survivor where company_id = p_loser;
  update plm.style_tracker_item_bridge set company_id = p_survivor where company_id = p_loser;
  update public.assets set customer_id = p_survivor where customer_id = p_loser;
  update public.style_groups set customer_id = p_survivor where customer_id = p_loser;
  update public.style_tracker_rows set customer_id = p_survivor where customer_id = p_loser;

  if p_alias_loser_name then
    insert into core.customer_alias (customer_id, alias, alias_type, source_system, notes)
    select p_survivor, v_loser_name, 'other', 'merge', 'from merged customer ' || p_loser
    on conflict (customer_id, normalized_alias) do nothing;
    if v_loser_display is not null and lower(v_loser_display) <> lower(v_loser_name) then
      insert into core.customer_alias (customer_id, alias, alias_type, source_system, notes)
      select p_survivor, v_loser_display, 'other', 'merge',
        'display name from merged customer ' || p_loser
      on conflict (customer_id, normalized_alias) do nothing;
    end if;
  end if;

  delete from core.customer where id = p_loser;
end;
$function$;

commit;
