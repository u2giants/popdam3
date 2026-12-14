-- Issue #7667 (claim #7693, version 20261225180100).
-- Read-only SELECT and matching SELECT-only RLS policies for
-- designflow_prod_item_master_grants (inherited by
-- designflow_prod_item_master_runtime) so designflow-item-master
-- GET /detail/submission-payload/:itemId (popcre/designflow-frontend#836,
-- popcre/designflow-item-master#418) can resolve PopDAM style-guide links and
-- licensor-site property/character paths without 42501 or RLS zero-row
-- filtering.
-- derived-from: none
--
-- Objects:
--   - public.sku_style_guide_links (SELECT grant + SELECT-only RLS policy)
--   - core.property_site_path (SELECT grant + SELECT-only RLS policy)
--   - core.property (SELECT grant + SELECT-only RLS policy)
--   - core.licensor (SELECT grant + SELECT-only RLS policy)
--
-- No write privileges are granted. No other roles are modified.
-- Idempotent: DROP POLICY IF EXISTS before CREATE POLICY; GRANT is idempotent.
-- Rollback (forward fix):
--   drop policy if exists dflow_prod_item_master_read on public.sku_style_guide_links;
--   drop policy if exists dflow_prod_item_master_read on core.property_site_path;
--   drop policy if exists dflow_prod_item_master_read on core.property;
--   drop policy if exists dflow_prod_item_master_read on core.licensor;
--   revoke select on table public.sku_style_guide_links from designflow_prod_item_master_grants;
--   revoke select on table core.property_site_path from designflow_prod_item_master_grants;
--   revoke select on table core.property from designflow_prod_item_master_grants;
--   revoke select on table core.licensor from designflow_prod_item_master_grants;

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $pre$
begin
  if not exists (
    select 1
    from pg_roles
    where rolname = 'designflow_prod_item_master_grants'
      and not rolcanlogin
      and not rolsuper
      and not rolbypassrls
  ) then
    raise exception '#7667: designflow_prod_item_master_grants missing or unexpected role attributes';
  end if;

  if not exists (
    select 1
    from pg_roles
    where rolname = 'designflow_prod_item_master_runtime'
      and rolcanlogin
      and rolinherit
      and not rolsuper
      and not rolbypassrls
  ) then
    raise exception '#7667: designflow_prod_item_master_runtime missing or unexpected role attributes';
  end if;

  if not pg_has_role(
    'designflow_prod_item_master_runtime',
    'designflow_prod_item_master_grants',
    'USAGE'
  ) then
    raise exception '#7667: designflow_prod_item_master_runtime does not inherit designflow_prod_item_master_grants';
  end if;

  if to_regclass('public.sku_style_guide_links') is null
     or to_regclass('core.property_site_path') is null
     or to_regclass('core.property') is null
     or to_regclass('core.licensor') is null then
    raise exception '#7667: one or more target tables (public.sku_style_guide_links, core.property_site_path, core.property, core.licensor) are missing';
  end if;
end
$pre$;

grant usage on schema public, core to designflow_prod_item_master_grants;

grant select on table public.sku_style_guide_links to designflow_prod_item_master_grants;
grant select on table core.property_site_path to designflow_prod_item_master_grants;
grant select on table core.property to designflow_prod_item_master_grants;
grant select on table core.licensor to designflow_prod_item_master_grants;

drop policy if exists dflow_prod_item_master_read on public.sku_style_guide_links;
create policy dflow_prod_item_master_read on public.sku_style_guide_links
  for select to designflow_prod_item_master_grants using (true);

drop policy if exists dflow_prod_item_master_read on core.property_site_path;
create policy dflow_prod_item_master_read on core.property_site_path
  for select to designflow_prod_item_master_grants using (true);

drop policy if exists dflow_prod_item_master_read on core.property;
create policy dflow_prod_item_master_read on core.property
  for select to designflow_prod_item_master_grants using (true);

drop policy if exists dflow_prod_item_master_read on core.licensor;
create policy dflow_prod_item_master_read on core.licensor
  for select to designflow_prod_item_master_grants using (true);

commit;
