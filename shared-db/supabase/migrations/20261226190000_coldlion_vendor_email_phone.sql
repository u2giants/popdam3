-- #4253: Add email and phone_no to coldlion.vendor (popcre/designflow-data-syncing#356, step 3b.1).
-- derived-from: none
--
-- Owner ruling, Albert Hazan, 2026-12-24 (withdrawn §6.19, popcre/shared-db#8192):
-- "i never made that rule. get rid of it. The quality-control pages should still show
-- factory phone numbers and emails."
-- Owner approval, Albert Hazan, 2026-12-25: "the retirement is approved" (staged
-- retirement of DesignFlow's old factory list).
--
-- Only email and phoneNo move from declined to wanted on /vendors. All other declined
-- /vendors fields stay declined. No contact values appear in this public repository.
-- Rollback: a forward migration dropping email and phone_no after removing them from
-- tools/coldlion-landing/lib/master-specs.mjs.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $pre$
begin
  if to_regclass('coldlion.vendor') is null then
    raise exception '#4253: coldlion.vendor (20260825023430) is required before this migration';
  end if;
end
$pre$;

alter table coldlion.vendor
  add column if not exists email text,
  add column if not exists phone_no text;

comment on column coldlion.vendor.email is
  'ColdLion /vendors email (owner ruling 2026-12-24, withdrawn §6.19, #8192; designflow-data-syncing#356). Non-blank stored values are preserved when ColdLion sends a blank.';
comment on column coldlion.vendor.phone_no is
  'ColdLion /vendors phoneNo (owner ruling 2026-12-24, withdrawn §6.19, #8192; designflow-data-syncing#356). Non-blank stored values are preserved when ColdLion sends a blank.';

-- Backfill stale rows (vendors no longer returned in the latest ColdLion /vendors
-- snapshot) inside the database from coldlion.change_log raw JSON, never with literal
-- values. Active rows seen in the latest snapshot stay null here so the next
-- sync-masters.mjs run proves live population from ColdLion /vendors.
do $backfill_stale$
declare
  v_latest timestamptz;
begin
  select max(last_seen_at) into v_latest from coldlion.vendor;
  if v_latest is null then
    return;
  end if;

  with latest_raw as (
    select distinct on (natural_key->>'company_code', natural_key->>'vendor_code')
      natural_key->>'company_code' as company_code,
      natural_key->>'vendor_code' as vendor_code,
      nullif(btrim(new_raw->>'email'), '') as email,
      nullif(btrim(new_raw->>'phoneNo'), '') as phone_no
    from coldlion.change_log
    where table_name = 'vendor'
    order by natural_key->>'company_code', natural_key->>'vendor_code', changed_at desc
  )
  update coldlion.vendor v
     set email = coalesce(v.email, lr.email),
         phone_no = coalesce(v.phone_no, lr.phone_no)
    from latest_raw lr
   where v.company_code = lr.company_code
     and v.vendor_code = lr.vendor_code
     and v.last_seen_at < v_latest - interval '1 hour'
     and (v.email is null or v.phone_no is null);
end
$backfill_stale$;
