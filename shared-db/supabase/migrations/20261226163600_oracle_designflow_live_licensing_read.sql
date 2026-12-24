-- #4253 (popcre/designflow-data-syncing#356, phase 2): Oracle reads licensing
-- status and items from DesignFlow's live tables. Its present sources,
-- plm.licensing_status and plm.designflow_item, stopped on 2026-11-24.
-- Column-limited and read-only. Shared preview does not hold every one of these
-- tables, so each is guarded. One DO statement, so it is atomic by itself. Rollback: revoke these grants, drop the policies.

do $$
begin
  perform set_config('lock_timeout', '5s', true);

  if to_regnamespace('dflow_prod') is null then
    return;
  end if;

  grant usage on schema dflow_prod to oracle_directory_reader;

  if to_regclass('dflow_prod."licensingStatus"') is not null then
    grant select (id, status, "date", "from", package, itemheader_id_fk)
      on dflow_prod."licensingStatus" to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on dflow_prod."licensingStatus";
    create policy oracle_directory_reader_read on dflow_prod."licensingStatus"
      for select to oracle_directory_reader using (true);
  end if;

  if to_regclass('dflow_prod."licensingMilestone"') is not null then
    grant select (id, itemheader_id_fk, stage, milestone_date)
      on dflow_prod."licensingMilestone" to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on dflow_prod."licensingMilestone";
    create policy oracle_directory_reader_read on dflow_prod."licensingMilestone"
      for select to oracle_directory_reader using (true);
  end if;

  if to_regclass('dflow_prod."licensingFeedbackReply"') is not null then
    grant select (id, licensing_status_id_fk)
      on dflow_prod."licensingFeedbackReply" to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on dflow_prod."licensingFeedbackReply";
    create policy oracle_directory_reader_read on dflow_prod."licensingFeedbackReply"
      for select to oracle_directory_reader using (true);
  end if;

  if to_regclass('dflow_prod."itemHeader"') is not null then
    grant select (item_id_pk, item_num_id, created_time_date, ref_num, lic_licensorcode, item_descr_name)
      on dflow_prod."itemHeader" to oracle_directory_reader;
    drop policy if exists oracle_directory_reader_read on dflow_prod."itemHeader";
    create policy oracle_directory_reader_read on dflow_prod."itemHeader"
      for select to oracle_directory_reader using (true);
  end if;
end $$;
