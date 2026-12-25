-- derived-from: none
-- u2giants/popdam3#2293. A cover a person chose with "Set as cover" was replaced by the
-- automatic order, at the latest by the next nightly rebuild, because nothing recorded
-- that a person had chosen it.
--   1. style_groups.chosen_cover_asset_id holds the person's choice.
--   2. set_style_group_cover records it with the cover.
--   3. refresh_style_group_primaries, the shared picker, takes that file first while it is
--      in the group and not deleted. Otherwise the order is unchanged: primary_sort_tier,
--      then created_at.
-- A choice whose file is outside the group or marked deleted is ignored, not erased: a full
-- rebuild takes every file out of its group and puts it back.
-- Both bodies are the live ones (pre-adoption baseline, re-read December 24, 2026) with
-- only those edits. Signatures, settings and grants are unchanged. Applying this changes
-- no cover, because every new value is null.
-- Rollback: a forward migration restoring the two prior bodies, then dropping the column.

set local lock_timeout = '5s';
set local statement_timeout = '2min';

alter table public.style_groups
  add column if not exists chosen_cover_asset_id uuid
    constraint style_groups_chosen_cover_asset_id_fkey
    references public.assets(id) on delete set null;

comment on column public.style_groups.chosen_cover_asset_id is
  'File a person chose with "Set as cover". It stays the cover while it is in this group and not deleted; null when the automatic order decides.';

create index if not exists idx_style_groups_chosen_cover_asset_id
  on public.style_groups (chosen_cover_asset_id)
  where chosen_cover_asset_id is not null;

create or replace function public.refresh_style_group_primaries(p_group_ids uuid[])
 returns integer
 language sql
 security definer
 set search_path to 'public'
 set statement_timeout to '30s'
 set lock_timeout to '0'
as $function$
  WITH picked AS (
    SELECT DISTINCT ON (sg.id)
      sg.id AS style_group_id,
      a.id AS primary_asset_id,
      a.asset_type::text AS primary_asset_type,
      a.thumbnail_url AS primary_thumbnail_url,
      a.thumbnail_error AS primary_thumbnail_error
    FROM public.style_groups sg
    LEFT JOIN public.assets a
      ON a.style_group_id = sg.id AND a.is_deleted = false
    WHERE sg.id = ANY(p_group_ids)
    ORDER BY sg.id, (a.id IS NOT DISTINCT FROM sg.chosen_cover_asset_id) DESC,
      a.primary_sort_tier ASC, a.created_at ASC
  ),
  upd AS (
    UPDATE public.style_groups sg SET
      primary_asset_id = picked.primary_asset_id,
      primary_asset_type = picked.primary_asset_type,
      primary_thumbnail_url = picked.primary_thumbnail_url,
      primary_thumbnail_error = picked.primary_thumbnail_error,
      updated_at = now()
    FROM picked WHERE sg.id = picked.style_group_id
    RETURNING 1
  )
  SELECT COUNT(*)::integer FROM upd;
$function$;

create or replace function public.set_style_group_cover(p_group_id uuid, p_asset_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE
  v_asset assets%ROWTYPE;
BEGIN
  -- Must be authenticated
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Fetch the asset and verify it belongs to this style group
  SELECT * INTO v_asset FROM public.assets WHERE id = p_asset_id AND is_deleted = false;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Asset not found';
  END IF;
  IF v_asset.style_group_id IS DISTINCT FROM p_group_id THEN
    RAISE EXCEPTION 'Asset does not belong to this style group';
  END IF;

  -- Update only the cover columns
  UPDATE public.style_groups
  SET
    chosen_cover_asset_id   = p_asset_id,
    primary_asset_id        = p_asset_id,
    primary_asset_type      = v_asset.asset_type,
    primary_thumbnail_url   = v_asset.thumbnail_url,
    primary_thumbnail_error = v_asset.thumbnail_error,
    updated_at              = now()
  WHERE id = p_group_id;
END;
$function$;
