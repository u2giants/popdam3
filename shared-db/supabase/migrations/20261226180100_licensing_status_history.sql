-- popcre/shared-db#8412, part 2
-- derived-from: none
-- A permanent history of every status change on a licensor or property.
--
-- It replaces temp_status_watch, which is still the only per-record history. No existing
-- table fits: plm.licensing_write_guard_audit needs a write authorization per row and
-- fills old/new status only for two owner-ruling writes, plm.licensing_canonical_change_history
-- holds merge plans, and coldlion.change_log holds raw feed payloads.
--
-- This release adds the table, starts recording, and copies the old rows in, with the
-- counts asserted. temp_status_watch keeps recording beside it and is removed by a later
-- migration that first proves nothing was missed.
--
-- A failure to record never stops a status save: it raises a warning instead. The gap
-- query in docs/status-snapshot-and-change-log.md finds a change that was not recorded.
--
-- Rollback: a new migration that drops the six triggers on core.licensor and
-- core.property, then the table and the two functions.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '1min';

create table plm.licensing_status_history (
  id               bigint generated always as identity primary key,
  changed_at       timestamptz not null default now(),
  entity_kind      text not null check (entity_kind in ('licensor', 'property')),
  entity_id        uuid,
  entity_name      text,
  entity_code      text,
  change_kind      text not null
    check (change_kind in ('snapshot', 'insert', 'update', 'delete', 'truncate')),
  old_status       text,
  new_status       text,
  source           text not null,
  source_login     name,
  source_app       text,
  source_statement text,
  source_user_id   uuid,
  txid             bigint,
  detail           jsonb,
  constraint licensing_status_history_entity_id_present
    check ((change_kind = 'truncate') = (entity_id is null))
);

comment on table plm.licensing_status_history is
  'Every status change on core.licensor and core.property: the record, old value, new value, '
  'time and source (#8412). Written only by triggers on those tables. Append-only. Rows are '
  'kept permanently; there is no purge. Closed to anon, authenticated and service_role.';
comment on column plm.licensing_status_history.change_kind is
  'snapshot = the status on the day recording began in August 2026; it is not a change. '
  'truncate = the whole table was emptied, so there is no entity_id.';
comment on column plm.licensing_status_history.source is
  'Kind of connection, worked out by the database and never supplied by the caller. Rows '
  'copied from temp_status_watch keep its label, which called every signed-in change '
  'claimed_jwt_on_admin_connection.';
comment on column plm.licensing_status_history.source_app is
  'Set by the caller. A hint, never identity.';
comment on column plm.licensing_status_history.source_statement is
  'Start of the statement that made the change. May hold values, so ai_readonly_reader cannot read it.';
comment on column plm.licensing_status_history.source_user_id is
  'Sign-in id presented by the connection. Trust it only when source is signed_in_user.';
comment on column plm.licensing_status_history.detail is
  'Copied rows only. Snapshot: its label, the licensor at that time and when the record was last '
  'updated. Change: the claimed sign-in role, where there was one.';

create index licensing_status_history_entity_idx
  on plm.licensing_status_history (entity_id, changed_at desc);

alter table plm.licensing_status_history enable row level security;
revoke all on table plm.licensing_status_history from public, anon, authenticated, service_role;
revoke all on sequence plm.licensing_status_history_id_seq from public, anon, authenticated, service_role;

-- The checking login reads the history but not sign-in ids, statements or caller text.
do $grant$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_readonly_reader') then
    grant select (id, changed_at, entity_kind, entity_id, entity_name, entity_code, change_kind,
                  old_status, new_status, source, source_login)
      on plm.licensing_status_history to ai_readonly_reader;
  end if;
end
$grant$;

create function plm.reject_licensing_status_history_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'plm.licensing_status_history is append-only: % is not permitted', tg_op
    using errcode = 'restrict_violation';
end;
$$;

create function plm.record_licensing_status_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     uuid;
  v_name   text;
  v_code   text;
  v_old    text;
  v_new    text;
  v_uid    uuid;
  v_role   text;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_id := old.id; v_name := old.name; v_code := old.code; v_old := old.status::text;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_id := new.id; v_name := new.name; v_code := new.code; v_new := new.status::text;
  end if;

  -- A malformed claim must not cost the record.
  begin
    v_uid  := auth.uid();
    v_role := auth.role();
  exception when others then
    v_uid := null; v_role := null;
  end;

  -- Claims are trusted only from the API login: any direct connection can set them.
  -- session_user, because current_user is always this function's owner.
  insert into plm.licensing_status_history (
    entity_kind, entity_id, entity_name, entity_code, change_kind, old_status, new_status,
    source, source_login, source_app, source_statement, source_user_id, txid
  ) values (
    tg_table_name, v_id, v_name, v_code, lower(tg_op), v_old, v_new,
    case
      when session_user <> 'authenticator' and v_uid is not null then 'claimed_jwt_on_admin_connection'
      when session_user <> 'authenticator'                       then 'direct_db_connection_unattributed'
      when v_role = 'service_role'                               then 'service_role_automation'
      when v_uid is not null                                     then 'signed_in_user'
      else 'anonymous'
    end,
    session_user, nullif(current_setting('application_name', true), ''),
    left(current_query(), 200), v_uid, txid_current()
  );
  return null;
