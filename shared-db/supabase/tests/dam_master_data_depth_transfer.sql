-- Contract for public.transfer_style_tracker_staged_depth and
-- public.get_style_tracker_item_depth (issue #7540, u2giants/popdam3#1273).
-- Everything is rollback-contained; the two signed-in users come from the CI fixture seed.
begin;

do $test$
declare
  admin_user uuid := '00000000-7541-4000-8000-000000000001';
  plain_user uuid := '00000000-7541-4000-8000-000000000002';
  depth_id uuid := gen_random_uuid();
  depth_label text := 'ZZ Depth transfer test 3"';
  df_user_id integer;
  rows_by_case jsonb := '{}'::jsonb;
  items_by_case jsonb := '{}'::jsonb;
  case_name text;
  v_row uuid;
  v_plm_item uuid;
  v_item integer;
  r record;
  audit record;
  results jsonb;
  outcome_row jsonb;
  n integer;
begin
  insert into core.product_depth (id, code, label, status)
  values (depth_id, depth_id::text, depth_label, 'active');

  insert into public.user_roles (user_id, role)
  select admin_user, 'admin'::public.app_role
  where not exists (select 1 from public.user_roles where user_id = admin_user and role = 'admin');
  delete from public.user_roles where user_id = plain_user and role = 'admin';

  insert into dflow_prod.users (id, name, email)
  overriding system value
  values ((select coalesce(max(id), 0) + 1000 from dflow_prod.users), ' ZZ Depth Tester ',
          ' ZZ-Depth-Admin@Fixture.invalid ')
  returning id into df_user_id;

  -- One tracker row per case, each with the same staged Depth. Every case except
  -- 'unlinked' is linked to its own DesignFlow item through the bridge.
  for r in
    select * from (values
      ('blank', null::text, 'licensed'),
      ('zero', '0.00', 'generic'),
      ('same', ' zz depth transfer test 3" ', 'licensed'),
      ('conflict', '5"', 'generic'),
      ('unlinked', null, 'licensed')) c(name, depth, kind)
  loop
    case_name := r.name;
    insert into public.style_tracker_rows (source_sheet, tracker_type, staged_product_depth_id)
    values ('Depth transfer test', r.kind, depth_id) returning id into v_row;
    rows_by_case := rows_by_case || jsonb_build_object(case_name, v_row);
    continue when case_name = 'unlinked';

    insert into dflow_prod."itemHeader" (item_num_id, item_depth_size, mod_user_fk)
    values ('ZZDEPTH-' || upper(case_name), r.depth, 'Original Editor')
    returning item_id_pk into v_item;
    items_by_case := items_by_case || jsonb_build_object(case_name, v_item);

    insert into plm.item (item_number) values ('ZZDEPTH-' || upper(case_name)) returning id into v_plm_item;
    insert into plm.style_tracker_item_bridge
      (style_tracker_row_id, source_workbook_id, source_sheet, tracker_type, plm_item_id)
    values (v_row, 'depth-transfer-test', 'Depth transfer test', r.kind, v_plm_item);
  end loop;

  -- A signed-in user without the admin role is refused.
  perform set_config('request.jwt.claim.sub', plain_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', plain_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.transfer_style_tracker_staged_depth(array[(rows_by_case ->> 'blank')::uuid]);
    raise exception 'A non-admin user was allowed to transfer Depth.';
  exception when insufficient_privilege then
    null;
  end;
  execute 'reset role';

  -- The admin transfers every case in one call.
  perform set_config('request.jwt.claim.sub', admin_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', admin_user, 'role', 'authenticated', 'email', 'zz-depth-admin@fixture.invalid')::text, true);
  execute 'set local role authenticated';
  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into results
  from public.transfer_style_tracker_staged_depth(array(
    select (value #>> '{}')::uuid from jsonb_each(rows_by_case))) t;
  execute 'reset role';

  for r in
    select * from (values
      ('blank', 'transferred'), ('zero', 'transferred'), ('same', 'already_set'),
      ('conflict', 'conflict'), ('unlinked', 'not_linked')) c(name, expected)
  loop
    select e into outcome_row from jsonb_array_elements(results) e
    where e ->> 'tracker_row_id' = rows_by_case ->> r.name;
    if outcome_row ->> 'outcome' is distinct from r.expected then
      raise exception 'Case %: expected outcome %, got %.', r.name, r.expected, outcome_row ->> 'outcome';
    end if;
    if outcome_row ->> 'staged_depth' is distinct from depth_label then
      raise exception 'Case %: staged Depth label not reported.', r.name;
    end if;
  end loop;
  if jsonb_array_length(results) <> 5 then
    raise exception 'Expected 5 result rows, got %.', jsonb_array_length(results);
  end if;

  -- Transferred items carry the label and the DesignFlow save stamp; staged choice cleared.
  foreach case_name in array array['blank', 'zero'] loop
    v_item := (items_by_case ->> case_name)::integer;
    if not exists (
      select 1 from dflow_prod."itemHeader" h
      where h.item_id_pk = v_item and h.item_depth_size = depth_label
        and h.mod_user_fk = 'ZZ Depth Tester'
        and h.mod_time_date between (now() at time zone 'utc') - interval '1 minute' and (now() at time zone 'utc')
    ) then
      raise exception 'Case %: the item Depth or its edit stamp was not written.', case_name;
    end if;
    if (select staged_product_depth_id from public.style_tracker_rows where id = (rows_by_case ->> case_name)::uuid) is not null then
      raise exception 'Case %: the staged Depth was not cleared after transfer.', case_name;
    end if;

    select count(*) into n from dflow_prod."AuditLog" a where a.ref_id_fk = v_item and a."moduleName" = 'itemHeader';
    if n <> 1 then raise exception 'Case %: expected one AuditLog row, got %.', case_name, n; end if;
    select * into audit from dflow_prod."AuditLog" a where a.ref_id_fk = v_item and a."moduleName" = 'itemHeader';
    if audit."actionType" is distinct from 'Update'
      or audit.username is distinct from 'ZZ Depth Tester'
      or audit.user_id_fk is distinct from df_user_id
      or audit."actionDate" is null
      or (audit."newValue"::jsonb ->> 'item_depth_size') is distinct from depth_label
      or (audit."newValue"::jsonb ->> 'item_id_pk')::integer is distinct from v_item
      or (audit."oldValue"::jsonb ->> 'item_depth_size') is not distinct from depth_label
      or (audit."oldValue"::jsonb ->> 'mod_user_fk') is distinct from 'Original Editor' then
      raise exception 'Case %: the AuditLog row does not match a DesignFlow item save.', case_name;
    end if;
  end loop;

  -- Same label: staged cleared, item untouched, no audit row.
  v_item := (items_by_case ->> 'same')::integer;
  if (select staged_product_depth_id from public.style_tracker_rows where id = (rows_by_case ->> 'same')::uuid) is not null
    or not exists (select 1 from dflow_prod."itemHeader" h where h.item_id_pk = v_item
                   and h.item_depth_size = ' zz depth transfer test 3" ' and h.mod_user_fk = 'Original Editor')
    or exists (select 1 from dflow_prod."AuditLog" a where a.ref_id_fk = v_item and a."moduleName" = 'itemHeader') then
    raise exception 'already_set must clear only the staged Depth.';
  end if;

  -- Conflict and unlinked: staged choice and item untouched.
  v_item := (items_by_case ->> 'conflict')::integer;
  if (select staged_product_depth_id from public.style_tracker_rows where id = (rows_by_case ->> 'conflict')::uuid) is distinct from depth_id
    or not exists (select 1 from dflow_prod."itemHeader" h where h.item_id_pk = v_item
                   and h.item_depth_size = '5"' and h.mod_user_fk = 'Original Editor')
    or exists (select 1 from dflow_prod."AuditLog" a where a.ref_id_fk = v_item and a."moduleName" = 'itemHeader') then
    raise exception 'A conflict changed the item or the staged Depth.';
  end if;
  if (select staged_product_depth_id from public.style_tracker_rows where id = (rows_by_case ->> 'unlinked')::uuid) is distinct from depth_id then
    raise exception 'An unlinked row lost its staged Depth.';
  end if;

  -- Read side: a signed-in user sees each linked item's current Depth.
  perform set_config('request.jwt.claim.sub', plain_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', plain_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into results
  from public.get_style_tracker_item_depth(array(
    select (value #>> '{}')::uuid from jsonb_each(rows_by_case))) t;
  execute 'reset role';
  if jsonb_array_length(results) <> 4 then
    raise exception 'Expected 4 linked Depth reads, got %.', jsonb_array_length(results);
  end if;
  if not results @> jsonb_build_array(jsonb_build_object(
       'tracker_row_id', rows_by_case -> 'blank', 'item_id_pk', items_by_case -> 'blank', 'designflow_depth', depth_label))
    or not results @> jsonb_build_array(jsonb_build_object(
       'tracker_row_id', rows_by_case -> 'conflict', 'designflow_depth', '5"')) then
    raise exception 'The Depth read returned the wrong item Depth.';
  end if;

  if not has_function_privilege('authenticated', 'public.transfer_style_tracker_staged_depth(uuid[])', 'EXECUTE')
    or has_function_privilege('anon', 'public.transfer_style_tracker_staged_depth(uuid[])', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.get_style_tracker_item_depth(uuid[])', 'EXECUTE')
    or has_function_privilege('anon', 'public.get_style_tracker_item_depth(uuid[])', 'EXECUTE') then
    raise exception 'The Depth transfer functions have unexpected permissions.';
  end if;
end;
$test$;

rollback;
