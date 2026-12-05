-- #7424: Remove the snapshot access added by 20261225160500.
-- The live milestone read is already covered by plm.licensing_status.
-- derived-from: none
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $$
begin
  if to_regclass('plm."licensingMilestone"') is not null
     and to_regrole('oracle_directory_reader') is not null then
    drop policy if exists oracle_directory_reader_read on plm."licensingMilestone";
    revoke select on plm."licensingMilestone" from oracle_directory_reader;
  end if;
end $$;

commit;
