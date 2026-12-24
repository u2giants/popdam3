-- #7993: an item's For Customer name can hold any customer's name.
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
       is distinct from 'character varying(255)' then
      raise exception '%.itemHeader.udf_merchgroup15_fk cannot hold a full customer name', s;
    end if;
  end loop;
end
$test$;
