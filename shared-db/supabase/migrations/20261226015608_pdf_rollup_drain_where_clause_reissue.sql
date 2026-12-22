-- Work issue popcre/shared-db#7954 (version 20261226015608).
-- Reissue of 20261226015508 with identical executable SQL: that header named a base that exists only
-- on the DesignFlow sandbox, so the preview guard refused it before any write (run 51019417085).
-- derived-from: 20261002222102
-- The nightly PopDAM style-group rebuild failed with "DELETE requires a WHERE clause"
-- whenever a batch moved an asset that has extracted PDF data. Only the drain
-- statement changes; it removes the same rows as before.
-- Rollback: re-run this function's body from 20261002222102.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function dam.rollup_moved_pdf_rich_extraction_groups()
returns trigger
language plpgsql
security definer
set search_path = public, dam, pg_temp
as $$
declare
  v_gids uuid[];
  v_gid uuid;
begin
  if pg_catalog.to_regclass('pg_temp.pdf_rich_extraction_moved_groups') is null then
    return null;
  end if;

  with drained as (
    -- API sessions load safeupdate, which refuses a DELETE without a WHERE.
    -- The column is the primary key, so this still drains every row.
    delete from pg_temp.pdf_rich_extraction_moved_groups
    where style_group_id is not null
    returning style_group_id
  )
  select array_agg(distinct style_group_id) into v_gids from drained
  where style_group_id is not null;

  foreach v_gid in array coalesce(v_gids, '{}'::uuid[]) loop
    perform public.refresh_style_group_rich_metadata(v_gid);
    perform public.refresh_dam_search_style_group_document(v_gid);
  end loop;

  return null;
end;
$$;

commit;
