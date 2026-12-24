-- #7993: an item's For Customer name holds 32 characters (owner decision 2026-12-24).
do $test$
declare
  s text;
begin
  foreach s in array array['dflow_prod', 'plm', 'dflow'] loop
    if to_regclass(format('%I."itemHeader"', s)) is null then
      continue;
    end if;
    if (select format_type(atttypid, atttypmod) from pg_attribute
        where attrelid = to_regclass(format('%I."itemHeader"', s)) and attname = 'udf_merchgroup15_fk')
       is distinct from 'character varying(32)' then
      raise exception '%.itemHeader.udf_merchgroup15_fk is not 32 characters wide', s;
    end if;
  end loop;
end
$test$;
