-- =====================================================================================
-- PopDAM: which design files a newer file has replaced ("Superseded").
-- Work issue popcre/shared-db#8696; app issue u2giants/popdam3#2748.
-- Rule: docs/business-rules/digital-assets-and-file-integrity.md, "Superseded design files".
-- derived-from: none
--
--   1. dam.asset_superseded: one row per labelled or corrected file. Not a column on
--      public.assets, because an update there fires triggers that rebuild search and tags.
--   2. public.get_superseded_labels: the labels for the files on screen (signed-in users).
--   3. public.set_superseded_correction: a person's correction (administrators).
--   4. public.list_computed_superseded, public.apply_superseded_changes: the daily check
--      of the PopDAM worker (service role).
-- A file shows the label when coalesce(correction, computed_reason is not null) is true.
-- A correction always wins, and the daily check can never change one.
--
-- HIDDEN UNTIL SWITCHED ON: the read function returns nothing unless the admin_config
-- setting SUPERSEDED_LABEL_ENABLED is exactly the JSON value true. This file does not set it.
--
-- Additive: no existing table, column, function or row changes.
--
-- ROLLBACK (forward fix): drop the four functions, then the table.
-- =====================================================================================
set lock_timeout = '5s';

create table dam.asset_superseded (
  asset_id uuid primary key references public.assets (id) on delete cascade,
  computed_reason text check (computed_reason in ('name', 'folder')),
  newer_asset_id uuid references public.assets (id) on delete set null,
  computed_at timestamptz,
  correction boolean,
  corrected_by uuid,
  corrected_at timestamptz,
  constraint asset_superseded_not_newer_than_itself check (newer_asset_id <> asset_id),
  constraint asset_superseded_computed_together check (
    (computed_reason is null) = (computed_at is null)
    and (computed_reason is not null or newer_asset_id is null)),
  constraint asset_superseded_correction_together check (
    (correction is null) = (corrected_by is null)
    and (correction is null) = (corrected_at is null)),
  constraint asset_superseded_not_empty check (computed_reason is not null or correction is not null)
);
create index asset_superseded_newer_asset_id_idx on dam.asset_superseded (newer_asset_id);

alter table dam.asset_superseded enable row level security;
revoke all on table dam.asset_superseded from public, anon, authenticated;

comment on table dam.asset_superseded is
  'PopDAM design files that a newer file has replaced, and corrections by a person. The label shows when coalesce(correction, computed_reason is not null) is true. Read and written only through functions in public.';
comment on column dam.asset_superseded.computed_reason is
  'Why the daily check labelled the file: name or folder. Null means only a correction is kept.';
comment on column dam.asset_superseded.correction is
  'A person''s decision, which always wins: true = superseded, false = not superseded, null = none.';

create function public.get_superseded_labels(p_asset_ids uuid[])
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
           s.newer_asset_id,
           s.correction is not null
      from dam.asset_superseded s
      join public.assets a on a.id = s.asset_id
     where s.asset_id = any (p_asset_ids)
       and not a.is_deleted;
end;
$function$;

create function public.set_superseded_correction(p_asset_id uuid, p_superseded boolean)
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

create function public.list_computed_superseded(p_after uuid, p_limit integer)
returns table (asset_id uuid, reason text, newer_asset_id uuid)
language sql
stable
security definer
set search_path to ''
as $function$
  select s.asset_id, s.computed_reason, s.newer_asset_id
    from dam.asset_superseded s
   where s.computed_reason is not null
     and (p_after is null or s.asset_id > p_after)
   order by s.asset_id
   limit greatest(1, least(coalesce(p_limit, 1000), 1000));
$function$;

create function public.apply_superseded_changes(p_set jsonb, p_clear uuid[])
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

  -- Files that no longer exist are ignored; a newer file that no longer exists leaves no link.
  insert into dam.asset_superseded as s (asset_id, computed_reason, newer_asset_id, computed_at)
  select a.id, x.reason, n.id, now()
    from jsonb_to_recordset(v_set) as x (asset_id uuid, reason text, newer_asset_id uuid)
    join public.assets a on a.id = x.asset_id
    left join public.assets n on n.id = x.newer_asset_id
   order by a.id
  on conflict (asset_id) do update
    set computed_reason = excluded.computed_reason,
        newer_asset_id = excluded.newer_asset_id,
        computed_at = excluded.computed_at;
  get diagnostics set_count = row_count;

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

comment on function public.get_superseded_labels(uuid[]) is
  'Superseded labels for at most 1000 PopDAM files. Returns nothing while the setting SUPERSEDED_LABEL_ENABLED is not exactly true.';
comment on function public.set_superseded_correction(uuid, boolean) is
  'An administrator''s correction of a Superseded label: true, false, or null to remove the correction.';
comment on function public.list_computed_superseded(uuid, integer) is
  'Computed Superseded labels in file id order, at most 1000 a call, for the PopDAM worker''s daily check (service role only).';
comment on function public.apply_superseded_changes(jsonb, uuid[]) is
  'Stores and clears computed Superseded labels, at most 500 changes a call; never touches a correction. For the PopDAM worker''s daily check (service role only).';

revoke all on function public.get_superseded_labels(uuid[]) from public, anon, authenticated;
revoke all on function public.set_superseded_correction(uuid, boolean) from public, anon, authenticated;
revoke all on function public.list_computed_superseded(uuid, integer) from public, anon, authenticated;
revoke all on function public.apply_superseded_changes(jsonb, uuid[]) from public, anon, authenticated;
grant execute on function public.get_superseded_labels(uuid[]) to authenticated;
grant execute on function public.set_superseded_correction(uuid, boolean) to authenticated;
grant execute on function public.list_computed_superseded(uuid, integer) to service_role;
grant execute on function public.apply_superseded_changes(jsonb, uuid[]) to service_role;

reset lock_timeout;
