-- Work issue #7544. Fix-forward for #7540 (u2giants/popdam3#1273): Depth transfer onto the
-- linked DesignFlow item.
--
-- BUG (proven on preview 2026-12-08 12:35 AM EST): dflow_prod."itemHeader".mod_user_fk is
-- varchar(20). The editor-name fallback 'PopDAM ' || <email> always exceeded it, so the
-- update raised 22001 and the whole call rolled back; nothing transferred.
--
-- FIX:
--   1. mod_user_fk gets at most 20 characters of the editor name; dflow_prod."AuditLog".username
--      (varchar(255)) keeps the full name.
--   2. Fallback editor name is short: 'PopDAM <email local part>', or 'PopDAM' without an email.
--   3. Each row runs in its own savepoint. An error on one row returns outcome 'failed' with the
--      message in the new trailing error_message column; that row's writes roll back and every
--      other row in the call still transfers. Existing columns and their order are unchanged.
--   4. Performance: dflow_prod."itemHeader" has only the PARTIAL unique index
--      itemheader_item_num_id_uq (item_num_id) WHERE nullif(btrim(item_num_id::text), '') IS NOT NULL.
--      Lookups that did not state that predicate fell back to a sequential scan per row
--      (get_style_tracker_item_depth: ~8 s for 1,000 rows in production). Every itemHeader
--      item-number lookup in both functions now carries the predicate verbatim, and the read
--      function's per-row count is dropped because nonblank item numbers are unique.
--      Read-only production EXPLAIN ANALYZE, 1,000 License.Style rows (2026-12-08): 65,704 ms
--      before, 80 ms after (index scan on itemheader_item_num_id_uq), same 915 rows.
-- The new result column changes the return type, so the function is dropped and recreated
-- with the same grants. All other behavior is unchanged from 20261225163500.

drop function public.transfer_style_tracker_staged_depth(uuid[]);

create function public.transfer_style_tracker_staged_depth(p_row_ids uuid[])
returns table (
  tracker_row_id uuid,
  outcome text,
  item_id_pk integer,
  item_number text,
  staged_depth text,
  designflow_depth text,
  error_message text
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
  v_user_name := coalesce(
    v_user_name,
    'PopDAM ' || nullif(split_part(v_email, '@', 1), ''),
    'PopDAM');

  foreach v_row_id in array (select array_agg(distinct x) from unnest(p_row_ids) x) loop
    tracker_row_id := v_row_id;
    item_id_pk := null; item_number := null; staged_depth := null; designflow_depth := null;
    error_message := null;

    <<row_work>>
    begin
      select t.staged_product_depth_id into v_staged_id
      from public.style_tracker_rows t where t.id = v_row_id
      for update of t;
      if v_staged_id is null then
        outcome := 'nothing_staged';
        exit row_work;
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
        exit row_work;
      end if;

      select count(*) into v_matches from dflow_prod."itemHeader" h
      where h.item_num_id = v_item_number
        and nullif(btrim(h.item_num_id::text), '') is not null;
      if v_matches <> 1 then
        outcome := case when v_matches = 0 then 'item_not_found' else 'item_ambiguous' end;
        exit row_work;
      end if;

      select h.item_id_pk, h.item_depth_size, to_jsonb(h)
        into v_item_pk, v_current, v_old
      from dflow_prod."itemHeader" h
      where h.item_num_id = v_item_number
        and nullif(btrim(h.item_num_id::text), '') is not null
      for update of h;
      item_id_pk := v_item_pk;
      designflow_depth := v_current;

      if lower(btrim(coalesce(v_current, ''))) = lower(btrim(v_label)) then
        update public.style_tracker_rows set staged_product_depth_id = null where id = v_row_id;
        outcome := 'already_set';
        exit row_work;
      end if;

      if v_current is not null and btrim(v_current) <> '' and btrim(v_current) !~ '^0*(\.0*)?$' then
        outcome := 'conflict';
        exit row_work;
      end if;

      update dflow_prod."itemHeader" h
      set item_depth_size = v_label, mod_user_fk = left(v_user_name, 20), mod_time_date = v_now
      where h.item_id_pk = v_item_pk
      returning to_jsonb(h) into v_new;

      insert into dflow_prod."AuditLog"
        ("oldValue", "newValue", username, "actionType", "actionDate", user_id_fk, "moduleName", ref_id_fk)
      values (v_old::text, v_new::text, left(v_user_name, 255), 'Update', v_now, v_user_id, 'itemHeader', v_item_pk);

      update public.style_tracker_rows set staged_product_depth_id = null where id = v_row_id;
      designflow_depth := v_label;
      outcome := 'transferred';
    exception when others then
      outcome := 'failed';
      error_message := sqlerrm;
    end;

    return next;
  end loop;
end;
$$;

comment on function public.transfer_style_tracker_staged_depth(uuid[]) is
  'u2giants/popdam3#1273: copies each row''s staged Product Depth label onto its linked DesignFlow item (dflow_prod."itemHeader".item_depth_size) with the same mod_user_fk (first 20 characters of the editor name)/mod_time_date stamp and AuditLog Update row (full editor name) a DesignFlow item save writes, then clears the staged choice. A different nonblank item Depth is a conflict and nothing changes. Each row runs in its own savepoint: an error returns outcome failed with error_message and never rolls back other rows. Admin-only (public.has_role admin). Retarget when DesignFlow moves itemHeader out of dflow_prod.';

revoke all on function public.transfer_style_tracker_staged_depth(uuid[]) from public, anon;
grant execute on function public.transfer_style_tracker_staged_depth(uuid[]) to authenticated, service_role;

-- Read side: same contract and signature; the item lookup now uses the partial unique index.
create or replace function public.get_style_tracker_item_depth(p_row_ids uuid[])
returns table (tracker_row_id uuid, item_id_pk integer, designflow_depth text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.style_tracker_row_id, h.item_id_pk, h.item_depth_size
  from plm.style_tracker_item_bridge b
  join plm.item i on i.id = b.plm_item_id
  join dflow_prod."itemHeader" h
    on h.item_num_id = i.item_number
   and nullif(btrim(h.item_num_id::text), '') is not null
  where b.style_tracker_row_id = any (coalesce(p_row_ids, '{}'::uuid[]))
    and auth.uid() is not null
    and cardinality(p_row_ids) <= 5000;
$$;

comment on function public.get_style_tracker_item_depth(uuid[]) is
  'u2giants/popdam3#1273: current DesignFlow item Depth text for linked Master Data rows (nonblank item number, unique by itemheader_item_num_id_uq). Signed-in read.';

revoke all on function public.get_style_tracker_item_depth(uuid[]) from public, anon;
grant execute on function public.get_style_tracker_item_depth(uuid[]) to authenticated, service_role;
