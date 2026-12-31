-- =====================================================================================
-- PopDAM "Superseded" label: never link to a deleted newer file.
-- Work issue popcre/shared-db#8699 (review finding on #8698); app issue u2giants/popdam3#2748.
-- Rule: docs/business-rules/digital-assets-and-file-integrity.md, "Superseded design files".
-- derived-from: 20261230184649
--
-- Three functions are recreated from 20261230184649 with only these changes:
--   1. get_superseded_labels, apply_superseded_changes: a newer file marked deleted gives an
--      empty link. The older file keeps its label.
--   2. set_superseded_correction, apply_superseded_changes: lock the rows before clearing.
--      Before, removing a correction while the daily check cleared the same row could fail on
--      the rule asset_superseded_not_empty.
-- Signatures, grants, settings and stored rows do not change.
--
-- ROLLBACK (forward fix): recreate the three functions from 20261230184649.
-- =====================================================================================
set lock_timeout = '5s';

-- Refuse to run before 20261230184649. Otherwise the test rebuild, which starts from an empty
-- database, would create these functions first and that migration could then not be replayed.
do $guard$
begin
  if to_regclass('dam.asset_superseded') is null then
    raise exception '#8699: table dam.asset_superseded (20261230184649) is missing';
  end if;
end;
$guard$;

create or replace function public.get_superseded_labels(p_asset_ids uuid[])
returns table (asset_id uuid, superseded boolean, reason text, newer_asset_id uuid, corrected boolean)
language plpgsql
stable
security definer
set search_path to ''
as $function$
#variable_conflict use_column
begin
  -- An error, not a short answer: a result cut off at the limit would look complete.
  if cardinality(p_asset_ids) > 1000 then
    raise exception 'get_superseded_labels takes at most 1000 files' using errcode = '22023';
  end if;

  if not exists (select 1 from public.admin_config c
                  where c.key = 'SUPERSEDED_LABEL_ENABLED' and c.value = 'true'::jsonb) then
    return;
  end if;

  return query
    select s.asset_id,
           coalesce(s.correction, s.computed_reason is not null),
           s.computed_reason,
           n.id,
           s.correction is not null
      from dam.asset_superseded s
      join public.assets a on a.id = s.asset_id
      left join public.assets n on n.id = s.newer_asset_id and not n.is_deleted
     where s.asset_id = any (p_asset_ids)
       and not a.is_deleted;
end;
$function$;

create or replace function public.set_superseded_correction(p_asset_id uuid, p_superseded boolean)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or public.has_role(v_user, 'admin'::public.app_role) is not true then
    raise exception 'Only an administrator can correct a Superseded label' using errcode = '42501';
  end if;

  if p_superseded is null then
    -- Lock first, so the daily check cannot clear the same row between the two statements.
    perform 1 from dam.asset_superseded s where s.asset_id = p_asset_id for update;
    delete from dam.asset_superseded s
     where s.asset_id = p_asset_id and s.computed_reason is null;
    update dam.asset_superseded s
       set correction = null, corrected_by = null, corrected_at = null
     where s.asset_id = p_asset_id and s.correction is not null;
    return;
  end if;

  if not exists (select 1 from public.assets a where a.id = p_asset_id and not a.is_deleted) then
    raise exception 'This file is no longer in PopDAM' using errcode = 'P0002';
  end if;

  insert into dam.asset_superseded as s (asset_id, correction, corrected_by, corrected_at)
  values (p_asset_id, p_superseded, v_user, now())
  on conflict (asset_id) do update
    set correction = excluded.correction,
        corrected_by = excluded.corrected_by,
        corrected_at = excluded.corrected_at;
end;
$function$;

create or replace function public.apply_superseded_changes(p_set jsonb, p_clear uuid[])
returns table (set_count integer, cleared_count integer)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_set jsonb := coalesce(p_set, '[]'::jsonb);
  v_clear uuid[] := coalesce(p_clear, '{}'::uuid[]);
  v_deleted integer;
begin
  if jsonb_typeof(v_set) <> 'array' then
    raise exception 'apply_superseded_changes: p_set must be an array' using errcode = '22023';
  end if;
  if jsonb_array_length(v_set) + cardinality(v_clear) > 500 then
    raise exception 'apply_superseded_changes takes at most 500 changes' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(v_set) as x (asset_id uuid, reason text)
              where x.asset_id is null or x.reason is null or x.reason not in ('name', 'folder')) then
    raise exception 'apply_superseded_changes: every change needs a file id and the reason name or folder'
      using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(v_set) as x (asset_id uuid)
              where x.asset_id = any (v_clear)) then
    raise exception 'apply_superseded_changes: the same file is both set and cleared' using errcode = '22023';
  end if;

  -- Files that no longer exist are ignored; a newer file that is deleted or no longer exists
  -- leaves no link.
  insert into dam.asset_superseded as s (asset_id, computed_reason, newer_asset_id, computed_at)
  select a.id, x.reason, n.id, now()
    from jsonb_to_recordset(v_set) as x (asset_id uuid, reason text, newer_asset_id uuid)
    join public.assets a on a.id = x.asset_id
    left join public.assets n on n.id = x.newer_asset_id and not n.is_deleted
   order by a.id
  on conflict (asset_id) do update
    set computed_reason = excluded.computed_reason,
        newer_asset_id = excluded.newer_asset_id,
        computed_at = excluded.computed_at;
  get diagnostics set_count = row_count;

  -- Lock first, so a correction removed at the same moment cannot leave an empty row.
  perform 1 from dam.asset_superseded s
    where s.asset_id = any (v_clear) order by s.asset_id for update;
  delete from dam.asset_superseded s
   where s.asset_id = any (v_clear) and s.correction is null;
  get diagnostics v_deleted = row_count;
  update dam.asset_superseded s
     set computed_reason = null, newer_asset_id = null, computed_at = null
   where s.asset_id = any (v_clear) and s.computed_reason is not null;
  get diagnostics cleared_count = row_count;
  cleared_count := cleared_count + v_deleted;
  return next;
end;
$function$;

reset lock_timeout;
