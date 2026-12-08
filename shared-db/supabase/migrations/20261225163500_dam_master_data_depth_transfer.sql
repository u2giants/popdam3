-- Work issue #7540. u2giants/popdam3#1273 step 4: carry a Master Data row's staged
-- Product Depth onto its linked DesignFlow item, in the shared database.
--
-- Owner decision (Albert Hazan, 2026-11-23): "Let staff choose Depth on both Licensed and
-- Generic rows and carry it over when linked." Owner direction (2026-12-07): both apps use
-- the same Supabase database, so write the linked item directly instead of through
-- DesignFlow's signed-in item API.
--
-- WHAT A DESIGNFLOW ITEM SAVE DOES FOR A DEPTH-ONLY CHANGE (designflow-item-master main,
-- services/item_detail.service.js ItemDetail.updateData + models/db/init-models.js hooks):
--   1. UPDATE itemHeader SET item_depth_size = <picker label>, mod_user_fk = <user name>,
--      mod_time_date = now (UTC, timestamp without time zone).
--   2. Sequelize afterUpdate hook -> AuditLog row: actionType 'Update', moduleName
--      'itemHeader', ref_id_fk = item_id_pk, newValue/oldValue = JSON of the whole row,
--      username = user name, user_id_fk = DesignFlow users.id, actionDate = now (UTC).
--   3. Description/HTS/product-type background refreshes run only for description or HTS
--      changes (or fill a blank display description); none depend on Depth. No cache layer.
-- This function reproduces 1 and 2 in the same transaction and nothing else.
--
-- LIVE TARGET: production DesignFlow writes dflow_prod."itemHeader" and dflow_prod."AuditLog"
-- (plm."itemHeader" is a stale mirror, last modified 2026-07-07). When DesignFlow's
-- multi-schema step moves itemHeader (docs/designflow-cloudsql-to-supabase-plan.md step 2),
-- this function must move with it.
--
-- ITEM RESOLUTION: plm.style_tracker_item_bridge.plm_item_id -> plm.item.item_number ->
-- dflow_prod."itemHeader".item_num_id, exactly one match (15,457/15,457 linked rows resolved
-- uniquely on 2026-12-07). Zero or several matches -> no write.
--
-- CONFLICT: the item keeps its Depth when it already holds a different nonblank value.
-- Blank means NULL, empty, or a numeric zero ("0", "0.00": 16,655 legacy zeros mean unset).
-- The staged choice is cleared only after the item write (or when the item already holds the
-- same label); every other outcome leaves the staged choice and the item untouched.

