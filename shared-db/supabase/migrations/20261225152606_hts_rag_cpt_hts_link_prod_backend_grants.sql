-- derived-from: none
-- Issue popcre/shared-db#7272 follow-up (popcre/designflow-backend#691 step
-- 2.x): PRODUCTION ONLY (project qsllyeztdwjgirsysgai). The backend recorder
-- and evaluator write through the backend app login (member of
-- designflow_prod_backend_grants), not the HTS worker roles, so that grant role
-- gets select/insert/update on the two link tables (production rows only, by
-- RLS) and read on the Core Product Type tables it joins. Read live
-- 2026-11-29 11:20 PM EST: backend_grants had no hts_rag usage and no select on
-- item_product_description / mg_combination_description; item_master_grants
-- already has UPDATE on dflow_prod."itemHeader" (nothing added for 3.1).
-- No delete. Recoverable: revoke the grants and drop the backend policies.

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regclass('hts_rag.cpt_hts_link') is null or to_regclass('dflow_prod."itemHeader"') is null
     or not exists (select 1 from pg_roles where rolname = 'designflow_prod_backend_grants') then
    raise exception '#7272/20261225152606 self-check: not the production project, or 20261225152505 is not applied'
      using errcode = 'feature_not_supported';
  end if;
end $$;

grant usage on schema hts_rag to designflow_prod_backend_grants;
grant select, insert, update on hts_rag.cpt_hts_observation, hts_rag.cpt_hts_link
  to designflow_prod_backend_grants;
grant select on dflow_prod.item_product_description, dflow_prod.mg_combination_description
  to designflow_prod_backend_grants;

drop policy if exists backend_all on hts_rag.cpt_hts_observation;
drop policy if exists backend_select on hts_rag.cpt_hts_observation;
create policy backend_select on hts_rag.cpt_hts_observation
  for select to designflow_prod_backend_grants
  using (environment = 'production');
drop policy if exists backend_insert on hts_rag.cpt_hts_observation;
create policy backend_insert on hts_rag.cpt_hts_observation
  for insert to designflow_prod_backend_grants
  with check (environment = 'production');
drop policy if exists backend_update on hts_rag.cpt_hts_observation;
create policy backend_update on hts_rag.cpt_hts_observation
  for update to designflow_prod_backend_grants
  using (environment = 'production') with check (environment = 'production');

drop policy if exists backend_all on hts_rag.cpt_hts_link;
drop policy if exists backend_select on hts_rag.cpt_hts_link;
create policy backend_select on hts_rag.cpt_hts_link
  for select to designflow_prod_backend_grants
  using (environment = 'production');
drop policy if exists backend_insert on hts_rag.cpt_hts_link;
create policy backend_insert on hts_rag.cpt_hts_link
  for insert to designflow_prod_backend_grants
  with check (environment = 'production');
drop policy if exists backend_update on hts_rag.cpt_hts_link;
create policy backend_update on hts_rag.cpt_hts_link
  for update to designflow_prod_backend_grants
  using (environment = 'production') with check (environment = 'production');

drop policy if exists backend_select on dflow_prod.item_product_description;
create policy backend_select on dflow_prod.item_product_description
  for select to designflow_prod_backend_grants
  using (true);

drop policy if exists backend_select on dflow_prod.mg_combination_description;
create policy backend_select on dflow_prod.mg_combination_description
  for select to designflow_prod_backend_grants
  using (true);
