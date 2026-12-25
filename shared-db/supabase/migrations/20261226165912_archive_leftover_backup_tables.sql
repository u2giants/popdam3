-- popcre/shared-db#8167
-- derived-from: none
-- Move eight leftover backup tables into archive, under names that say what they are.
-- They were made by hand, outside any migration, with no owner or expiry recorded.
--
--   * ep001_backup_20261124 (six tables): rows removed with old division EP001,
--     popcre/designflow-data-syncing#207, 2026-11-24.
--   * public._bak_subq_fix_20261203 and public._bak_functional_wall_20261204: product
--     category rows before two owner rulings, u2giants/popdam3#1729 and #1777.
--
-- Every one is the undo for a repair under 90 days old, so nothing is dropped except the
-- schema this empties (without cascade, so a table nobody expected stops the release).
-- Moving changes no row; the counts are compared before and after in this transaction.
--
-- The two public tables carried the default rights for the browser and service roles.
-- Those are removed. ai_readonly_reader gets SELECT on these eight tables by name, to
-- export them. It can already read every source table in full, and no column holds a
-- password or token.
--
-- Not touched: temp_status_watch stays (its third deletion condition is false), and
-- dflow_archive."AuditLog" is read by the live view dflow_prod."AuditLogHistory".
--
-- A database without these tables (a rebuild, preview, the sandbox) is left as it is.
-- Rollback: a new migration that moves each table back and restores its old name.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '1min';

do $before$
declare
  t record;
  v_rows bigint;
begin
  for t in select * from (values
    ('ep001_backup_20261124."dflow_prod__itemHeader"', 'ep001_item_header_20261124'),
    ('ep001_backup_20261124."dflow_prod__itemDetail"', 'ep001_item_detail_20261124'),
    ('ep001_backup_20261124."dflow_prod__item_prod_order_detail_associations__via_itemHeader"', 'ep001_item_order_links_20261124'),
    ('ep001_backup_20261124."dflow_prod__merchGroup"', 'ep001_merch_group_20261124'),
    ('ep001_backup_20261124."dflow_prod__merchGroupHeaders"', 'ep001_merch_group_headers_20261124'),
    ('ep001_backup_20261124."dflow_prod__SeasonCode"', 'ep001_season_code_20261124'),
    ('public._bak_subq_fix_20261203', 'product_category_before_ruling_20261203'),
    ('public._bak_functional_wall_20261204', 'product_category_before_ruling_20261204')
  ) as m(old_name, new_name) loop
    if to_regclass(t.old_name) is null then
      perform set_config('mig8167.' || t.new_name, 'absent', true);
      continue;
    end if;
    execute format('lock table %s in access exclusive mode', to_regclass(t.old_name));
    execute format('select count(*) from %s', to_regclass(t.old_name)) into v_rows;
    perform set_config('mig8167.' || t.new_name, v_rows::text, true);
  end loop;
end
$before$;

alter table if exists ep001_backup_20261124."dflow_prod__itemHeader" set schema archive;
alter table if exists archive."dflow_prod__itemHeader" rename to ep001_item_header_20261124;
alter table if exists ep001_backup_20261124."dflow_prod__itemDetail" set schema archive;
alter table if exists archive."dflow_prod__itemDetail" rename to ep001_item_detail_20261124;
alter table if exists ep001_backup_20261124."dflow_prod__item_prod_order_detail_associations__via_itemHeader" set schema archive;
alter table if exists archive."dflow_prod__item_prod_order_detail_associations__via_itemHeader" rename to ep001_item_order_links_20261124;
alter table if exists ep001_backup_20261124."dflow_prod__merchGroup" set schema archive;
alter table if exists archive."dflow_prod__merchGroup" rename to ep001_merch_group_20261124;
alter table if exists ep001_backup_20261124."dflow_prod__merchGroupHeaders" set schema archive;
alter table if exists archive."dflow_prod__merchGroupHeaders" rename to ep001_merch_group_headers_20261124;
alter table if exists ep001_backup_20261124."dflow_prod__SeasonCode" set schema archive;
alter table if exists archive."dflow_prod__SeasonCode" rename to ep001_season_code_20261124;
alter table if exists public._bak_subq_fix_20261203 set schema archive;
alter table if exists archive._bak_subq_fix_20261203 rename to product_category_before_ruling_20261203;
alter table if exists public._bak_functional_wall_20261204 set schema archive;
alter table if exists archive._bak_functional_wall_20261204 rename to product_category_before_ruling_20261204;