create function public.transfer_style_tracker_staged_depth(p_row_ids uuid[])
returns table (
  tracker_row_id uuid,
  outcome text,
  item_id_pk integer,
  item_number text,
  staged_depth text,
  designflow_depth text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row_id uuid;
  v_staged_id uuid;
  v_label text;
  v_item_number text;
  v_matches integer;
  v_item_pk integer;
  v_current text;
  v_old jsonb;
  v_new jsonb;
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_user_id integer;
  v_user_name text;
  v_now timestamp := (now() at time zone 'utc');
begin
  if not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'Only Master Data administrators can transfer Depth.' using errcode = '42501';
  end if;
  if p_row_ids is null or cardinality(p_row_ids) = 0 then
    return;
  end if;
  if cardinality(p_row_ids) > 500 then
    raise exception 'Transfer at most 500 rows at a time.' using errcode = '22023';
  end if;

  select u.id, nullif(btrim(u.name), '')
    into v_user_id, v_user_name
  from dflow_prod.users u
  where v_email <> '' and lower(btrim(u.email)) = v_email
  order by u.id
  limit 1;
  v_user_name := coalesce(v_user_name, 'PopDAM ' || nullif(v_email, ''), 'PopDAM Master Data');

  foreach v_row_id in array (select array_agg(distinct x) from unnest(p_row_ids) x) loop
    tracker_row_id := v_row_id;
    item_id_pk := null; item_number := null; staged_depth := null; designflow_depth := null;

    select t.staged_product_depth_id into v_staged_id
    from public.style_tracker_rows t where t.id = v_row_id
    for update of t;
    if v_staged_id is null then
      outcome := 'nothing_staged';
      return next; continue;
    end if;

    select d.label into v_label from core.product_depth d where d.id = v_staged_id;
    staged_depth := v_label;

    select i.item_number into v_item_number
    from plm.style_tracker_item_bridge b
    join plm.item i on i.id = b.plm_item_id
    where b.style_tracker_row_id = v_row_id;
    item_number := v_item_number;
    if v_item_number is null or btrim(v_item_number) = '' then
      outcome := 'not_linked';
      return next; continue;
    end if;

    select count(*) into v_matches from dflow_prod."itemHeader" h where h.item_num_id = v_item_number;
    if v_matches <> 1 then
      outcome := case when v_matches = 0 then 'item_not_found' else 'item_ambiguous' end;
      return next; continue;
    end if;

    select h.item_id_pk, h.item_depth_size, to_jsonb(h)
      into v_item_pk, v_current, v_old
    from dflow_prod."itemHeader" h
    where h.item_num_id = v_item_number
    for update of h;
    item_id_pk := v_item_pk;
    designflow_depth := v_current;

    if lower(btrim(coalesce(v_current, ''))) = lower(btrim(v_label)) then
      update public.style_tracker_rows set staged_product_depth_id = null where id = v_row_id;
      outcome := 'already_set';
      return next; continue;
    end if;

    if v_current is not null and btrim(v_current) <> '' and btrim(v_current) !~ '^0*(\.0*)?$' then
      outcome := 'conflict';
      return next; continue;
    end if;

    update dflow_prod."itemHeader" h
    set item_depth_size = v_label, mod_user_fk = v_user_name, mod_time_date = v_now
    where h.item_id_pk = v_item_pk
    returning to_jsonb(h) into v_new;

    insert into dflow_prod."AuditLog"
      ("oldValue", "newValue", username, "actionType", "actionDate", user_id_fk, "moduleName", ref_id_fk)
    values (v_old::text, v_new::text, v_user_name, 'Update', v_now, v_user_id, 'itemHeader', v_item_pk);

    update public.style_tracker_rows set staged_product_depth_id = null where id = v_row_id;
    designflow_depth := v_label;
    outcome := 'transferred';
    return next;
  end loop;
end;
$$;

comment on function public.transfer_style_tracker_staged_depth(uuid[]) is
  'u2giants/popdam3#1273: copies each row''s staged Product Depth label onto its linked DesignFlow item (dflow_prod."itemHeader".item_depth_size) with the same mod_user_fk/mod_time_date stamp and AuditLog Update row a DesignFlow item save writes, then clears the staged choice. A different nonblank item Depth is a conflict and nothing changes. Admin-only (public.has_role admin). Retarget when DesignFlow moves itemHeader out of dflow_prod.';

revoke all on function public.transfer_style_tracker_staged_depth(uuid[]) from public, anon;
grant execute on function public.transfer_style_tracker_staged_depth(uuid[]) to authenticated, service_role;

-- Read side for the Master Data Depth column: the linked DesignFlow item's current Depth text,
-- so a row whose staged choice was transferred (and cleared) still shows its Depth.
create function public.get_style_tracker_item_depth(p_row_ids uuid[])
returns table (tracker_row_id uuid, item_id_pk integer, designflow_depth text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.style_tracker_row_id, h.item_id_pk, h.item_depth_size
  from plm.style_tracker_item_bridge b
  join plm.item i on i.id = b.plm_item_id
  join dflow_prod."itemHeader" h on h.item_num_id = i.item_number
  where b.style_tracker_row_id = any (coalesce(p_row_ids, '{}'::uuid[]))
    and auth.uid() is not null
    and cardinality(p_row_ids) <= 5000
    and (select count(*) from dflow_prod."itemHeader" h2 where h2.item_num_id = i.item_number) = 1;
$$;

comment on function public.get_style_tracker_item_depth(uuid[]) is
  'u2giants/popdam3#1273: current DesignFlow item Depth text for linked Master Data rows (unique item-number match only). Signed-in read.';

revoke all on function public.get_style_tracker_item_depth(uuid[]) from public, anon;
grant execute on function public.get_style_tracker_item_depth(uuid[]) to authenticated, service_role;
