-- =====================================================================================
-- PopDAM: read a product's description by style number.
-- Work issue popcre/shared-db#8676; app issue u2giants/popdam3#2474.
-- derived-from: none
--
-- The PopDAM worker tags files that have a style number but no Style Group, so no group
-- holds their description. The `dam` schema is deliberately not exposed to PostgREST, so
-- the worker needs a `public` function. Additive and read-only. Service role only.
-- `sku` is the table's primary key, so one call is one index lookup.
--
-- ROLLBACK (forward fix): drop function public.get_sku_human_description(text), after the
-- worker has stopped calling it.
-- =====================================================================================
create or replace function public.get_sku_human_description(p_sku text)
returns text
language sql
stable
security definer
set search_path to ''
as $function$
  select d.description from dam.sku_human_description d where d.sku = p_sku;
$function$;

comment on function public.get_sku_human_description(text) is
  'Product description for one exact style number, or null. For the PopDAM worker (service role only).';

revoke all on function public.get_sku_human_description(text) from public, anon, authenticated;
grant execute on function public.get_sku_human_description(text) to service_role;