drop schema if exists ep001_backup_20261124 restrict;

do $after$
declare
  t record;
  v_rel regclass;
  v_before text;
  v_rows bigint;
begin
  for t in select * from (values
    ('ep001_item_header_20261124', 'BACKUP (#8167). Rows of dflow_prod."itemHeader" removed with division EP001 on 2026-11-24 (popcre/designflow-data-syncing#207). Undo source; formerly in schema ep001_backup_20261124. May be dropped from 2027-02-22, after a private export is confirmed.'),
    ('ep001_item_detail_20261124', 'BACKUP (#8167). Rows of dflow_prod."itemDetail" removed with division EP001 on 2026-11-24 (popcre/designflow-data-syncing#207). Undo source; formerly in schema ep001_backup_20261124. May be dropped from 2027-02-22, after a private export is confirmed.'),
    ('ep001_item_order_links_20261124', 'BACKUP (#8167). Rows of dflow_prod.item_prod_order_detail_associations removed with division EP001 on 2026-11-24 (popcre/designflow-data-syncing#207). Undo source; formerly in schema ep001_backup_20261124. May be dropped from 2027-02-22, after a private export is confirmed.'),
    ('ep001_merch_group_20261124', 'BACKUP (#8167). Rows of dflow_prod."merchGroup" removed with division EP001 on 2026-11-24 (popcre/designflow-data-syncing#207). Undo source; formerly in schema ep001_backup_20261124. May be dropped from 2027-02-22, after a private export is confirmed.'),
    ('ep001_merch_group_headers_20261124', 'BACKUP (#8167). Rows of dflow_prod."merchGroupHeaders" removed with division EP001 on 2026-11-24 (popcre/designflow-data-syncing#207). Undo source; formerly in schema ep001_backup_20261124. May be dropped from 2027-02-22, after a private export is confirmed.'),
    ('ep001_season_code_20261124', 'BACKUP (#8167). Rows of dflow_prod."SeasonCode" removed with division EP001 on 2026-11-24 (popcre/designflow-data-syncing#207). Undo source; formerly in schema ep001_backup_20261124. May be dropped from 2027-02-22, after a private export is confirmed.'),
    ('product_category_before_ruling_20261203', 'BACKUP (#8167). public.product_category_predictions rows before the owner category rulings of 2026-12-03 (u2giants/popdam3#1729 and follow-ups that day). An id can appear more than once: rows were added before each correction. Undo source; formerly public._bak_subq_fix_20261203. May be dropped from 2027-03-03, after a private export is confirmed.'),
    ('product_category_before_ruling_20261204', 'BACKUP (#8167). Rows before the functional-wall category ruling of 2026-12-04 (u2giants/popdam3#1777), as JSON: k = pred is public.product_category_predictions, k = sg is public.style_groups. Undo source; formerly public._bak_functional_wall_20261204. May be dropped from 2027-03-04, after a private export is confirmed.')
  ) as m(name, note) loop
    v_rel := to_regclass('archive.' || t.name);
    v_before := current_setting('mig8167.' || t.name);
    if v_before = 'absent' then
      continue;
    end if;
    if v_rel is null then
      raise exception '#8167: archive.% is missing after the move', t.name;
    end if;
    execute format('select count(*) from %s', v_rel) into v_rows;
    if v_rows <> v_before::bigint then
      raise exception '#8167: archive.% has % rows, expected %', t.name, v_rows, v_before;
    end if;
    raise notice '#8167: archive.% holds % rows, unchanged', t.name, v_rows;

    execute format('revoke all on table %s from public, anon, authenticated, service_role', v_rel);
    if exists (select 1 from pg_roles where rolname = 'ai_readonly_reader') then
      execute format('grant select on table %s to ai_readonly_reader', v_rel);
    end if;
    execute format('comment on table %s is %L', v_rel, t.note);
  end loop;
end
$after$;

commit;
