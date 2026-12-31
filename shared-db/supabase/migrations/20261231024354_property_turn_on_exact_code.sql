-- derived-from: 20261231013926
-- Claim popcre/shared-db#8771. Work issue popcre/designflow-backend#1601. Finding popcre/shared-db#8770.
-- A turn-on Property request is completed only by the code it asked for. Another code that is on with the
-- same name becomes 'attention'. The rest of the function is unchanged. No turn-on request exists yet.
--
-- Rollback: restore the function from 20261231013926. Grants are kept by create or replace.

begin;
set local lock_timeout = '5s';

-- This only corrects an existing function; it must never be the one that creates it.
do $base$
begin
  if to_regprocedure('plm.fulfil_property_requests(boolean)') is null then
    raise exception 'popcre/designflow-backend#1601: apply 20261231013926 first';
  end if;
end $base$;

create or replace function plm.fulfil_property_requests(p_apply boolean default false)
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
         and case when r.off_code is null then plm.property_name_key(k.mg_name) = v_key else k.mg_code = r.off_code end;

      if v_n = 0 then
        v_code := null;
        -- A turn-on request is for one code. Another code with that name is shown, never linked.
        select min(k.mg_code) into v_code from plm.licensed_property_codes() k
         where r.off_code is not null and k.is_on and k.division_code = r.division_code and k.licensor_code = r.lic
           and plm.property_name_key(k.mg_name) = v_key;
        if v_code is not null then
          v_action := 'attention'; v_note := format('ColdLion code %s has this name and is on, but the request is for code %s.', v_code, r.off_code);
          exit one;
        end if;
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

commit;
