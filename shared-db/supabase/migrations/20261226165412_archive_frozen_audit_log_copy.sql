-- popcre/shared-db#8166
-- Retire app."AuditLog", the frozen copy of DesignFlow's change history, on the
-- recoverable path. Nothing is dropped and the live log is not touched.
--
-- Proof before authoring (docs/verification/audit-log-8166/): every one of its 585,965
-- rows is in dflow_prod."AuditLog" with identical content in every column; no view,
-- function, trigger, key or application login can read it; a private export was restored
-- and matched on row count and checksum. A later migration drops the archived copy.
--
-- The DesignFlow sandbox has no dflow_prod: there app."AuditLog" IS the live log, so this
-- file refuses to run there.

begin;

set local lock_timeout = '5s';

do $guard$
begin
  if to_regclass('dflow_prod."AuditLog"') is null then
    raise exception '#8166: dflow_prod."AuditLog" is absent, so app."AuditLog" is the live audit log here; refusing to archive it';
  end if;
end
$guard$;

alter table if exists app."AuditLog" set schema archive;

do $freeze$
begin
  -- Absent only in a database rebuilt from migrations, which never created the copy.
  if to_regclass('archive."AuditLog"') is not null then
    revoke insert, update, delete, truncate on table archive."AuditLog" from postgres;
    comment on table archive."AuditLog" is
      'RETIRED (#8166). Frozen copy of DesignFlow change history up to 2026-07-11, moved from app for recovery only. The live log is dflow_prod."AuditLog". May be dropped from 2027-01-24.';
  end if;
end
$freeze$;

commit;
