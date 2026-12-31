-- derived-from: none
-- Claim popcre/shared-db#8764. Work issue popcre/designflow-backend#1601 (plan Step 1, "Build contract, v1").
--
-- Staff ask for a licensor Property that is off or missing; ColdLion adds it or turns it on; on arrival
-- our side links it to the licensor's own Property ID. This file holds the database part:
--   * request kind, the requested submission Property, and one arrival state per division;
--   * owner-granted rights exceptions, matched by exact source and ID only;
--   * readers api.requestable_submission_properties and api.off_licensor_properties;
--   * writer plm.fulfil_property_requests(p_apply), safe to repeat, scheduled once a day as the fallback.
--
-- Additive. No dflow_prod structure changes: dflow_prod."merchGroup" is only read. No Property names here.
-- An unmatched arrival never links: it becomes 'attention' with a sentence for the requester.
--
-- Sandbox services connect as the table owner and need no grant. A database without dflow_prod reads its
-- merchandise groups from dflow; the writer then has nothing to do.
--
-- Rollback: unschedule 'property-request-fulfilment', drop the functions, the trigger set, the two new
-- tables and the added columns.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

-- 1. Structure ---------------------------------------------------------------------------------------

alter table core."mgCodeRequest"
  add column request_kind text not null default 'code',
  add constraint "mgCodeRequest_request_kind_check"
    check (request_kind in ('code', 'property_add', 'property_turn_on'));
comment on column core."mgCodeRequest".request_kind is
  'code: an ordinary MG code request. property_add / property_turn_on: a licensor Property chosen from the submission site; see core."mgCodeRequestProperty".';

alter table core."mgCodeRequestDivision"
  add column arrival_state text,
  add column arrived_mg_code text,
  add column arrived_at timestamptz,
  add column arrival_note text,
  add constraint "mgCodeRequestDivision_arrival_state_check"
    check (arrival_state in ('waiting', 'live', 'attention'));
comment on column core."mgCodeRequestDivision".arrival_state is
  'Property requests only, null otherwise. Per division, because ColdLion can add one division before the other.';

create table core."mgCodeRequestProperty" (
  request_id integer primary key,
  submission_source text not null,
  submission_property_id text not null,
  site_property_name text not null,
  licensor_code text not null,
  existing_mg_code text,
  rights_status text not null,
  rights_observed_at timestamptz,
  property_id uuid,
  constraint "mgCodeRequestProperty_request_id_fkey"
    foreign key (request_id) references core."mgCodeRequest" (id) on delete cascade,
  constraint "mgCodeRequestProperty_property_id_fkey"
    foreign key (property_id) references core.property (id) on delete set null,
  constraint "mgCodeRequestProperty_text_check"
    check (btrim(submission_source) <> '' and btrim(submission_property_id) <> ''
           and btrim(site_property_name) <> '' and btrim(licensor_code) <> ''),
  constraint "mgCodeRequestProperty_rights_status_check"
    check (rights_status in ('allowed', 'blocked', 'not_checked'))
);
comment on table core."mgCodeRequestProperty" is
  'The submission-site Property one request asks for: source, ID and exact label at request time, licensor, and the rights seen then. property_id is set on fulfilment.';
create index "mgCodeRequestProperty_submission_idx"
  on core."mgCodeRequestProperty" (submission_source, submission_property_id);
create index "mgCodeRequestProperty_property_id_idx"
  on core."mgCodeRequestProperty" (property_id);

create table core.property_rights_exception (
  submission_source text not null,
  submission_property_id text not null,
  licensor_code text not null,
  authority text not null,
  reference text not null,
  granted_at timestamptz not null default now(),
  ended_at timestamptz,
  constraint property_rights_exception_pkey primary key (submission_source, submission_property_id),
  constraint property_rights_exception_text_check
    check (btrim(submission_source) <> '' and btrim(submission_property_id) <> '' and btrim(licensor_code) <> ''
           and btrim(authority) <> '' and btrim(reference) <> '')
);
comment on table core.property_rights_exception is
  'Owner-granted permission to request a Property its site does not list as allowed. Matches the exact source and ID only. Rows are added by a governed change, never by an application.';

-- 2. At most one open request per submission Property and division ------------------------------------

create function core.guard_open_property_request() returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $fn$
#variable_conflict use_column
declare
  v_request integer;
  v_prop record;
