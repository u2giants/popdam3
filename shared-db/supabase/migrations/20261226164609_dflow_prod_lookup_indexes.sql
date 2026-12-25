-- Five DesignFlow lookups read a whole table on every call (popcre/shared-db#8157, claim #8242).
-- derived-from: none
--
-- Production readings, December 24, 2026 (statistics since December 14). Planner cost without
-- and with each index, from hypothetical indexes on production and the exact service queries:
--   user_notification  unread count 26 ms x 27,242 calls    3,032 -> 225; newest 20: 3,170 -> 6
--   itemAttachment     one item's files, 7-15 ms              982 -> 4
--   licensingStatus    tracking grid, 825 ms x 643 calls   13,022 -> 131 (755 without "id desc")
--   merchGroup         type + division + code, 1.6 ms         192 -> 2
--   itemDetail         item_detail_upc view, 86 ms x 833    3,289 -> 2
--
-- merchGroup leads with type, then division, because the list reads filter on those two alone.
--
-- The migration runner is transactional, so CONCURRENTLY is not available. The largest table is
-- 21 MB, so each build is brief, and lock_timeout refuses to queue behind writers.
--
-- No column, row, grant or meaning changes. Rollback: drop these five indexes.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

do $guard$
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#8157: schema dflow_prod is missing; this is the production half only'
      using errcode = 'feature_not_supported';
  end if;
end
$guard$;

create index if not exists user_notification_unread_user_created_idx
  on dflow_prod.user_notification (user_id_fk, created_date desc, id desc)
  where unread = true;

create index if not exists "itemAttachment_item_num_id_fk_idx"
  on dflow_prod."itemAttachment" (item_num_id_fk);

create index if not exists "licensingStatus_itemheader_id_fk_id_idx"
  on dflow_prod."licensingStatus" (itemheader_id_fk, id desc);

create index if not exists "merchGroup_type_division_code_idx"
  on dflow_prod."merchGroup" ("mgTypeCode", "divisionCode_fk", mg_code);

-- Production's item identity columns on "itemDetail" are in no migration, so a database rebuilt
-- from this repository has no such lookup to index.
do $item_detail$
begin
  if (select count(*) from information_schema.columns
       where table_schema = 'dflow_prod' and table_name = 'itemDetail'
         and column_name in ('item_num_id', 'compan_code_fk', 'div_code_fk')) = 3 then
    create index if not exists "itemDetail_item_num_company_division_idx"
      on dflow_prod."itemDetail" (item_num_id, compan_code_fk, div_code_fk);
  else
    raise notice '#8157: dflow_prod."itemDetail" has no item identity columns here; index not built';
  end if;
end
$item_detail$;

commit;
