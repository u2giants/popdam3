-- Issue #7345: production sequences found behind ids already stored (restore drill #4252).
--
-- Forward-only: each sequence is raised to the current max(id) of its table so the
-- next default id cannot collide. A sequence already ahead is left alone. No data rows
-- change. Every object is resolved through to_regclass so from-empty replay and
-- environments without these objects are no-ops.
--
-- coldlion.customer_designflow_customer_id_seq is deliberately excluded: it is a
-- descending sequence (-6704 below max -1), so it is already clear of existing ids.

do $migration$
declare
  v record;
  v_seq regclass;
  v_table regclass;
  v_last bigint;
  v_is_called boolean;
  v_next bigint;
  v_max bigint;
begin
  for v in
    select * from (values
      ('dflow_prod."itemDetail_item_pk_seq"',            'dflow_prod."itemDetail"',     'item_pk'),
      ('plm."itemDetail_item_pk_seq"',                   'plm."itemDetail"',            'item_pk'),
      ('dflow_prod."LicensingTime_id_seq"',              'dflow_prod."LicensingTime"',  'id'),
      ('plm."LicensingTime_id_seq"',                     'plm."LicensingTime"',         'id'),
      ('dflow_prod.sample_carrier_sample_carrier_id_seq', 'dflow_prod.sample_carrier',  'sample_carrier_id')
    ) as t(sequence_name, table_name, id_column)
  loop
    v_seq := to_regclass(v.sequence_name);
    v_table := to_regclass(v.table_name);
    if v_seq is null or v_table is null then
      raise notice '% or % absent; skipped.', v.sequence_name, v.table_name;
      continue;
    end if;

    execute format('select last_value, is_called from %s', v_seq) into v_last, v_is_called;
    v_next := case when v_is_called then v_last + 1 else v_last end;
    execute format('select max(%I)::bigint from %s', v.id_column, v_table) into v_max;

    if v_max is not null and v_next <= v_max then
      perform setval(v_seq, v_max, true);
      raise notice '% advanced: next % -> %', v.sequence_name, v_next, v_max + 1;
    end if;

    execute format('select case when is_called then last_value + 1 else last_value end from %s', v_seq) into v_next;
    if v_max is not null and v_next <= v_max then
      raise exception '% still behind %.% (next %, max %)', v.sequence_name, v.table_name, v.id_column, v_next, v_max;
    end if;
  end loop;
end
$migration$;
