-- #7835 slice 2a: current-item readers leave out rows that are not current items.
-- Hidden: a ColdLion row in the retired division EP001, or one that is inactive
-- and no longer on ColdLion's item list. ColdLion's own inactive items stay.
-- plm.item_not_current is the single definition. Nothing is written or removed;
-- history readers (orders, tracker view, linked items) are not changed.
-- Reissue of 20261226015911 (plus the hidden-match fixes of #8038 and #8039): that header named a base that exists
-- only on the DesignFlow sandbox, so the preview guard refused it before any write (run 51242366892).
-- derived-from: 20261225120502
-- derived-from: 20261029213845

set lock_timeout = '5s';

create or replace view plm.item_not_current
with (security_invoker = false, security_barrier = true) as
select i.id
from plm.item i
where i.source_system = 'coldlion'
  and (coalesce(i.raw ->> 'divisionCode', '') = 'EP001'
       or (i.status = 'inactive'
           and not exists (select 1 from plm.item_import s where s.item_id = i.id)));

revoke all on plm.item_not_current from public, anon, authenticated;
grant select on plm.item_not_current to authenticated, service_role, ai_readonly_reader;

-- is_current is appended last; existing columns, order, grants and options are unchanged.
create or replace view api.plm_item_list
with (security_invoker = false, security_barrier = true) as
 WITH canonical_items AS (
         SELECT item.id,
            item.item_number,
            item.style_number,
            item.name,
            item.description,
            item.company_id,
            item.licensor_id,
            item.property_id,
            item.product_type_id,
            item.merch_group_id,
            item.status,
            item.source_system,
            item.source_id,
            item.raw,
            item.created_at,
            item.updated_at,
            item.product_size_id,
            item.product_depth_id,
            nc.id IS NULL AS is_current,
            legacy.id AS legacy_id,
            row_number() OVER (PARTITION BY item.item_number ORDER BY (nc.id IS NOT NULL), (
                CASE
                    WHEN legacy.division_code IS NOT NULL AND legacy.division_code = (item.raw ->> 'divisionCode'::text) THEN 0
                    ELSE 1
                END), item.source_id, item.id) AS legacy_rank
           FROM plm.item item
             LEFT JOIN plm.legacy_erp_item_identity legacy ON legacy.external_id = item.item_number
             LEFT JOIN plm.item_not_current nc ON nc.id = item.id
          WHERE item.source_system = 'coldlion'::text
        )
 SELECT
        CASE
            WHEN i.legacy_id IS NOT NULL AND i.legacy_rank = 1 THEN i.legacy_id
            ELSE i.id
        END AS id,
    i.item_number AS source_id,
    i.item_number AS style_number,
    i.description AS item_description,
    i.raw ->> 'mGCategory'::text AS mg_category,
    i.raw ->> 'merchGroup01'::text AS mg01_code,
    i.raw ->> 'merchGroup02'::text AS mg02_code,
    i.raw ->> 'merchGroup03'::text AS mg03_code,
    i.raw ->> 'merchGroup04'::text AS mg04_code,
    i.raw ->> 'merchGroup05'::text AS mg05_code,
    i.raw ->> 'merchGroup06'::text AS mg06_code,
    i.raw ->> 'sizeRangeCode'::text AS size_code,
    licensor.code AS licensor_code,
    property.code AS property_code,
    i.raw ->> 'divisionCode'::text AS division_code,
    prepacks.prepack_code,
    prepacks.prepack_codes,
    COALESCE(state.dismissed, false) AS dismissed,
    NULLIF(i.raw ->> 'modTime'::text, ''::text)::timestamp with time zone AS erp_updated_at,
    i.updated_at AS synced_at,
    i.source_system,
    i.is_current
   FROM canonical_items i
     LEFT JOIN core.licensor licensor ON licensor.id = i.licensor_id
     LEFT JOIN core.property property ON property.id = i.property_id
     LEFT JOIN popdam_item_state state ON state.item_id = i.id
     LEFT JOIN LATERAL ( SELECT min(btrim(detail.pre_pack_code)) AS prepack_code,
            to_jsonb(array_agg(DISTINCT btrim(detail.pre_pack_code) ORDER BY (btrim(detail.pre_pack_code)))) AS prepack_codes
           FROM coldlion.item_detail detail
          WHERE detail.company_code = (i.raw ->> 'companyCode'::text) AND detail.division_code = (i.raw ->> 'divisionCode'::text) AND detail.item_no = i.item_number AND NULLIF(btrim(detail.pre_pack_code), ''::text) IS NOT NULL) prepacks ON true;

create or replace view api.pim_item_picker
with (security_invoker = true) as
 SELECT i.id AS item_id,
    i.source_system,
    i.source_id,
    i.item_number,
    i.description,
    i.raw ->> 'companyCode'::text AS company_code,
    i.raw ->> 'divisionCode'::text AS division_code,
    nc.id IS NULL AS is_current
   FROM plm.item i
     LEFT JOIN plm.item_not_current nc ON nc.id = i.id
  WHERE i.source_system = 'coldlion'::text;

create or replace view api.global_search
with (security_invoker = true) as
 SELECT 'customer'::text AS entity_type,
    customer.id,
    customer.name AS title,
    customer.domain AS subtitle,
    'core.customer'::text AS source_table,
    customer.updated_at
   FROM core.customer
UNION ALL
 SELECT 'contact'::text AS entity_type,
    contact.id,
    COALESCE(contact.full_name, concat_ws(' '::text, contact.first_name, contact.last_name), contact.email::text) AS title,
    contact.email::text AS subtitle,
    'core.contact'::text AS source_table,
    contact.updated_at
   FROM core.contact
UNION ALL
 SELECT 'product'::text AS entity_type,
    product.id,
    product.name AS title,
    product.code AS subtitle,
    'pim.product'::text AS source_table,
    product.updated_at
   FROM pim.product
UNION ALL
 SELECT 'project'::text AS entity_type,
    project.id,
    project.title AS title,
    project.status AS subtitle,
    'pim.project'::text AS source_table,
    project.updated_at
   FROM pim.project
UNION ALL
 SELECT 'opportunity'::text AS entity_type,
    opportunity.id,
    opportunity.name AS title,
    opportunity.stage AS subtitle,
    'crm.opportunity'::text AS source_table,
    opportunity.updated_at
   FROM crm.opportunity
UNION ALL
 SELECT 'asset'::text AS entity_type,
    asset.id,
    COALESCE(asset.title, asset.filename) AS title,
    asset.sku AS subtitle,
    'dam.asset'::text AS source_table,
    asset.updated_at
   FROM dam.asset
UNION ALL
 SELECT 'plm_item'::text AS entity_type,
    item.id,
    COALESCE(item.name, item.item_number) AS title,
    item.style_number AS subtitle,
    'plm.item'::text AS source_table,
    item.updated_at
   FROM plm.item
  WHERE NOT EXISTS (SELECT 1 FROM plm.item_not_current nc WHERE nc.id = item.id);

create or replace view plm.item_missing_attribution
with (security_invoker = false, security_barrier = true) as
 SELECT id,
    item_number,
    raw ->> 'companyCode'::text AS company_code,
    raw ->> 'divisionCode'::text AS division_code,
    licensor_id,
    property_id
   FROM plm.item item
  WHERE (licensor_id IS NULL OR property_id IS NULL) AND (COALESCE(raw ->> 'divisionCode'::text, ''::text) <> ALL (ARRAY['EH001'::text, 'EP001'::text])) AND plm.prepack_role(item_number, raw ->> 'companyCode'::text, raw ->> 'divisionCode'::text) IS NULL
    AND NOT EXISTS (SELECT 1 FROM plm.item_not_current nc WHERE nc.id = item.id);

CREATE OR REPLACE FUNCTION plm.refresh_style_tracker_item_bridge()
 RETURNS TABLE(inserted_count integer, updated_count integer, total_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'plm', 'core', 'extensions'
AS $function$
DECLARE
  v_before integer;
  v_after integer;
BEGIN
  SELECT count(*) INTO v_before FROM plm.style_tracker_item_bridge;

  WITH hidden_numbers AS MATERIALIZED (
    -- Item numbers that exist only as rows that are not current items.
    SELECT upper(trim(i.item_number)) AS number_norm
    FROM plm.item i LEFT JOIN plm.item_not_current nc ON nc.id = i.id
    GROUP BY upper(trim(i.item_number))
    HAVING bool_and(nc.id IS NOT NULL)
  ),
  legacy_numbered AS MATERIALIZED (
    -- A legacy ERP record of such a number is not offered to a new row (#8039).
    SELECT l.id, upper(trim(l.style_number)) AS normalized_sku, h.number_norm IS NOT NULL AS hidden
    FROM plm.legacy_erp_item_identity l
    LEFT JOIN hidden_numbers h ON h.number_norm = upper(trim(l.external_id))
  ),
  erp_matches AS (
    SELECT normalized_sku, CASE WHEN count(*) = 1 THEN min(id::text)::uuid END AS id, count(*) AS candidate_count
    FROM legacy_numbered
    WHERE NOT hidden AND normalized_sku <> ''
    GROUP BY normalized_sku
  ),
  erp_history AS (
    -- Every legacy record, for a row already linked to hidden history.
    SELECT normalized_sku, CASE WHEN count(*) = 1 THEN min(id::text)::uuid END AS id, count(*) AS candidate_count
    FROM legacy_numbered
    WHERE normalized_sku <> ''
    GROUP BY normalized_sku
  ),
  style_group_matches AS (
    SELECT upper(trim(sku)) AS normalized_sku, min(id::text)::uuid AS id, count(*) AS candidate_count
    FROM public.style_groups
    WHERE sku IS NOT NULL AND trim(sku) <> ''
    GROUP BY upper(trim(sku))
  ),
  company_matches AS (
    SELECT lower(regexp_replace(trim(name), '\s+', ' ', 'g')) AS normalized_name, min(id::text)::uuid AS id, count(*) AS candidate_count
    FROM core.customer
    WHERE name IS NOT NULL AND trim(name) <> ''
    GROUP BY lower(regexp_replace(trim(name), '\s+', ' ', 'g'))
  ),
  public_licensor_matches AS (
    SELECT lower(regexp_replace(trim(name), '\s+', ' ', 'g')) AS normalized_name, min(id::text)::uuid AS id, count(*) AS candidate_count
    FROM core.licensor
    WHERE name IS NOT NULL AND trim(name) <> ''
    GROUP BY lower(regexp_replace(trim(name), '\s+', ' ', 'g'))
  ),
  core_licensor_matches AS (
    SELECT lower(regexp_replace(trim(name), '\s+', ' ', 'g')) AS normalized_name, min(id::text)::uuid AS id, count(*) AS candidate_count
    FROM core.licensor
    WHERE name IS NOT NULL AND trim(name) <> ''
    GROUP BY lower(regexp_replace(trim(name), '\s+', ' ', 'g'))
  ),
  factory_matches AS (
    SELECT lower(regexp_replace(trim(name), '\s+', ' ', 'g')) AS normalized_name, min(id::text)::uuid AS id, count(*) AS candidate_count
    FROM core.factory
    WHERE name IS NOT NULL AND trim(name) <> ''
    GROUP BY lower(regexp_replace(trim(name), '\s+', ' ', 'g'))
  ),
  plm_item_matches AS (
    SELECT normalized_sku,
      CASE WHEN count(*) FILTER (WHERE is_current) = 1 THEN (min(id::text) FILTER (WHERE is_current))::uuid END AS id,
      count(*) FILTER (WHERE is_current) AS candidate_count,
      CASE WHEN count(*) = 1 THEN min(id::text)::uuid END AS any_id,
      count(*) AS any_count
    FROM (
      SELECT upper(trim(coalesce(style_number, item_number))) AS normalized_sku, candidate.id,
        NOT EXISTS (SELECT 1 FROM plm.item_not_current nc WHERE nc.id = candidate.id) AS is_current
      FROM plm.item AS candidate
      WHERE coalesce(style_number, item_number) IS NOT NULL AND trim(coalesce(style_number, item_number)) <> ''
    ) numbered
    GROUP BY normalized_sku
  ),
  row_values AS (
    SELECT
      r.*,
      plm.normalize_style_tracker_value('sku', r.sku) AS sku_norm,
      plm.normalize_style_tracker_value('customer', r.customer) AS customer_norm,
      plm.normalize_style_tracker_value('licensor', r.licensor) AS licensor_norm,
      plm.normalize_style_tracker_value('factory', r.default_vendor) AS factory_norm
    FROM public.style_tracker_rows r
    WHERE r.source_sheet IN ('License.Style', 'Generic.Style')
  ),
  customer_values AS (
    SELECT DISTINCT customer_norm, customer
    FROM row_values
    WHERE customer_norm IS NOT NULL
  ),
  licensor_values AS (
    SELECT DISTINCT licensor_norm, licensor
    FROM row_values
    WHERE licensor_norm IS NOT NULL
  ),
  factory_values AS (
    SELECT DISTINCT factory_norm, default_vendor
    FROM row_values
    WHERE factory_norm IS NOT NULL
  ),
  fuzzy_customers AS (
    SELECT DISTINCT ON (v.customer_norm)
      v.customer_norm,
      jsonb_build_object('target_schema', c.target_schema, 'target_table', c.target_table, 'target_id', c.target_id, 'target_label', c.target_label, 'score', c.score) AS suggestion
    FROM customer_values v
    CROSS JOIN LATERAL public.search_style_tracker_link_candidates('customer', v.customer, 1) c
    ORDER BY v.customer_norm, c.score DESC
  ),
  fuzzy_licensors AS (
    SELECT DISTINCT ON (v.licensor_norm)
      v.licensor_norm,
      jsonb_build_object('target_schema', c.target_schema, 'target_table', c.target_table, 'target_id', c.target_id, 'target_label', c.target_label, 'score', c.score) AS suggestion
    FROM licensor_values v
    CROSS JOIN LATERAL public.search_style_tracker_link_candidates('licensor', v.licensor, 1) c
    ORDER BY v.licensor_norm, c.score DESC
  ),
  fuzzy_factories AS (
    SELECT DISTINCT ON (v.factory_norm)
      v.factory_norm,
      jsonb_build_object('target_schema', c.target_schema, 'target_table', c.target_table, 'target_id', c.target_id, 'target_label', c.target_label, 'score', c.score) AS suggestion
    FROM factory_values v
    CROSS JOIN LATERAL public.search_style_tracker_link_candidates('factory', v.default_vendor, 1) c
    ORDER BY v.factory_norm, c.score DESC
  ),
  resolved AS (
    SELECT
      r.*,
      -- A row already linked to hidden history is matched as before; any other row
      -- takes neither a saved nor an automatic legacy match to a hidden number.
      CASE WHEN sku_res.resolution_type = 'canonical' AND sku_res.target_schema = 'public' AND sku_res.target_table = 'erp_items_current'
             AND (own_hidden.id IS NOT NULL OR own_erp.hidden OR NOT coalesce(saved_erp.hidden, false))
           THEN sku_res.target_id
           ELSE coalesce(CASE WHEN own_hidden.id IS NULL AND NOT coalesce(own_erp.hidden, false) THEN erp.id ELSE erp_all.id END,
                         CASE WHEN sku_res.resolution_type = 'canonical' AND sku_res.target_table = 'erp_items_current' THEN existing_bridge.erp_item_id END) END AS erp_item_id,
      CASE WHEN sku_res.resolution_type = 'canonical' AND sku_res.target_schema = 'public' AND sku_res.target_table = 'style_groups' THEN sku_res.target_id ELSE sg.id END AS style_group_id,
      CASE WHEN customer_res.resolution_type = 'canonical' AND customer_res.target_schema = 'core' AND customer_res.target_table = 'customer' THEN customer_res.target_id ELSE company.id END AS company_id,
      CASE WHEN licensor_res.resolution_type = 'canonical' AND licensor_res.target_schema = 'core' AND licensor_res.target_table = 'licensor' THEN licensor_res.target_id ELSE public_lic.id END AS public_licensor_id,
      CASE WHEN licensor_res.resolution_type = 'canonical' AND licensor_res.target_schema = 'core' AND licensor_res.target_table = 'licensor' THEN licensor_res.target_id ELSE core_lic.id END AS core_licensor_id,
      CASE WHEN factory_res.resolution_type = 'canonical' AND factory_res.target_schema = 'core' AND factory_res.target_table = 'factory' THEN factory_res.target_id ELSE factory.id END AS factory_id,
      -- A saved SKU match to a hidden item is not taken up by a new row (#8038);
      -- the row is matched as usual and an existing link is otherwise kept.
      CASE WHEN sku_res.resolution_type = 'canonical' AND sku_res.target_schema = 'plm' AND sku_res.target_table = 'item'
             AND (own_hidden.id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM plm.item_not_current nc WHERE nc.id = sku_res.target_id))
           THEN sku_res.target_id
           ELSE coalesce(CASE WHEN own_hidden.id IS NULL THEN plm_item.id ELSE plm_item.any_id END, content_item.id,
                         CASE WHEN sku_res.resolution_type = 'canonical' AND sku_res.target_table = 'item' THEN existing_bridge.plm_item_id END) END AS plm_item_id,
      sku_res.local_value AS local_sku_value,
      customer_res.local_value AS local_customer_value,
      licensor_res.local_value AS local_licensor_value,
      factory_res.local_value AS local_factory_value,
      coalesce(CASE WHEN own_hidden.id IS NULL AND NOT coalesce(own_erp.hidden, false) THEN erp.candidate_count ELSE erp_all.candidate_count END, 0) AS erp_candidates,
      coalesce(sg.candidate_count, 0) AS style_group_candidates,
      coalesce(company.candidate_count, 0) AS company_candidates,
      coalesce(public_lic.candidate_count, 0) AS public_licensor_candidates,
      coalesce(core_lic.candidate_count, 0) AS core_licensor_candidates,
      coalesce(factory.candidate_count, 0) AS factory_candidates,
      coalesce(nullif(content_item.candidate_count, 0), CASE WHEN own_hidden.id IS NULL THEN plm_item.candidate_count ELSE plm_item.any_count END, 0) AS plm_item_candidates,
      fuzzy_customer.suggestion AS fuzzy_customer_suggestion,
      fuzzy_licensor.suggestion AS fuzzy_licensor_suggestion,
      fuzzy_factory.suggestion AS fuzzy_factory_suggestion
    FROM row_values r
    LEFT JOIN erp_matches erp ON erp.normalized_sku = r.sku_norm
    LEFT JOIN erp_history erp_all ON erp_all.normalized_sku = r.sku_norm
    LEFT JOIN style_group_matches sg ON sg.normalized_sku = r.sku_norm
    LEFT JOIN company_matches company ON company.normalized_name = r.customer_norm
    LEFT JOIN public_licensor_matches public_lic ON public_lic.normalized_name = r.licensor_norm
    LEFT JOIN core_licensor_matches core_lic ON core_lic.normalized_name = r.licensor_norm
    LEFT JOIN factory_matches factory ON factory.normalized_name = r.factory_norm
    LEFT JOIN plm_item_matches plm_item ON plm_item.normalized_sku = r.sku_norm
    LEFT JOIN plm.style_tracker_item_bridge existing_bridge ON existing_bridge.style_tracker_row_id = r.id
    LEFT JOIN plm.item_not_current own_hidden ON own_hidden.id = existing_bridge.plm_item_id
    LEFT JOIN plm.legacy_erp_item_identity existing_erp ON existing_erp.id = existing_bridge.erp_item_id
    LEFT JOIN legacy_numbered own_erp ON own_erp.id = existing_bridge.erp_item_id
    LEFT JOIN LATERAL (
      WITH scored AS (
        SELECT p.id,
          ((nullif(trim(existing_erp.item_description), '') is not null and upper(trim(existing_erp.item_description)) = upper(trim(p.description)))::int +
           (nullif(trim(existing_erp.mg01_code), '') is not null and upper(trim(existing_erp.mg01_code)) = upper(trim(p.raw ->> 'merchGroup01')))::int +
           (nullif(trim(existing_erp.mg02_code), '') is not null and upper(trim(existing_erp.mg02_code)) = upper(trim(p.raw ->> 'merchGroup02')))::int +
           (nullif(trim(existing_erp.mg03_code), '') is not null and upper(trim(existing_erp.mg03_code)) = upper(trim(p.raw ->> 'merchGroup03')))::int +
           (nullif(trim(existing_erp.mg04_code), '') is not null and upper(trim(existing_erp.mg04_code)) = upper(trim(p.raw ->> 'merchGroup04')))::int +
           (nullif(trim(existing_erp.mg05_code), '') is not null and upper(trim(existing_erp.mg05_code)) = upper(trim(p.raw ->> 'merchGroup05')))::int +
           (nullif(trim(existing_erp.mg06_code), '') is not null and upper(trim(existing_erp.mg06_code)) = upper(trim(p.raw ->> 'merchGroup06')))::int) AS score
        FROM plm.item p
        WHERE existing_erp.id is not null
          AND (own_hidden.id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM plm.item_not_current nc WHERE nc.id = p.id))
          AND upper(trim(p.item_number)) = upper(trim(existing_erp.external_id))
      ), ranked AS (
        SELECT id, score, dense_rank() over (order by score desc) AS score_rank
        FROM scored
      )
      SELECT CASE WHEN count(*) = 1 AND max(score) > 0 THEN min(id::text)::uuid END AS id,
             CASE WHEN max(score) > 0 THEN count(*)::bigint ELSE 0::bigint END AS candidate_count
      FROM ranked
      WHERE score_rank = 1
    ) content_item ON CASE WHEN own_hidden.id IS NULL THEN plm_item.candidate_count ELSE plm_item.any_count END > 1
    LEFT JOIN plm.style_tracker_value_resolution sku_res ON sku_res.field_key = 'sku' AND sku_res.normalized_value = r.sku_norm
    LEFT JOIN legacy_numbered saved_erp ON sku_res.target_table = 'erp_items_current' AND saved_erp.id = sku_res.target_id
    LEFT JOIN plm.style_tracker_value_resolution customer_res ON customer_res.field_key = 'customer' AND customer_res.normalized_value = r.customer_norm
    LEFT JOIN plm.style_tracker_value_resolution licensor_res ON licensor_res.field_key = 'licensor' AND licensor_res.normalized_value = r.licensor_norm
    LEFT JOIN plm.style_tracker_value_resolution factory_res ON factory_res.field_key = 'factory' AND factory_res.normalized_value = r.factory_norm
    LEFT JOIN fuzzy_customers fuzzy_customer ON fuzzy_customer.customer_norm = r.customer_norm AND company.id IS NULL AND customer_res.id IS NULL
    LEFT JOIN fuzzy_licensors fuzzy_licensor ON fuzzy_licensor.licensor_norm = r.licensor_norm AND public_lic.id IS NULL AND core_lic.id IS NULL AND licensor_res.id IS NULL
    LEFT JOIN fuzzy_factories fuzzy_factory ON fuzzy_factory.factory_norm = r.factory_norm AND factory.id IS NULL AND factory_res.id IS NULL
  ),
  upserted AS (
    INSERT INTO plm.style_tracker_item_bridge (
      style_tracker_row_id,
      source_workbook_id,
      source_sheet,
      source_row_number,
      tracker_type,
      sku,
      description,
      customer_name,
      designer_name,
      commissioned,
      upc,
      customer_sku,
      licensor_name,
      license_status,
      royalty,
      concept_status,
      pre_production_status,
      production_status,
      default_vendor_name,
      discontinued,
      notes,
      erp_item_id,
      style_group_id,
      company_id,
      public_licensor_id,
      core_licensor_id,
      factory_id,
      plm_item_id,
      match_status,
      match_confidence,
      match_notes,
      raw_row_data,
      last_matched_at
    )
    SELECT
      id,
      source_workbook_id,
      source_sheet,
      source_row_number,
      tracker_type,
      sku,
      description,
      customer,
      designer,
      commissioned,
      upc,
      customer_sku,
      licensor,
      license_status,
      royalty,
      concept_status,
      pre_production_status,
      production_status,
      default_vendor,
      discontinued,
      notes,
      erp_item_id,
      style_group_id,
      company_id,
      public_licensor_id,
      core_licensor_id,
      factory_id,
      plm_item_id,
      CASE
        WHEN greatest(erp_candidates, style_group_candidates, company_candidates, public_licensor_candidates, core_licensor_candidates, factory_candidates, plm_item_candidates) > 1
          THEN 'needs_review'
        WHEN fuzzy_customer_suggestion IS NOT NULL OR fuzzy_licensor_suggestion IS NOT NULL OR fuzzy_factory_suggestion IS NOT NULL
          THEN 'needs_review'
        WHEN erp_item_id IS NOT NULL OR style_group_id IS NOT NULL OR company_id IS NOT NULL OR public_licensor_id IS NOT NULL OR core_licensor_id IS NOT NULL OR factory_id IS NOT NULL OR plm_item_id IS NOT NULL
          THEN CASE WHEN erp_item_id IS NOT NULL OR style_group_id IS NOT NULL OR plm_item_id IS NOT NULL THEN 'matched' ELSE 'partial' END
        WHEN local_sku_value IS NOT NULL OR local_customer_value IS NOT NULL OR local_licensor_value IS NOT NULL OR local_factory_value IS NOT NULL
          THEN 'partial'
        ELSE 'unmatched'
      END,
      CASE
        WHEN greatest(erp_candidates, style_group_candidates, company_candidates, public_licensor_candidates, core_licensor_candidates, factory_candidates, plm_item_candidates) > 1
          THEN 'conflict'
        WHEN fuzzy_customer_suggestion IS NOT NULL OR fuzzy_licensor_suggestion IS NOT NULL OR fuzzy_factory_suggestion IS NOT NULL
          THEN 'possible'
        WHEN erp_item_id IS NOT NULL OR style_group_id IS NOT NULL OR plm_item_id IS NOT NULL
          THEN 'probable'
        WHEN company_id IS NOT NULL OR public_licensor_id IS NOT NULL OR core_licensor_id IS NOT NULL OR factory_id IS NOT NULL
          THEN 'possible'
        ELSE 'possible'
      END,
      jsonb_strip_nulls(jsonb_build_object(
        'erp_candidates', erp_candidates,
        'style_group_candidates', style_group_candidates,
        'company_candidates', company_candidates,
        'public_licensor_candidates', public_licensor_candidates,
        'core_licensor_candidates', core_licensor_candidates,
        'factory_candidates', factory_candidates,
        'plm_item_candidates', plm_item_candidates,
        'fuzzy', jsonb_strip_nulls(jsonb_build_object(
          'customer', fuzzy_customer_suggestion,
          'licensor', fuzzy_licensor_suggestion,
          'factory', fuzzy_factory_suggestion
        )),
        'master_data_values', jsonb_strip_nulls(jsonb_build_object(
          'sku', local_sku_value,
          'customer', local_customer_value,
          'licensor', local_licensor_value,
          'factory', local_factory_value
        ))
      )),
      row_data,
      now()
    FROM resolved
    ON CONFLICT (style_tracker_row_id) DO UPDATE SET
      source_workbook_id = EXCLUDED.source_workbook_id,
      source_sheet = EXCLUDED.source_sheet,
      source_row_number = EXCLUDED.source_row_number,
      tracker_type = EXCLUDED.tracker_type,
      sku = EXCLUDED.sku,
      description = EXCLUDED.description,
      customer_name = EXCLUDED.customer_name,
      designer_name = EXCLUDED.designer_name,
      commissioned = EXCLUDED.commissioned,
      upc = EXCLUDED.upc,
      customer_sku = EXCLUDED.customer_sku,
      licensor_name = EXCLUDED.licensor_name,
      license_status = EXCLUDED.license_status,
      royalty = EXCLUDED.royalty,
      concept_status = EXCLUDED.concept_status,
      pre_production_status = EXCLUDED.pre_production_status,
      production_status = EXCLUDED.production_status,
      default_vendor_name = EXCLUDED.default_vendor_name,
      discontinued = EXCLUDED.discontinued,
      notes = EXCLUDED.notes,
      erp_item_id = coalesce(plm.style_tracker_item_bridge.erp_item_id, EXCLUDED.erp_item_id),
      style_group_id = EXCLUDED.style_group_id,
      company_id = EXCLUDED.company_id,
      public_licensor_id = EXCLUDED.public_licensor_id,
      core_licensor_id = EXCLUDED.core_licensor_id,
      factory_id = EXCLUDED.factory_id,
      plm_item_id = coalesce(plm.style_tracker_item_bridge.plm_item_id, EXCLUDED.plm_item_id),
      match_status = EXCLUDED.match_status,
      match_confidence = EXCLUDED.match_confidence,
      match_notes = EXCLUDED.match_notes,
      raw_row_data = EXCLUDED.raw_row_data,
      last_matched_at = EXCLUDED.last_matched_at
    RETURNING (xmax = 0)::integer AS inserted_flag
  )
  SELECT
    coalesce(sum(inserted_flag), 0)::integer,
    (count(*) - coalesce(sum(inserted_flag), 0))::integer,
    count(*)::integer
  INTO inserted_count, updated_count, total_count
  FROM upserted;

  SELECT count(*) INTO v_after FROM plm.style_tracker_item_bridge;
  inserted_count := greatest(v_after - v_before, 0);

  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_new_items_into_style_tracker(p_dry_run boolean DEFAULT false, p_cutoff timestamp with time zone DEFAULT '2026-10-27 20:00:00-04'::timestamp with time zone)
 RETURNS TABLE(eligible_count integer, inserted_count integer, deferred_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'plm', 'pg_catalog'
AS $function$
declare
  -- p_cutoff: 2026-10-28T00:00:00Z, the first nightly after promotion. Items first seen
  -- in the item master before this timestamp keep today's manual/add-row process by
  -- owner decision (#4909). #4974 exposes it as a parameter for the one-time
  -- pre-cutoff sweep only; the default is unchanged and the cron backstop uses it.
  v_max_rows integer := 500;
  v_eligible integer;
  v_deferred integer;
  v_next_row_number integer;
  v_next_generic_row_number integer;
  v_masters_fetched_at timestamptz;
begin
  -- Assortment evidence clock (#4956, hardened #4974 review round 1 H2): only a
  -- FULL masters projection ('coldlion-landing sync-masters', which pulls every
  -- item's details) may clear a rowless item. The item-sweep delta lands rows too
  -- but is per-item and partial — its runs must not advance this clock, or a
  -- transiently-failed assortment pull would be wrongly cleared by the next delta
  -- landing some other item.
  select max(finished_at) into v_masters_fetched_at
    from coldlion.sync_run
   where endpoint = '/itemDetails'
     and requested_by = 'coldlion-landing sync-masters'
     and status = 'succeeded';

  -- One candidate per normalized SKU: DISTINCT ON picks the oldest plm.item, so two new
  -- plm.item rows sharing upper(btrim(sku)) in one run cannot insert two tracker rows.
  with deduped as (
    select distinct on (upper(btrim(coalesce(i.style_number, i.item_number))))
           i.id as plm_item_id,
           btrim(coalesce(i.style_number, i.item_number)) as sku_value,
           i.created_at,
           coalesce(nullif(i.raw ->> 'itemDesc', ''), nullif(i.raw ->> 'itemDisplayDesc', ''), nullif(i.description, '')) as desc_value,
           lic.name as licensor_value,
           case lower(btrim(i.raw ->> 'itemDiscontinued'))
             when 'y' then true when 'true' then true when 't' then true when '1' then true
             when 'n' then false when 'false' then false when 'f' then false when '0' then false
             else null
           end as discontinued_value,
           nullif(i.raw ->> 'itemNote', '') as notes_value,
           jsonb_strip_nulls(jsonb_build_object(
             'origin', 'plm_item_autoflow',
             'coldlion_created_by', nullif(i.raw ->> 'createdUser', ''),
             'coldlion_created_at', nullif(i.raw ->> 'createdTime', ''),
             'coldlion_division', nullif(i.raw ->> 'divisionCode', ''),
             'coldlion_vendor_code', nullif(i.raw ->> 'vendorCode', ''),
             'coldlion_royalty_code', nullif(i.raw ->> 'royaltyCode', ''),
             'coldlion_size_range', nullif(i.raw ->> 'sizeRangeCode', '')
           )) as row_data_value
    from plm.item i
    left join core.licensor lic on lic.id = i.licensor_id
    where i.created_at >= p_cutoff
      and not exists (select 1 from plm.item_not_current nc where nc.id = i.id)
      and coalesce(btrim(i.style_number), btrim(i.item_number)) <> ''
      and not exists (
        select 1 from public.style_tracker_rows r
        where upper(btrim(r.sku)) = upper(btrim(coalesce(i.style_number, i.item_number)))
      )
      and not exists (
        select 1 from plm.style_tracker_item_bridge b
        where b.plm_item_id = i.id
      )
      -- #4956 assortment skip, half 1: a marked head is never eligible. The live
      -- parent marker is the head's own pre_pack_code; components carry none.
      and not exists (
        select 1
        from coldlion.item_detail d
        where d.company_code = i.raw ->> 'companyCode'
          and d.division_code = i.raw ->> 'divisionCode'
          and btrim(d.item_no) = btrim(coalesce(nullif(btrim(i.style_number), ''), btrim(i.item_number)))
          and nullif(btrim(d.pre_pack_code), '') is not null
      )
      -- #4956 assortment skip, half 2: without an itemDetails row the item is
      -- undecided, not cleared. Decide it only once a masters projection has
      -- completed after the item landed; items ColdLion never details pass this
      -- gate as soon as any projection has run past their landing time.
      and (
        exists (
          select 1
          from coldlion.item_detail d
          where d.company_code = i.raw ->> 'companyCode'
            and d.division_code = i.raw ->> 'divisionCode'
            and btrim(d.item_no) = btrim(coalesce(nullif(btrim(i.style_number), ''), btrim(i.item_number)))
        )
        or i.created_at <= v_masters_fetched_at
      )
    order by upper(btrim(coalesce(i.style_number, i.item_number))), i.created_at, i.id
  )
  select count(*) into v_eligible from deduped;

  v_deferred := greatest(0, v_eligible - v_max_rows);
  if v_deferred > 0 then
    raise warning 'sync_new_items_into_style_tracker: % eligible items exceed the % row cap; % deferred to the next run',
      v_eligible, v_max_rows, v_deferred;
  end if;

  if p_dry_run then
    eligible_count := v_eligible;
    inserted_count := 0;
    deferred_count := v_deferred;
    return next;
    return;
  end if;

  select coalesce(max(source_row_number), 2) + 1 into v_next_row_number
  from public.style_tracker_rows
  where source_workbook_id = '1ZL6cEwydC0cWSGP2I92uILn1ixILr_qAeDfDfD6F214'
    and source_sheet = 'License.Style';

  -- Owner direction 2026-10-29: EH001 is the one generic division; CW001 and SP001 are licensed.
  select coalesce(max(source_row_number), 2) + 1 into v_next_generic_row_number
  from public.style_tracker_rows
  where source_workbook_id = '1ZL6cEwydC0cWSGP2I92uILn1ixILr_qAeDfDfD6F214'
    and source_sheet = 'Generic.Style';

  with deduped as (
    select distinct on (upper(btrim(coalesce(i.style_number, i.item_number))))
           i.id as plm_item_id,
           btrim(coalesce(i.style_number, i.item_number)) as sku_value,
           i.created_at,
           coalesce(nullif(i.raw ->> 'itemDesc', ''), nullif(i.raw ->> 'itemDisplayDesc', ''), nullif(i.description, '')) as desc_value,
           lic.name as licensor_value,
           case lower(btrim(i.raw ->> 'itemDiscontinued'))
             when 'y' then true when 'true' then true when 't' then true when '1' then true
             when 'n' then false when 'false' then false when 'f' then false when '0' then false
             else null
           end as discontinued_value,
           nullif(i.raw ->> 'itemNote', '') as notes_value,
           jsonb_strip_nulls(jsonb_build_object(
             'origin', 'plm_item_autoflow',
             'coldlion_created_by', nullif(i.raw ->> 'createdUser', ''),
             'coldlion_created_at', nullif(i.raw ->> 'createdTime', ''),
             'coldlion_division', nullif(i.raw ->> 'divisionCode', ''),
             'coldlion_vendor_code', nullif(i.raw ->> 'vendorCode', ''),
             'coldlion_royalty_code', nullif(i.raw ->> 'royaltyCode', ''),
             'coldlion_size_range', nullif(i.raw ->> 'sizeRangeCode', '')
           )) as row_data_value,
           coalesce((i.raw ->> 'divisionCode') = 'EH001', false) as is_generic
    from plm.item i
    left join core.licensor lic on lic.id = i.licensor_id
    where i.created_at >= p_cutoff
      and not exists (select 1 from plm.item_not_current nc where nc.id = i.id)
      and coalesce(btrim(i.style_number), btrim(i.item_number)) <> ''
      and not exists (
        select 1 from public.style_tracker_rows r
        where upper(btrim(r.sku)) = upper(btrim(coalesce(i.style_number, i.item_number)))
      )
      and not exists (
        select 1 from plm.style_tracker_item_bridge b
        where b.plm_item_id = i.id
      )
      -- #4956 assortment skip, half 1 (identical to the counting CTE above).
      and not exists (
        select 1
        from coldlion.item_detail d
        where d.company_code = i.raw ->> 'companyCode'
          and d.division_code = i.raw ->> 'divisionCode'
          and btrim(d.item_no) = btrim(coalesce(nullif(btrim(i.style_number), ''), btrim(i.item_number)))
          and nullif(btrim(d.pre_pack_code), '') is not null
      )
      -- #4956 assortment skip, half 2 (identical to the counting CTE above).
      and (
        exists (
          select 1
          from coldlion.item_detail d
          where d.company_code = i.raw ->> 'companyCode'
            and d.division_code = i.raw ->> 'divisionCode'
            and btrim(d.item_no) = btrim(coalesce(nullif(btrim(i.style_number), ''), btrim(i.item_number)))
        )
        or i.created_at <= v_masters_fetched_at
      )
    order by upper(btrim(coalesce(i.style_number, i.item_number))), i.created_at, i.id
  ),
  capped as (
    select plm_item_id, sku_value, created_at, desc_value, licensor_value,
           discontinued_value, notes_value, row_data_value, is_generic
    from deduped
    order by created_at, plm_item_id
    limit v_max_rows
  )
  insert into public.style_tracker_rows (
    source_workbook_id, source_sheet, source_row_number, tracker_type, sku,
    description, licensor, discontinued, notes, row_data
  )
  select
    '1ZL6cEwydC0cWSGP2I92uILn1ixILr_qAeDfDfD6F214',
    case when c.is_generic then 'Generic.Style' else 'License.Style' end,
    case when c.is_generic then v_next_generic_row_number else v_next_row_number end
      + row_number() over (partition by c.is_generic order by c.created_at, c.plm_item_id) - 1,
    case when c.is_generic then 'generic' else 'licensed' end,
    c.sku_value,
    c.desc_value,
    c.licensor_value,
    c.discontinued_value,
    c.notes_value,
    c.row_data_value
  from capped c;

  get diagnostics inserted_count = row_count;

  -- Link the new rows through the existing, already-reviewed matcher: unique
  -- upper(trim(sku)) = upper(trim(coalesce(style_number, item_number))) wins, ambiguous
  -- SKUs stay unmatched for manual linking, exactly like hand-added rows. The refresh is
  -- a full-tracker reconcile, so skip it on zero-insert nights.
  if inserted_count > 0 then
    perform plm.refresh_style_tracker_item_bridge();
  end if;

  -- #5058: a ColdLion-linked line's description is ColdLion's full description,
  -- never a local edit. Re-assert it every run so ColdLion changes flow in; the
  -- first overwritten local value is kept in row_data for recovery.
  update public.style_tracker_rows r
       set description = src.full_desc,
           row_data = case
             when r.description is null or r.row_data ? 'pre_coldlion_description' then r.row_data
             else coalesce(r.row_data, '{}'::jsonb) || jsonb_build_object('pre_coldlion_description', r.description)
           end
      from (
        select b.style_tracker_row_id,
               coalesce(nullif(i.raw ->> 'itemDesc', ''), nullif(i.raw ->> 'itemDisplayDesc', ''), nullif(i.description, '')) as full_desc
          from plm.style_tracker_item_bridge b
          join plm.item i on i.id = b.plm_item_id
         where i.source_system = 'coldlion'
      ) src
     where src.style_tracker_row_id = r.id
       and src.full_desc is not null
       and r.description is distinct from src.full_desc;

  eligible_count := v_eligible;
  deferred_count := v_deferred;
  return next;
end;
$function$;
