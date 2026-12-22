-- Contract for migration 20261226013500 (popcre/designflow-frontend#836):
-- character lists and suggestions. Runs inside the usual rolled-back transaction.

do $contract$
declare
  v_prop uuid;
  v_lic uuid;
  v_prop2 uuid;
  v_hash text;
  v_n int;
  v_j jsonb;
  f text;
begin
  foreach f in array array['plm.property_character_pick', 'plm.style_character_suggestion'] loop
    if not (select relrowsecurity from pg_class where oid = f::regclass)
       or has_table_privilege('anon', f, 'select') or has_table_privilege('authenticated', f, 'select') then
      raise exception '% must be service_role only with RLS on', f;
    end if;
  end loop;
  foreach f in array array[
    'plm.property_character_candidates(uuid, boolean)', 'plm.style_characters_for_sku(text, uuid)',
    'plm.save_style_characters(text, uuid, jsonb, text)',
    'public.character_suggestion_queue(timestamptz, integer)', 'public.save_character_suggestion(jsonb)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      raise exception 'anon/authenticated must not execute %', f;
    end if;
    if not exists (select 1 from pg_proc where oid = f::regprocedure and prosecdef
                   and proconfig @> array['search_path=""']) then
      raise exception '% must be SECURITY DEFINER with an empty search_path', f;
    end if;
  end loop;

  -- Synthetic Master Data rows use the write guard's own one-write authorization.
  insert into plm.licensing_write_authorization
    (backend_pid, transaction_id, target_table, write_kind, plan_id, plan_hash, actor, protected_columns, expires_at)
  values
    (pg_backend_pid(), txid_current(), 'core.licensor', 'licensing_review_create', gen_random_uuid(), repeat('a', 64),
     'issue-7847 synthetic contract', array['name','code','status'], clock_timestamp() + interval '1 minute'),
    (pg_backend_pid(), txid_current(), 'core.property', 'licensing_review_create', gen_random_uuid(), repeat('b', 64),
     'issue-7847 synthetic contract', array['licensor_id','name','code','status'], clock_timestamp() + interval '1 minute');
  insert into core.licensor (name, code, status)
  values ('Contract test licensor 836', 'ZL836', 'active') returning id into v_lic;
  insert into core.property (licensor_id, name, code, status)
  values (v_lic, 'Contract test property 836', 'ZP836', 'potential') returning id into v_prop;

  -- No list at all is a gap, not an error.
  select count(*) into v_n from plm.property_character_candidates(v_prop);
  if v_n <> 0 then raise exception 'empty property returned % choices', v_n; end if;

  -- Single-brand licensor: its own list is offered, logos are not.
  insert into core.character (licensor_id, name, code, status)
  values (v_lic, 'Test Hero 836', 'ZC836A', 'active'), (v_lic, 'Test Hero 836 Logo', 'ZC836B', 'active');
  select count(*) into v_n from plm.property_character_candidates(v_prop);
  if v_n <> 1 then raise exception 'licensor list returned % choices, expected 1', v_n; end if;

  -- Approved picks replace every other list.
  insert into plm.property_character_pick (property_id, role, prompt_name, site_property_name, site_character_name, source, approved_by, approved_at)
  values (v_prop, 'character', 'Picked Hero', 'Contract test property 836', 'Picked Hero ( Test )', 'licensing_team', 'contract test', now());
  select count(*) into v_n from plm.property_character_candidates(v_prop) where prompt_name = 'Picked Hero';
  if v_n <> 1 or (select count(*) from plm.property_character_candidates(v_prop)) <> 1 then
    raise exception 'approved picks must replace other lists';
  end if;

  -- Model writes, person confirms, model can no longer change anything.
  v_j := jsonb_build_object('sku', 'test836mvzz01', 'property_id', v_prop, 'status', 'suggested', 'input_hash', 'a',
                            'picks', jsonb_build_array(jsonb_build_object('siteCharacterName', 'Picked Hero ( Test )')));
  if not public.save_character_suggestion(v_j) then raise exception 'first suggestion refused'; end if;
  if plm.style_characters_for_sku('TEST836MVZZ01', v_prop) ->> 'status' <> 'suggested' then
    raise exception 'suggestion not readable';
  end if;
  perform plm.save_style_characters('TEST836MVZZ01', v_prop, '[]'::jsonb, 'contract person');
  if public.save_character_suggestion(v_j || '{"status":"needs_review"}'::jsonb) then
    raise exception 'model overwrote a person';
  end if;
  v_j := plm.style_characters_for_sku('TEST836MVZZ01', v_prop);
  if v_j ->> 'status' <> 'confirmed' or v_j -> 'confirmed' <> '[]'::jsonb
     or jsonb_array_length(v_j -> 'suggested') <> 1 then
    raise exception 'confirmed answer or kept suggestion is wrong: %', v_j;
  end if;

  begin
    perform plm.save_style_characters('TEST836MVZZ01', v_prop, '[{"x":1}]'::jsonb, 'contract person');
    raise exception 'unnamed pick accepted';
  exception when invalid_parameter_value then null;
  end;

  -- Migration 20261226013600: a confirmed style with no property argument offers
  -- the confirmed property's choices.
  insert into plm.licensing_write_authorization
    (backend_pid, transaction_id, target_table, write_kind, plan_id, plan_hash, actor, protected_columns, expires_at)
  values
    (pg_backend_pid(), txid_current(), 'core.property', 'licensing_review_create', gen_random_uuid(), repeat('c', 64),
     'issue-7847 synthetic contract', array['licensor_id','name','code','status'], clock_timestamp() + interval '1 minute');
  insert into core.property (licensor_id, name, code, status)
  values (v_lic, 'Contract test property 837', 'ZP837', 'potential') returning id into v_prop2;
  perform plm.save_style_characters('TEST836MVZZ01', v_prop2, '[]'::jsonb, 'contract person');
  if plm.style_characters_for_sku('TEST836MVZZ01') @> '{"choices":[{"siteCharacterName":"Picked Hero ( Test )"}]}' then
    raise exception 'choices still come from the earlier property';
  end if;

  -- The queue leaves out confirmed styles and refreshes when a pick changes.
  insert into public.style_groups (sku, folder_path, is_licensed, property_id, primary_thumbnail_url)
  values ('TEST836MVZZ01', '/contract/836/1', true, v_prop, 'https://example.invalid/1.jpg'),
         ('TEST836MVZZ02', '/contract/836/2', true, v_prop, 'https://example.invalid/2.jpg');
  if exists (select 1 from public.character_suggestion_queue(now() - interval '1 day', 100) where sku = 'TEST836MVZZ01') then
    raise exception 'a confirmed style is still queued';
  end if;
  select input_hash into v_hash from public.character_suggestion_queue(now() - interval '1 day', 100) where sku = 'TEST836MVZZ02';
  if v_hash is null then raise exception 'a new licensed style is not queued'; end if;
  perform public.save_character_suggestion(jsonb_build_object(
    'sku', 'TEST836MVZZ02', 'property_id', v_prop, 'status', 'suggested', 'input_hash', v_hash));
  if exists (select 1 from public.character_suggestion_queue(now() - interval '1 day', 100) where sku = 'TEST836MVZZ02') then
    raise exception 'an up-to-date suggestion is queued again';
  end if;
  update plm.property_character_pick set prompt_name = 'Renamed Hero' where property_id = v_prop;
  if not exists (select 1 from public.character_suggestion_queue(now() - interval '1 day', 100) where sku = 'TEST836MVZZ02') then
    raise exception 'a changed character list did not refresh the suggestion';
  end if;

  -- Without a confirmed style guide a style gets exactly its property's list.
  if exists (
    (select * from plm.style_character_candidates('TEST836MVZZ02', v_prop, true)
     except all select * from plm.property_character_candidates(v_prop, true))
    union all
    (select * from plm.property_character_candidates(v_prop, true)
     except all select * from plm.style_character_candidates('TEST836MVZZ02', v_prop, true))
  ) or plm.style_guide_opa_property('TEST836MVZZ02') is not null then
    raise exception 'a style without a guide does not get its property''s list';
  end if;
  foreach f in array array['anon', 'authenticated'] loop
    if has_function_privilege(f, 'plm.style_character_candidates(text, uuid, boolean)', 'execute')
       or has_function_privilege(f, 'plm.style_guide_opa_property(text)', 'execute') then
      raise exception 'style guide functions must stay service-only';
    end if;
  end loop;

  -- Marvel lists also offer the portal's characters, with every approved pick kept.
  -- Uses real Marvel rows where the database has them; a fresh database has none to check.
  for v_prop in
    select k.property_id
    from plm.property_character_pick k
    join core.property p on p.id = k.property_id
    join core.licensor l on l.id = p.licensor_id and l.code = 'MV'
    where k.is_active and p.code in ('SP', 'AV')
      and exists (select 1 from core.property_character_associations a where a.property_id = p.id and a.is_current)
    group by k.property_id
  loop
    if not exists (select 1 from plm.property_character_candidates(v_prop) c where c.source = 'licensor_portal') then
      raise exception 'a Marvel list is missing the portal characters';
    end if;
    if (select count(*) from plm.property_character_candidates(v_prop) c where c.source <> 'licensor_portal')
       <> (select count(*) from plm.property_character_pick k where k.property_id = v_prop and k.is_active) then
      raise exception 'a Marvel list lost some approved picks';
    end if;
    if exists (select 1 from plm.property_character_candidates(v_prop) c
               where c.source = 'licensor_portal' and c.site_character_name ~* '\mlogo\M|do not use') then
      raise exception 'a Marvel list offers a logo or a retired entry';
    end if;
  end loop;
end
$contract$;
