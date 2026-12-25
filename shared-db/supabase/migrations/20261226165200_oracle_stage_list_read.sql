-- u2giants/theoracle#2197: Oracle names the step that makes a sample late, so it
-- compares real days with the live stage days. Read-only: SELECT and one read
-- policy on three tables. Rollback: revoke these grants, drop the policies.

begin;
set local lock_timeout = '5s';

grant usage on schema plm to oracle_directory_reader;
grant select on plm.stage_list, plm.stage, plm.stage_duration to oracle_directory_reader;

drop policy if exists oracle_directory_reader_read on plm.stage_list;
create policy oracle_directory_reader_read on plm.stage_list
  for select to oracle_directory_reader using (true);
drop policy if exists oracle_directory_reader_read on plm.stage;
create policy oracle_directory_reader_read on plm.stage
  for select to oracle_directory_reader using (true);
drop policy if exists oracle_directory_reader_read on plm.stage_duration;
create policy oracle_directory_reader_read on plm.stage_duration
  for select to oracle_directory_reader using (true);

commit;
