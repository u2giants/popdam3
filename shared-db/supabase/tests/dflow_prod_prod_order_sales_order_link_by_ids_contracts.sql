-- #7122: contract for dflow_prod.prod_order_sales_order_link(integer[]), the copy
-- production runs (20261225140000, body replaced by 20261225141900).
-- A. Exists, STABLE, security invoker.
-- B. anon, authenticated and service_role cannot execute; the tracking grants
--    group and the tracking runtime can.
-- C. For a bounded sample of orders, fn(ids) equals the view filtered to ids;
--    empty and null id sets return nothing.
-- The CI replay can reach 20261225140000 before the view exists (it then skips, and
-- 20261225141900 creates the function without its revokes), so apply both again
-- here in order. The CI runner wraps this file in begin/rollback.
\ir ../migrations/20261225140000_prod_order_sales_order_link_by_ids.sql
\ir ../migrations/20261225141900_dflow_prod_so_link_indexed_keys.sql

do $$
declare
  fn constant regprocedure := to_regprocedure('dflow_prod.prod_order_sales_order_link(integer[])');
  ids integer[];
  diff bigint;
begin
  if fn is null then raise exception 'A1 dflow_prod.prod_order_sales_order_link(integer[]) is missing'; end if;
  if (select provolatile from pg_proc where oid = fn) <> 's' then raise exception 'A2 function is not STABLE'; end if;
  if (select prosecdef from pg_proc where oid = fn) then raise exception 'A3 function is security definer'; end if;

  if has_function_privilege('anon', fn, 'execute')
     or has_function_privilege('authenticated', fn, 'execute')
     or has_function_privilege('service_role', fn, 'execute') then
    raise exception 'B1 a client role can execute the by-ids link';
  end if;
  if to_regrole('designflow_prod_tracking_grants') is not null
     and not has_function_privilege('designflow_prod_tracking_grants', fn, 'execute') then
    raise exception 'B2 designflow_prod_tracking_grants cannot execute the by-ids link';
  end if;
  if to_regrole('designflow_prod_tracking_runtime') is not null
     and not has_function_privilege('designflow_prod_tracking_runtime', fn, 'execute') then
    raise exception 'B3 designflow_prod_tracking_runtime cannot execute the by-ids link';
  end if;

  select array_agg(id) into ids from (select id from dflow_prod."ProdOrderHeader" order by id limit 50) s;
  select count(*) into diff from (
      (select * from dflow_prod.prod_order_sales_order_link(ids)
       except all
       select * from dflow_prod.v_prod_order_sales_order_link where prod_order_header_id = any(ids))
      union all
      (select * from dflow_prod.v_prod_order_sales_order_link where prod_order_header_id = any(ids)
       except all
       select * from dflow_prod.prod_order_sales_order_link(ids))) d;
  if diff <> 0 then raise exception 'C1 by-ids differs from the view (% rows)', diff; end if;
  if exists (select 1 from dflow_prod.prod_order_sales_order_link(array[]::integer[]))
     or exists (select 1 from dflow_prod.prod_order_sales_order_link(null)) then
    raise exception 'C2 empty or null ids must return no rows';
  end if;
end $$;