exception when others then
  raise warning 'plm.licensing_status_history did not record % on core.% %: %',
    tg_op, tg_table_name, v_id, sqlerrm;
  return null;
end;
$$;

comment on function plm.record_licensing_status_history() is
  'Writes one plm.licensing_status_history row per status change. Never stops the save it records.';

revoke all on function plm.record_licensing_status_history() from public, anon, authenticated, service_role;
revoke all on function plm.reject_licensing_status_history_change() from public, anon, authenticated, service_role;

create trigger append_only_row
  before update or delete on plm.licensing_status_history
  for each row execute function plm.reject_licensing_status_history_change();
create trigger append_only_truncate
  before truncate on plm.licensing_status_history
  for each statement execute function plm.reject_licensing_status_history_change();

-- The update trigger's WHEN keeps a save that changes no status free of any call.
create trigger status_history_row after insert or delete on core.licensor
  for each row execute function plm.record_licensing_status_history();
create trigger status_history_update after update on core.licensor
  for each row when (old.status is distinct from new.status)
  execute function plm.record_licensing_status_history();
create trigger status_history_truncate after truncate on core.licensor
  for each statement execute function plm.record_licensing_status_history();

create trigger status_history_row after insert or delete on core.property
  for each row execute function plm.record_licensing_status_history();
create trigger status_history_update after update on core.property
  for each row when (old.status is distinct from new.status)
  execute function plm.record_licensing_status_history();
create trigger status_history_truncate after truncate on core.property
  for each statement execute function plm.record_licensing_status_history();

-- ALWAYS: a bulk load in replica mode is recorded too, and cannot edit the history.
alter table plm.licensing_status_history enable always trigger append_only_row;
alter table plm.licensing_status_history enable always trigger append_only_truncate;
alter table core.licensor enable always trigger status_history_row;
alter table core.licensor enable always trigger status_history_update;
alter table core.licensor enable always trigger status_history_truncate;
alter table core.property enable always trigger status_history_row;
alter table core.property enable always trigger status_history_update;
alter table core.property enable always trigger status_history_truncate;

-- Creating the triggers locked both tables against writes, so nothing changes during the copy.
-- A database that never had the watch (the sandbox) has nothing to copy.
do $copy$
declare
  v_log      bigint;
  v_snapshot bigint;
  v_copied   bigint;
begin
  if to_regclass('temp_status_watch.status_change_log') is null then
    raise notice '#8412: no temp_status_watch here, nothing to copy';
    return;
  end if;
  select count(*) into v_log from temp_status_watch.status_change_log;
  select count(*) into v_snapshot from temp_status_watch.status_snapshot;

  insert into plm.licensing_status_history (
    changed_at, entity_kind, entity_id, entity_name, entity_code, change_kind, new_status, source, detail)
  select captured_at, entity_type, entity_id, entity_name, entity_code, 'snapshot', status, 'snapshot',
         jsonb_build_object('snapshot_label', snapshot_label, 'licensor_id', licensor_id,
                            'licensor_name', licensor_name, 'entity_updated_at', entity_updated_at)
    from temp_status_watch.status_snapshot
   order by captured_at, entity_type, entity_name, entity_id;
  get diagnostics v_copied = row_count;
  if v_copied <> v_snapshot then
    raise exception '#8412: copied % of % snapshot rows', v_copied, v_snapshot;
  end if;

  -- db_current_user is left behind: it was always the recording function's owner.
  if exists (select 1 from temp_status_watch.status_change_log where db_current_user <> 'postgres') then
    raise exception '#8412: a logged change names another database role; copy it before removing the watch';
  end if;
  insert into plm.licensing_status_history (
    changed_at, entity_kind, entity_id, entity_name, entity_code, change_kind, old_status, new_status,
    source, source_login, source_app, source_statement, source_user_id, txid, detail)
  select changed_at, entity_type, entity_id, entity_name, entity_code, change_kind, old_status, new_status,
         actor_kind, db_session_user, application_name, statement_prefix, jwt_uid, txid,
         case when jwt_role is not null then jsonb_build_object('jwt_role', jwt_role) end
    from temp_status_watch.status_change_log
   order by id;
  get diagnostics v_copied = row_count;
  if v_copied <> v_log then
    raise exception '#8412: copied % of % changes', v_copied, v_log;
  end if;

  if (select count(*) from plm.licensing_status_history) <> v_log + v_snapshot then
    raise exception '#8412: the history does not hold exactly the copied rows';
  end if;
  raise notice '#8412: copied % changes and % snapshot rows', v_log, v_snapshot;
end
$copy$;

commit;
