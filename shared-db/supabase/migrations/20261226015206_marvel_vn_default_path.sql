-- Work issue popcre/shared-db#7941 (version 20261226015206). popcre/designflow-frontend#836.
-- The Marvel VN default path named a portal property whose only entry is marked do not use.
-- The licensing team files these styles under the entry below (Ilona Kereki, 2026-12-21).
-- One row. Idempotent. Names come from the plm.opa_property_character scrape at apply time.
-- Rollback: set the row whose source_evidence ends with '#7941' back to property 637 with no character.
update core.property_site_path psp
   set site_property_id = o.licensed_property_id::text,
       site_property_name = o.property_name,
       site_character_id = o.character_id::text,
       site_character_name = o.character_name,
       source_evidence = psp.source_evidence || ' | was property 637, retired entry; licensing team answer 2026-12-21 #7941'
  from core.property p, core.licensor l, plm.opa_property_character o
 where p.id = psp.property_id and l.id = p.licensor_id
   and l.code = 'MV' and p.code = 'VN'
   and psp.licensor_site = 'disney_opa' and psp.is_current and psp.site_property_id = '637'
   and o.licensed_property_id = 635 and o.character_id = 518034271;