begin
  if tg_table_name = 'mgCodeRequest' then v_request := new.id; else v_request := new.request_id; end if;

  select p.submission_source as src, p.submission_property_id as sid into v_prop
    from core."mgCodeRequestProperty" p where p.request_id = v_request;
  if not found then return null; end if;

  -- Two requests sent at the same moment: the second waits here, then sees the first.
  perform pg_advisory_xact_lock(hashtextextended('property-request|' || v_prop.src || '|' || v_prop.sid, 0));

  if exists (
    select 1
      from core."mgCodeRequest" me
      join core."mgCodeRequestDivision" md on md.request_id = me.id and md.arrival_state is distinct from 'live'
      join core."mgCodeRequestProperty" op
        on op.submission_source = v_prop.src and op.submission_property_id = v_prop.sid and op.request_id <> me.id
      join core."mgCodeRequest" o on o.id = op.request_id and o.status in (1, 2)
      join core."mgCodeRequestDivision" od
        on od.request_id = o.id and od.division_id = md.division_id and od.arrival_state is distinct from 'live'
     where me.id = v_request and me.status in (1, 2)
  ) then
    raise exception 'an open request for this Property and division already exists'
      using errcode = 'unique_violation', constraint = 'mgCodeRequestProperty_open_duplicate';
  end if;
  return null;
end
$fn$;
revoke all on function core.guard_open_property_request() from public, anon, authenticated;

create trigger guard_open_property_request
  after insert or update of submission_source, submission_property_id on core."mgCodeRequestProperty"
  for each row execute function core.guard_open_property_request();
create trigger guard_open_property_request
  after insert or update of request_id, division_id on core."mgCodeRequestDivision"
  for each row execute function core.guard_open_property_request();
create trigger guard_open_property_request
  after update of status on core."mgCodeRequest"
  for each row when (old.status is distinct from new.status)
  execute function core.guard_open_property_request();

-- 3. Shared reading helpers --------------------------------------------------------------------------

