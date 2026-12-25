-- u2giants/popdam3#2175: refresh a style group's search record when only its
-- licensor_id, property_id or customer_id is written.
--
-- style_groups_derive_shared_names (BEFORE) copies the names from those ids.
-- UPDATE OF looks at the columns named in the statement, not at what a BEFORE
-- trigger changed, so an id-only correction left the old names in search.
-- Same trigger and function as before; only the three ids are added.
-- Rollback: recreate the trigger without the three ids.

begin;
set local lock_timeout = '5s';

create or replace trigger trg_dam_search_style_groups_refresh
  after insert or delete or update of
    sku, folder_path, cover_description, customer, program,
    licensor_name, property_name, product_category, division_name,
    mg01_name, mg02_name, mg03_name, size_name, asset_count, workflow_status,
    is_licensed, primary_thumbnail_url, updated_at, latest_file_date,
    licensor_id, property_id, customer_id
  on public.style_groups
  for each row execute function public.trg_refresh_dam_style_group_search_document();

commit;
