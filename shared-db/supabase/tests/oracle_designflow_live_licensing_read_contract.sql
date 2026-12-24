-- Contract for migration 20261226163600 (#4253): oracle_directory_reader reads
-- exactly the listed columns of four live DesignFlow tables and writes nothing.
-- Tables absent on this target are skipped.

-- CI loads the dflow_prod tables after the migrations, when its guards have
-- already skipped them. Replay the idempotent migration before checking.
\ir ../migrations/20261226163600_oracle_designflow_live_licensing_read.sql

do $contract$
declare
  v_pair text[];
  v_rel text;
  v_got text;
  v_total int;
  v_matching int;
begin
  foreach v_pair slice 1 in array array[
    array['licensingStatus', 'id,status,date,from,package,itemheader_id_fk'],
    array['licensingMilestone', 'id,itemheader_id_fk,stage,milestone_date'],
    array['licensingFeedbackReply', 'id,licensing_status_id_fk'],
    array['itemHeader', 'item_id_pk,item_num_id,created_time_date,ref_num,lic_licensorcode,item_descr_name']
  ] loop
    v_rel := format('dflow_prod.%I', v_pair[1]);
    if to_regclass(v_rel) is null then
      raise notice '% absent on this target; skipped', v_rel;
      continue;
    end if;
    select string_agg(a.attname, ',' order by a.attname) into v_got
      from pg_attribute a
     where a.attrelid = to_regclass(v_rel) and a.attnum > 0 and not a.attisdropped
       and has_column_privilege('oracle_directory_reader', a.attrelid, a.attnum, 'SELECT');
    if v_got is distinct from (select string_agg(c, ',' order by c::name)
                                 from unnest(string_to_array(v_pair[2], ',')) c) then
      raise exception 'oracle_directory_reader reads the wrong columns of %: %', v_rel, v_got;
    end if;
    if has_table_privilege('oracle_directory_reader', v_rel, 'INSERT,UPDATE,DELETE,TRUNCATE')
       or has_any_column_privilege('oracle_directory_reader', v_rel, 'INSERT,UPDATE') then
      raise exception 'oracle_directory_reader can write %', v_rel;
    end if;
    select count(*), count(*) filter (
             where p.policyname = 'oracle_directory_reader_read' and p.cmd = 'SELECT'
               and p.permissive = 'PERMISSIVE' and p.qual = 'true')
      into v_total, v_matching
      from pg_policies p
     where p.schemaname = 'dflow_prod' and p.tablename = v_pair[1]
       and 'oracle_directory_reader' = any(p.roles);
    if v_total <> 1 or v_matching <> 1 then
      raise exception 'expected exactly one SELECT policy for oracle_directory_reader on %', v_rel;
    end if;
  end loop;
end
$contract$;
