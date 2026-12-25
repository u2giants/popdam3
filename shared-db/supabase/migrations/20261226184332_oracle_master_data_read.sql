-- u2giants/theoracle#2197: Oracle needs the date a pre-production sample was
-- requested, which only Master Data records (row_data). Column-limited and
-- read-only. One DO statement, so it is atomic by itself.
-- Rollback: revoke this grant and drop the policy.

do $$
begin
  perform set_config('lock_timeout', '5s', true);
  grant select (sku, row_data) on public.style_tracker_rows to oracle_directory_reader;
  drop policy if exists oracle_directory_reader_read on public.style_tracker_rows;
  create policy oracle_directory_reader_read on public.style_tracker_rows
    for select to oracle_directory_reader using (true);
end $$;
