-- popcre/shared-db#8412, part 2
-- derived-from: none
-- Remove the temporary status watch of August 2026.
--
-- plm.licensing_status_history (20261226180100) now records every licensor and property
-- status change and holds the old rows. Before anything is dropped, this migration proves
-- that every row here is also there, including changes both recorded since that release,
-- and that no function or scheduled job outside the schema names it. No drop cascades, so
-- a view or table nobody expected stops the release too.
--
-- Nothing is lost: the rows stay in plm.licensing_status_history.
-- Rollback: none needed for the rows. The recorder is superseded, not restored.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '1min';

-- Hold status writes still, so no change lands between the proof and the drop.
lock table core.licensor, core.property in access exclusive mode;

do $proof$
declare
  v_rows bigint;
  v_bad  text;
begin
  if to_regnamespace('temp_status_watch') is null then
    raise notice '#8412: no temp_status_watch here, nothing to remove';
    return;
  end if;

  select count(*) into v_rows from (
    select changed_at, entity_type, entity_id, entity_name, entity_code, change_kind,
           old_status, new_status, jwt_uid, txid
      from temp_status_watch.status_change_log
    except all
    select changed_at, entity_kind, entity_id, entity_name, entity_code, change_kind,
           old_status, new_status, source_user_id, txid
      from plm.licensing_status_history) missing;
  if v_rows <> 0 then
    raise exception '#8412: % logged changes are not in plm.licensing_status_history', v_rows;
  end if;

  select count(*) into v_rows from (
    select captured_at, entity_type, entity_id, entity_name, entity_code, status,
           snapshot_label, licensor_id::text, licensor_name, entity_updated_at
      from temp_status_watch.status_snapshot
    except all
    select changed_at, entity_kind, entity_id, entity_name, entity_code, new_status,
           detail->>'snapshot_label', detail->>'licensor_id', detail->>'licensor_name',
           (detail->>'entity_updated_at')::timestamptz
      from plm.licensing_status_history where change_kind = 'snapshot') missing;
  if v_rows <> 0 then
    raise exception '#8412: % snapshot rows are not in plm.licensing_status_history', v_rows;
  end if;

  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
    from pg_proc p
   where p.pronamespace <> 'temp_status_watch'::regnamespace
     and p.prosrc ilike '%temp_status_watch%';
  if v_bad is not null then
    raise exception '#8412: functions still name temp_status_watch: %', v_bad;
  end if;

  if to_regclass('cron.job') is not null then
    select string_agg(jobname, ', ') into v_bad
      from cron.job where command ilike '%temp_status_watch%';
    if v_bad is not null then
      raise exception '#8412: scheduled jobs still name temp_status_watch: %', v_bad;
    end if;
  end if;

  select count(*) into v_rows from temp_status_watch.status_change_log;
  raise notice '#8412: all % logged changes and every snapshot row are in the permanent history', v_rows;
end
$proof$;

drop trigger if exists licensor_status_change_log on core.licensor;
drop trigger if exists licensor_status_change_log_upd on core.licensor;
drop trigger if exists licensor_status_truncate_log on core.licensor;
drop trigger if exists property_status_change_log on core.property;
drop trigger if exists property_status_change_log_upd on core.property;
drop trigger if exists property_status_truncate_log on core.property;

drop view if exists temp_status_watch.what_was_inactive_before;
drop view if exists temp_status_watch.status_changes_since_snapshot;
drop view if exists temp_status_watch.status_change_history;
drop table if exists temp_status_watch.status_change_log;
drop table if exists temp_status_watch.status_snapshot;
drop function if exists temp_status_watch.record_status_change();
drop function if exists temp_status_watch.record_truncate();
drop function if exists temp_status_watch.derive_actor_kind(uuid, text);
drop function if exists temp_status_watch.reject_mutation();
drop schema if exists temp_status_watch restrict;

commit;
