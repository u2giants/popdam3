-- #7934: an order line's factory cost keeps its cents, and no API role can read it.
do $test$
declare
  s text;
  r text;
begin
  foreach s in array array['dflow_prod', 'plm'] loop
    if to_regclass(format('%I."ProdOrderDetail"', s)) is null then
      continue;
    end if;
    if (select format_type(atttypid, atttypmod) from pg_attribute
        where attrelid = to_regclass(format('%I."ProdOrderDetail"', s)) and attname = 'ProdCost') is distinct from 'numeric' then
      raise exception '%.ProdOrderDetail.ProdCost does not keep decimals', s;
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if to_regrole(r) is not null
         and has_column_privilege(r, to_regclass(format('%I."ProdOrderDetail"', s)), 'ProdCost', 'SELECT') then
        raise exception '% can read the factory cost in %', r, s;
      end if;
    end loop;
  end loop;
end
$test$;