-- Same rule as nameKey() in designflow-data-syncing helpers/merchGroupRecordedParents.js: only case, spaces,
-- dash and quote style and trailing punctuation are ignored. Words, years and numbers always count.
create function plm.property_name_key(p_name text) returns text
language sql immutable parallel safe
set search_path to 'pg_catalog'
as $fn$
  select regexp_replace(
           regexp_replace(
             translate(upper(btrim(coalesce(p_name, ''))),
                       U&'\2012\2013\2014\2015\2018\2019\201C\201D\00A0', '----''''"" '),
             '\s+', ' ', 'g'),
           '[\s.,;:]+$', '')
$fn$;

-- One row per ColdLion Property code and division (CW001, SP001).
-- is_on: shown under a licensor. Otherwise the code has no active row in that division.
-- An off code never placed under a licensor gets one only when core.property holds that code and name
-- under exactly one licensor; anything else stays null.
create function plm.licensed_property_codes()
returns table (division_code text, division_id integer, mg_code text, mg_name text, is_on boolean,
               licensor_code text, touched_at timestamptz)
language plpgsql stable security definer
set search_path to 'pg_catalog'
as $fn$
#variable_conflict use_column
declare
  v_rel text := coalesce(to_regclass('dflow_prod."merchGroup"'), to_regclass('dflow."merchGroup"'))::text;
begin
  if v_rel is null then return; end if;
  return query execute format($q$
    with mg as (
      select g.mg_id, btrim(g."divisionCode_fk")::text as div, btrim(g.mg_code)::text as code, g.mg_desc::text as name,
             g.is_active is true as active, nullif(btrim(p.mg_code), '')::text as lic,
             case when coalesce(g."createdTime", g."modTime") ~ '^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(\.\d+)?Z$'
                    then coalesce(g."createdTime", g."modTime")::timestamptz
                  when coalesce(g."createdTime", g."modTime") ~ '^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(\.\d+)?$'
                    then coalesce(g."createdTime", g."modTime")::timestamp at time zone 'America/New_York'
             end as touched
        from %1$s g
        left join %1$s p on p.mg_id = g.parent_id and p."mgTypeCode" = '05'
                        and btrim(p."divisionCode_fk") = btrim(g."divisionCode_fk")
       where g."mgTypeCode" = '06' and btrim(g."divisionCode_fk") in ('CW001', 'SP001')
         and btrim(coalesce(g.mg_code, '')) <> ''
    ), kept as (
      (select distinct on (div, lic, code) * from mg where active order by div, lic, code, mg_id desc)
      union all
      -- Codes are unique only within their licensor, so a code that is on elsewhere does not hide this one.
      (select distinct on (div, lic, code) * from mg m
        where not active and not exists (
              select 1 from mg a where a.div = m.div and a.code = m.code
                 and ((a.active and (a.lic = m.lic or a.lic is null or m.lic is null))
                      or (m.lic is null and a.lic is not null)))
        order by div, lic, code, mg_id desc)
    ), owned as (
      select cp.code, min(l.code) as lic, min(cp.name) as name
        from core.property cp join core.licensor l on l.id = cp.licensor_id
       where cp.code is not null group by cp.code having count(*) = 1
    )
    select k.div, case k.div when 'CW001' then 1 else 8 end, k.code, k.name, k.active,
           coalesce(k.lic, case when not k.active then o.lic end), k.touched
      from kept k
      left join owned o on o.code = k.code and plm.property_name_key(o.name) = plm.property_name_key(k.name)
  $q$, v_rel);
end
$fn$;

-- The current submission-site Property lists. Submissions only, never Creative.
-- An OPA Property gets its licensor from the lucasfilm branch or the settled studio result, else null.
create function plm.submission_property_choices(p_source text default null, p_id text default null)
returns table (submission_source text, submission_property_id text, label text, licensor_code text)
language sql stable security definer
set search_path to 'pg_catalog'
as $fn$
  with lists as (
    select 'disney_opa'::text as src, o.licensed_property_id::text as id, o.property_name::text as label,
           case when b.lucasfilm and b.disney then null
                when b.lucasfilm then 'SW'
                when s.studio in ('disney', 'pixar') then 'DY'
                when s.studio = 'marvel' then 'MV'
                when s.studio = 'lucasfilm' then 'SW' end as lic
      from plm.opa_property o
      left join (select m.licensed_property_id, bool_or(m.branch_code = 'lucasfilm') as lucasfilm,
                        bool_or(m.branch_code = 'disney') as disney
                   from plm.opa_property_scope_membership m where m.approval_status = 'approved'
                  group by m.licensed_property_id) b using (licensed_property_id)
      left join (select r.licensed_property_id, min(r.studio_code) as studio
                   from plm.opa_property_studio_resolution r
                  group by r.licensed_property_id
                 having count(*) = 1 and bool_and(r.resolution_status = 'canonical')) s using (licensed_property_id)
     where o.licensed_property_id > 0 and o.status = 'active'
    union all
    select 'warner_product_catalogue', w.source_id, w.label, 'WB'
      from plm.wb_property w
     where w.source_namespace = 'warner_product_catalogue' and w.source_id is not null and w.status = 'active'
    union all
    select 'nbcu_caf', c.choice_value, c.choice_label, 'NB'
      from plm.caf_submission_choice c
     where c.field_kind = 'primary_property'
       and c.capture_id = (select x.capture_id from plm.caf_submission_choice x where x.field_kind = 'primary_property'
                            order by x.imported_at desc, x.capture_id desc limit 1)
    union all
    select 'paramount_trackerplus', p.property_local_key, p.exact_label, 'VM'
      from plm.pmt_trackerplus_submission_property p
     where p.capture_id = (select c.id from plm.pmt_trackerplus_submission_capture c where c.status = 'complete'
                            order by c.source_captured_at desc, c.load_completed_at desc, c.id desc limit 1)
    union all
    select 'coca_cola_brandcomply', v.value_key, v.exact_label, 'CC'
      from plm.coke_vocabulary_value v
     where v.vocabulary_kind = 'brand'
       and v.capture_id = (select c.id from plm.coke_capture c where c.status = 'complete'
                            order by c.source_captured_at desc, c.load_completed_at desc, c.id desc limit 1)
    union all
    select 'sega_submissions', p.property_source_id, p.property_label, 'SE'
      from plm.sega_submission_property p
     where p.submission_capture_id = (select c.id from plm.sega_submission_capture c where c.status = 'complete'
                                       order by c.source_captured_at desc, c.id desc limit 1)
    union all
    select 'peanuts_submissions', p.option_key, p.exact_label, 'PN' from plm.peanuts_submission_property_option p
    union all
    select 'sesame_submissions', s.option_key, s.exact_label, 'SM' from plm.sesame_submission_property_option s
    union all
    select 'wildbrain_submissions', w.option_key, w.exact_label, 'SS' from plm.wildbrain_submission_property_option w
    union all
    select 'wwe_submissions', w.property_source_id, w.property_label, 'WW'
      from plm.wwe_property w
     where w.capture_id = (select c.id from plm.wwe_submission_capture c where c.status = 'complete'
                            order by c.source_captured_at desc, c.load_completed_at desc, c.id desc limit 1)
  )
  select distinct on (l.src, l.id) l.src, l.id, l.label, l.lic
    from lists l
   where (p_source is null or l.src = p_source) and (p_id is null or l.id = p_id)
     and btrim(coalesce(l.label, '')) <> ''
   order by l.src, l.id, l.label
$fn$;

-- May this exact submission Property be used for new work? Always one row.
-- An open owner exception comes first. For OPA the newest decided observation of each North America
-- home route and account counts, and one non_compliant blocks: a result is never borrowed from another
-- route or account. An undecided one is not proof of rights. Other sites publish no rights result.
create function plm.submission_property_rights(p_source text, p_id text)
returns table (rights_status text, rights_reason text, rights_exception boolean, rights_observed_at timestamptz)
language sql stable security definer
set search_path to 'pg_catalog'
as $fn$
  select case when x.found then 'allowed'
              when p_source <> 'disney_opa' then 'not_checked'
              when d.compliance_status = 'compliant' and not d.absent_from_newer_complete_capture then 'allowed'
              else 'blocked' end,
         case when x.found then 'Owner exception'
              when p_source <> 'disney_opa' then 'Rights are not checked automatically for this licensor'
              when d.compliance_status = 'compliant' and not d.absent_from_newer_complete_capture then null
              when d.compliance_status = 'non_compliant' then 'The licensor''s site lists this Property as not allowed'
              else 'No current rights evidence' end,
         x.found,
         d.source_captured_at
    from (select exists (select 1 from core.property_rights_exception e
                          where e.submission_source = p_source and e.submission_property_id = p_id
                            and (e.ended_at is null or e.ended_at > now())) as found) x
    left join lateral (
      select c.compliance_status, max(c.source_captured_at) over () as source_captured_at, c.absent_from_newer_complete_capture
        from plm.opa_property_current_compliance c
       where p_source = 'disney_opa'
         and c.licensed_property_id = case when p_id ~ '^-?[0-9]{1,18}$' then p_id::bigint end
         and c.region_code = 'north-america' and c.line_of_business_id = 200 and c.product_type_code = 'standard'
         and c.compliance_status in ('compliant', 'non_compliant')
       order by (c.compliance_status = 'non_compliant') desc, c.absent_from_newer_complete_capture, c.source_captured_at desc
       limit 1
    ) d on true
$fn$;

revoke all on function plm.property_name_key(text) from public, anon, authenticated, service_role;
revoke all on function plm.licensed_property_codes() from public, anon, authenticated, service_role;
revoke all on function plm.submission_property_choices(text, text) from public, anon, authenticated, service_role;
revoke all on function plm.submission_property_rights(text, text) from public, anon, authenticated, service_role;

-- 4. Readers for the request page ---------------------------------------------------------------------

-- p_search is compared as plain text, so quotes, % and _ mean themselves. At most 50 rows.
-- An OPA Property with no settled licensor is returned under DY, MV and SW with a null licensor_code:
-- it can be seen, not requested.
create function api.requestable_submission_properties(
  p_licensor_code text default null, p_search text default null, p_limit int default 50,
  p_submission_source text default null, p_submission_property_id text default null)
returns table (submission_source text, submission_property_id text, site_property_name text, licensor_code text,
               rights_status text, rights_reason text, rights_exception boolean, rights_observed_at timestamptz,
               state text, existing_mg_code text, divisions jsonb)
language plpgsql stable security definer
set search_path to 'pg_catalog'
as $fn$
#variable_conflict use_column
declare
  v_licensor text := nullif(upper(btrim(p_licensor_code)), '');
  v_search text := nullif(plm.property_name_key(left(p_search, 200)), '');
begin
  -- Search text with nothing to compare (only punctuation) finds nothing, rather than everything.
  if v_search is null and btrim(coalesce(p_search, '')) <> '' then return; end if;

  return query
  with picked as materialized (
    select c.submission_source as src, c.submission_property_id as id, c.label,
           plm.property_name_key(c.label) as key, x.lic, lk.code as linked_code
      from plm.submission_property_choices(p_submission_source, p_submission_property_id) c
      left join core.property lk
        on lk.submission_source = c.submission_source and lk.submission_property_id = c.submission_property_id
       and lk.code is not null
      left join core.licensor ll on ll.id = lk.licensor_id
      left join core.property_rights_exception e
        on e.submission_source = c.submission_source and e.submission_property_id = c.submission_property_id
       and (e.ended_at is null or e.ended_at > now())
      cross join lateral (select coalesce(e.licensor_code, c.licensor_code, ll.code) as lic) x
     where (v_licensor is null or x.lic = v_licensor
            or (x.lic is null and c.submission_source = 'disney_opa' and v_licensor in ('DY', 'MV', 'SW')))
       and (v_search is null
            or strpos(plm.property_name_key(c.label), v_search) > 0)
     order by (plm.property_name_key(c.label) = v_search) desc nulls last, c.label, c.submission_source, c.submission_property_id
     limit least(greatest(coalesce(p_limit, 50), 1), 50)
  ), codes as materialized (
    select k.*, plm.property_name_key(k.mg_name) as key from plm.licensed_property_codes() k
  ), per_division as (
    select p.src, p.id, d.division_code, d.division_id, m.mg_code, m.mg_name,
           case when m.is_on then 'on' when m.mg_code is not null then 'off' else 'not_in_coldlion' end as state
      from picked p
      cross join (values ('CW001', 1), ('SP001', 8)) d (division_code, division_id)
      left join lateral (
        select k.mg_code, k.mg_name, k.is_on
          from codes k
         where k.division_code = d.division_code and k.licensor_code = p.lic
           and (k.mg_code = p.linked_code or k.key = p.key)
         order by k.is_on desc, (k.mg_code = p.linked_code) desc nulls last, k.mg_code
         limit 1
      ) m on true
  ), rolled as (
    select v.src, v.id,
           case when bool_and(v.state = 'on') then 'on'
                when bool_or(v.state = 'off') then 'off'
                else 'not_in_coldlion' end as state,
           (array_agg(v.mg_code order by (v.state = 'on') desc, (v.state = 'off') desc, v.division_code))[1] as code,
           jsonb_agg(jsonb_build_object('division_code', v.division_code, 'division_id', v.division_id,
                                        'state', v.state, 'mg_code', v.mg_code, 'mg_name', v.mg_name)
                     order by v.division_code) as divisions
      from per_division v group by v.src, v.id
  )
  select p.src, p.id, p.label, p.lic,
         g.rights_status,
         case when p.lic is null then concat_ws('. ', 'Licensor not settled', g.rights_reason) else g.rights_reason end,
         g.rights_exception, g.rights_observed_at, r.state, r.code, r.divisions
    from picked p
    join rolled r on r.src = p.src and r.id = p.id
    cross join lateral plm.submission_property_rights(p.src, p.id) g
   order by (p.key = v_search) desc nulls last, p.label, p.src, p.id;
end
$fn$;

create function api.off_licensor_properties(p_licensor_code text)
returns table (division_code text, division_id integer, mg_code text, mg_name text)
language sql stable security definer
set search_path to 'pg_catalog'
as $fn$
  select k.division_code, k.division_id, k.mg_code, k.mg_name
    from plm.licensed_property_codes() k
   where not k.is_on and k.licensor_code = upper(btrim(p_licensor_code))
   order by k.mg_name, k.mg_code, k.division_code
$fn$;

revoke all on function api.requestable_submission_properties(text, text, int, text, text)
  from public, anon, authenticated, service_role;
revoke all on function api.off_licensor_properties(text) from public, anon, authenticated, service_role;

-- 5. Writer --------------------------------------------------------------------------------------------

-- Looks at every approved Property request with a division that is not live, and returns one row for each
-- with action waiting, live or attention. p_apply = false reports the same decisions and writes nothing.
-- The link needs the licensor's MG05 row, the division and the licensor's exact name (plm.property_name_key),
-- or the off code the requester named. A suggested code never links anything.
create function plm.fulfil_property_requests(p_apply boolean default false)
returns table (request_id integer, division_code text, action text, mg_code text, note text)
language plpgsql security definer
set search_path to 'pg_catalog'
as $fn$
#variable_conflict use_column
declare
  v_actor constant text := 'plm.fulfil_property_requests (popcre/designflow-backend#1601)';
  r record;
  v_action text; v_code text; v_note text; v_name text; v_key text;
  v_n integer; v_codes text; v_twin boolean; v_reason text;
  v_licensor uuid; v_owner record; v_coded record; v_site_only record;
  v_property uuid; v_cols text[]; v_site text; v_label text;
  v_authorize constant text := $q$
    insert into plm.licensing_write_authorization
      (backend_pid, transaction_id, target_table, write_kind, plan_id, plan_hash, actor, protected_columns, expires_at)
    values (pg_backend_pid(), txid_current(), 'core.property', $1, gen_random_uuid(),
            encode(extensions.digest('1601/' || $1 || '/' || $2, 'sha256'), 'hex'), $3, $4,
            clock_timestamp() + interval '1 minute') $q$;
begin
  p_apply := coalesce(p_apply, false);
  if to_regclass('dflow_prod."merchGroup"') is null then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('plm.fulfil_property_requests', 0));

  for r in
    select q.id as request_id, q.created_time, d.id as row_id,
           case d.division_id when 1 then 'CW001' when 8 then 'SP001' end as division_code,
           p.submission_source as src, p.submission_property_id as sid, p.site_property_name as label,
           p.licensor_code as lic, p.existing_mg_code as off_code,
           (select c.mg_code from core."mgCodeRequestCode" c where c.request_id = q.id and c.mg_type = '06') as asked_code
      from core."mgCodeRequest" q
      join core."mgCodeRequestProperty" p on p.request_id = q.id
      join core."mgCodeRequestDivision" d on d.request_id = q.id
     where q.status = 1 and q.request_kind <> 'code' and d.arrival_state is distinct from 'live'
     order by q.id, d.division_id
  loop
    v_action := 'waiting'; v_code := null; v_note := null; v_property := null;
    v_key := plm.property_name_key(r.label);

    <<one>>
    begin
      if r.division_code is null then
        v_action := 'attention'; v_note := 'Property requests cover POP and Spruce only.';
        exit one;
      end if;
      if not exists (select 1 from dflow_prod."merchGroup" g
                      where g."mgTypeCode" = '05' and g."divisionCode_fk" = r.division_code
                        and g.mg_code = r.lic and g.is_active) then
        v_action := 'attention'; v_note := format('Licensor %s is off or missing in this division.', r.lic);
        exit one;
      end if;

      -- Another approved request that ColdLion's name alone cannot tell apart from this one.
      v_twin := exists (
        select 1 from core."mgCodeRequest" q
          join core."mgCodeRequestProperty" p on p.request_id = q.id
          join core."mgCodeRequestDivision" d on d.request_id = q.id
         where q.status = 1 and q.id <> r.request_id and p.licensor_code = r.lic
           and d.arrival_state is distinct from 'live'
           and d.division_id = case r.division_code when 'CW001' then 1 else 8 end
           and plm.property_name_key(p.site_property_name) = v_key
           and (p.submission_source, p.submission_property_id) is distinct from (r.src, r.sid));

      select count(*), min(k.mg_code), string_agg(k.mg_code, ', ' order by k.mg_code), min(k.mg_name)
        into v_n, v_code, v_codes, v_name
        from plm.licensed_property_codes() k
       where k.is_on and k.division_code = r.division_code and k.licensor_code = r.lic
         and (plm.property_name_key(k.mg_name) = v_key or k.mg_code = r.off_code);

      if v_n = 0 then
        v_code := null;
        -- Nothing under the licensor yet. Explain what did arrive since the request, but never link it.
        select count(*), min(k.mg_code), string_agg(k.mg_code, ', ' order by k.mg_code)
          into v_n, v_code, v_codes
          from plm.licensed_property_codes() k
         where not k.is_on and k.division_code = r.division_code and k.touched_at > r.created_time
           and (k.licensor_code is null or k.licensor_code = r.lic) and plm.property_name_key(k.mg_name) = v_key;
        if v_n > 1 or (v_n = 1 and v_twin) then
          v_action := 'attention'; v_code := null;
          v_note := format('More than one Property or request has this name (ColdLion codes: %s).', v_codes);
          exit one;
        elsif v_n = 1 then
          v_note := format('ColdLion has code %s; it is not shown under the licensor yet.', v_code);
          exit one;
        end if;

        select k.mg_code, k.licensor_code into v_owner
          from plm.licensed_property_codes() k
         where k.is_on and k.division_code = r.division_code and k.touched_at > r.created_time
           and k.licensor_code <> r.lic and plm.property_name_key(k.mg_name) = v_key
         order by k.mg_code limit 1;
        if found then
          v_action := 'attention'; v_code := v_owner.mg_code;
          v_note := format('ColdLion code %s has this name but is under licensor %s, not %s.',
                           v_owner.mg_code, v_owner.licensor_code, r.lic);
          exit one;
        end if;

        -- A new code with a shortened or misspelled name. A name that is itself another Property on the
        -- licensor's site is that Property, not a mistake.
        select k.mg_code, starts_with(v_key, k.key) as shortened into v_owner
          from (select c.*, plm.property_name_key(c.mg_name) as key from plm.licensed_property_codes() c) k
         where k.division_code = r.division_code and k.touched_at > r.created_time
           and (k.licensor_code = r.lic or (k.licensor_code is null and not k.is_on))
           and ((length(k.key) >= 3 and starts_with(v_key, k.key))
                or k.mg_code in (r.off_code, r.asked_code)
                or extensions.similarity(k.key, v_key) >= 0.6)
           and not exists (select 1 from plm.submission_property_choices(r.src) c
                            where plm.property_name_key(c.label) = k.key)
         order by starts_with(v_key, k.key) desc, k.mg_code limit 1;
        if found then
          v_action := 'attention'; v_code := v_owner.mg_code;
          v_note := format(case when v_owner.shortened
            then 'ColdLion shortened the name of code %s. It must match the licensor''s name exactly.'
            else 'ColdLion code %s has a different name. It must match the licensor''s name exactly.' end, v_owner.mg_code);
        end if;
        exit one;
      end if;

      if v_n > 1 then
        v_action := 'attention'; v_code := null;
        v_note := format('More than one ColdLion Property matches this request: %s.', v_codes);
        exit one;
      end if;
      if v_twin then
        v_action := 'attention'; v_note := 'Another approved request has the same name. Someone must say which one this code is.';
        exit one;
      end if;
      if plm.property_name_key(v_name) <> v_key then
        v_action := 'attention';
        v_note := format('Code %s is on, but its ColdLion name is not the licensor''s exact name.', v_code);
        exit one;
      end if;
      select g.rights_reason into v_reason from plm.submission_property_rights(r.src, r.sid) g where g.rights_status = 'blocked';
      if found then
        v_action := 'attention'; v_note := format('Not linked. %s.', v_reason);
        exit one;
      end if;
      select l.id into v_licensor from core.licensor l where l.code = r.lic;
      if not found then
        v_action := 'attention'; v_note := format('Licensor %s is not in Master Data.', r.lic);
        exit one;
      end if;

      -- Who holds this submission Property now, and who holds this code?
      select p.id, p.code, p.licensor_id into v_owner from core.property p
       where p.submission_source = r.src and p.submission_property_id = r.sid;
      if found and v_owner.code is not null and (v_owner.licensor_id, v_owner.code) is distinct from (v_licensor, v_code) then
        v_action := 'attention';
        v_note := format('The licensor''s Property is already linked to code %s.', v_owner.code);
        exit one;
      end if;
      select p.id, p.name, p.status::text as status, p.submission_source as src, p.submission_property_id as sid
        into v_coded from core.property p where p.licensor_id = v_licensor and p.code = v_code;
      if found and v_coded.src is not null and (v_coded.src, v_coded.sid) is distinct from (r.src, r.sid) then
        v_action := 'attention';
        v_note := format('Code %s is already linked to a different Property of the licensor.', v_code);
        exit one;
      end if;

      v_action := 'live';
      if v_name is distinct from r.label then
        v_note := 'The ColdLion name differs only in capitals, spacing or punctuation.';
      end if;

      -- The row made from the scrape before the Property had a code: by link first, then by source record.
      select p.id, p.name, p.licensor_id, p.submission_source is not null as linked into v_site_only
        from core.property p
       where p.code is null
         and ((p.submission_source = r.src and p.submission_property_id = r.sid)
              or (p.submission_source is null and p.id in (
                    select s.entity_id from core.taxonomy_source_ref s
                     where s.entity_schema = 'core' and s.entity_table = 'property'
                       and s.source_system = r.src and s.source_id = r.sid)))
       order by (p.submission_source is not null) desc, (p.licensor_id = v_licensor) desc, p.id limit 1;
      if v_site_only.id is not null and (v_coded.id is not null or v_site_only.licensor_id <> v_licensor) then
        v_note := concat_ws(' ', v_note, 'A separate row without a code was left in place.');
      end if;
      v_site := case r.src when 'disney_opa' then 'disney_opa' when 'warner_product_catalogue' then 'wb'
                           when 'nbcu_caf' then 'nbcu' when 'sega_submissions' then 'sega'
                           when 'paramount_trackerplus' then 'pmt_trackerplus' end;
      v_label := r.label;
      if r.src = 'nbcu_caf' then
        -- The NBCU choice list alters spacing and characters; the portal's own label is what a submission needs.
        select n.property_label into v_label from plm.nbcu_property n
         where n.property_source_id = r.sid order by n.source_captured_at desc nulls last, n.property_label limit 1;
        if v_label is null then
          v_note := concat_ws(' ', v_note, 'No submission path: the portal capture does not name this Property.');
        end if;
      end if;
      if not p_apply then exit one; end if;

      if v_coded.id is not null then
        v_property := v_coded.id;
      elsif v_site_only.id is not null and v_site_only.licensor_id = v_licensor then
        v_property := v_site_only.id;
        v_cols := case when v_site_only.name = v_name then array['code'] else array['name', 'code'] end;
        execute v_authorize using 'scrape_consolidation', v_code, v_actor, v_cols;
        update core.property p set code = v_code, name = v_name where p.id = v_property;
      else
        execute v_authorize using 'licensing_review_create', v_code, v_actor, array['licensor_id', 'name', 'code', 'status'];
        insert into core.property (licensor_id, name, code, status, metadata)
        values (v_licensor, v_name, v_code, 'potential',
                jsonb_build_object('property_request', jsonb_build_object('request_id', r.request_id, 'created_at', now())))
        returning id into v_property;
      end if;

      if v_site_only.linked and v_site_only.id <> v_property then
        update core.property p set submission_source = null, submission_property_id = null where p.id = v_site_only.id;
      end if;
      update core.property p set submission_source = r.src, submission_property_id = r.sid
       where p.id = v_property and p.submission_source is null;
      if (select p.status::text from core.property p where p.id = v_property) <> 'active' then
        execute v_authorize using 'coldlion_status', v_code, v_actor, array['status'];
        update core.property p set status = 'active' where p.id = v_property;
      end if;

      -- Same shape as 20261226013801: five sites have a path type, the others have none.
      if v_site is not null and v_label is not null
         and not exists (select 1 from core.property_site_path s where s.property_id = v_property and s.is_current) then
        insert into core.property_site_path
          (property_id, licensor_site, site_property_name, site_property_id, site_character_name, site_character_id,
           source_evidence, is_current)
        select v_property, v_site, v_label, case when v_site <> 'pmt_trackerplus' then r.sid end,
               case when c.n = 1 then c.cname end, case when c.n = 1 then c.cid end,
               format('property request %s; %s id %s', r.request_id, r.src, r.sid)
                 || case when c.n = 1 then ' | same-name character' else '' end, true
          from (select count(distinct pc.character_id) as n, min(pc.character_name) as cname, min(pc.character_id::text) as cid
                  from plm.opa_property_character pc
                 where r.src = 'disney_opa' and pc.licensed_property_id::text = r.sid
                   and lower(btrim(replace(pc.character_name, '`', ''''))) = lower(btrim(replace(v_label, '`', '''')))) c
        on conflict (property_id, licensor_site, site_property_name, coalesce(site_character_name, '')) do nothing;
      end if;
      update core."mgCodeRequestProperty" p set property_id = v_property
       where p.request_id = r.request_id and p.property_id is distinct from v_property;
    exception when others then
      -- One bad request must not stop the rest. Its writes are undone, it is shown, and the cause is logged.
      raise warning 'plm.fulfil_property_requests: request % division % failed: % (%)',
        r.request_id, r.division_code, sqlerrm, sqlstate;
      v_action := 'attention'; v_note := 'The database could not save the link. An administrator must look at it.';
    end one;

    if p_apply then
      update core."mgCodeRequestDivision" d
         set arrival_state = v_action, arrived_mg_code = v_code, arrival_note = v_note,
             arrived_at = case when v_action = 'live' then now() end
       where d.id = r.row_id
         and (d.arrival_state, d.arrived_mg_code, d.arrival_note) is distinct from (v_action, v_code, v_note);
    end if;
    request_id := r.request_id; division_code := r.division_code;
    action := v_action; mg_code := v_code; note := v_note;
    return next;
  end loop;
end
$fn$;
revoke all on function plm.fulfil_property_requests(boolean) from public, anon, authenticated, service_role;

-- 6. Grants, as on the existing request tables ---------------------------------------------------------

revoke all on table core."mgCodeRequestProperty" from public, anon, authenticated;
revoke all on table core.property_rights_exception from public, anon, authenticated;

do $grant$
begin
  if exists (select 1 from pg_roles where rolname = 'designflow_prod_backend_grants') then
    grant select, insert, update on table core."mgCodeRequestProperty" to designflow_prod_backend_grants;
    grant select on table core.property_rights_exception to designflow_prod_backend_grants;
    grant execute on function core.guard_open_property_request() to designflow_prod_backend_grants;
    grant execute on function api.requestable_submission_properties(text, text, int, text, text) to designflow_prod_backend_grants;
    grant execute on function api.off_licensor_properties(text) to designflow_prod_backend_grants;
  end if;
  if exists (select 1 from pg_roles where rolname = 'designflow_prod_data_sync_grants') then
    grant select on table core."mgCodeRequestProperty" to designflow_prod_data_sync_grants;
    grant execute on function plm.fulfil_property_requests(boolean) to designflow_prod_data_sync_grants;
  end if;
end
$grant$;

-- 7. Owner exceptions and the request already sent -----------------------------------------------------

insert into core.property_rights_exception
  (submission_source, submission_property_id, licensor_code, authority, reference, granted_at)
select 'disney_opa', v.id, 'DY', 'Albert Hazan, owner decision', 'popcre/designflow-backend#1601',
       timestamptz '2026-12-30 20:59:00+00'
  from (values ('1159097310'), ('1159097350'), ('1159097351')) v (id)
on conflict do nothing;

-- Requests 7, 8 and 9 were sent on the ordinary form. Each is taken over only where it is that same
-- request: licensor DY, one new Property whose typed name is the site's own label for its ID.
do $sent$
declare
  v record;
  v_label text;
begin
  for v in select * from (values (7, '1159097310'), (8, '1159097350'), (9, '1159097351')) t (request_id, sid) loop
    v_label := core.submission_property_label('disney_opa', v.sid);
    if v_label is null or not exists (
      select 1 from core."mgCodeRequest" q
        join core."mgCodeRequestCode" l on l.request_id = q.id and l.mg_type = '05' and l.mg_code = 'DY'
        join core."mgCodeRequestCode" p on p.request_id = q.id and p.mg_type = '06' and p.is_new
       where q.id = v.request_id and q.status in (1, 2)
         and plm.property_name_key(p.requested_text) = plm.property_name_key(v_label)) then
      raise notice 'request % is not the expected Property request here; nothing to take over', v.request_id;
      continue;
    end if;
    insert into core."mgCodeRequestProperty"
      (request_id, submission_source, submission_property_id, site_property_name, licensor_code, rights_status, rights_observed_at)
    select v.request_id, 'disney_opa', v.sid, v_label, 'DY', g.rights_status, g.rights_observed_at
      from plm.submission_property_rights('disney_opa', v.sid) g
    on conflict do nothing;
    update core."mgCodeRequest" set request_kind = 'property_add' where id = v.request_id;
    update core."mgCodeRequestDivision" set arrival_state = 'waiting' where request_id = v.request_id and arrival_state is null;
  end loop;
end
$sent$;

-- 8. Daily fallback, after coldlion-core-property-sync (15:30 UTC) -------------------------------------

do $cron$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'property-request-fulfilment';
    perform cron.schedule('property-request-fulfilment', '45 15 * * *',
      $job$ select * from plm.fulfil_property_requests(true); $job$);
  end if;
end
$cron$;

commit;
