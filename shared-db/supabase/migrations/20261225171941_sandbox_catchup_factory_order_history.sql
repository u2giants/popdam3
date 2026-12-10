-- Work issue: popcre/shared-db#7607. Review finding: popcre/shared-db#7609.
-- Sandbox catch-up (#7607): DesignFlow sandbox (xupnyeifmpsacrqahwwm) ONLY.
-- Never apply to shared preview or production. The sandbox reads plm production orders.
-- derived-from: 20261225171840
begin;

create or replace function plm.designflow_factory_order_history(p_factory_id uuid)
returns table (
  order_number text,
  order_date date,
  planned_ship_date date,
  actual_ship_date date
)
language sql
stable
security definer
set search_path = ''
as $function$
  select distinct
         h."prodOrderNo"::text,
         case when pg_input_is_valid(h."prodOrderDate"::text, 'date') then h."prodOrderDate"::date end,
         case when pg_input_is_valid(h."origShipDate"::text, 'date') then h."origShipDate"::date end,
         case when pg_input_is_valid(h.actual_etd::text, 'date') then h.actual_etd::date end
  from plm."ProdOrderHeader" h
  where h."prodOrderNo" is not null
    and h."vendorCode" in (
      select s.source_code
      from core.factory_source_ref s
      where s.factory_id = p_factory_id and s.source_system = 'coldlion'
        and nullif(btrim(s.source_code), '') is not null
    )
  order by 2 desc nulls last, 1 desc
  limit 50
$function$;

commit;
