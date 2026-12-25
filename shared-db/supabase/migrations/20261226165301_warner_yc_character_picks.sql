-- =====================================================================================
-- Load the missing character choices for one Warner property from our own Warner catalogue.
-- Work issue popcre/shared-db#8284, for popcre/designflow-frontend#836.
--
-- The property was added on 2026-12-19, after the character lists were loaded, so its styles
-- get status no_list and no suggestion. The names already sit in
-- plm.wb_property_character_normalized (direct Warner product catalogue). They are copied by
-- rule, never typed here. "No Reportable Elements" is a filing choice, not a character.
--
-- Rows only; no structure changes. Staff confirm every suggestion. An environment without the
-- property or the catalogue rows gets nothing. Existing rows are never touched.
--
-- ROLLBACK (forward fix): set is_active = false on rows with this property_id and
-- source_note 'Warner product catalogue (designflow-frontend#836, 2026-12-24)'.
-- =====================================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

insert into plm.property_character_pick
  (property_id, role, prompt_name, licensor_site, site_property_id, site_property_name,
   site_character_id, site_character_name, source, source_note)
select p.id, 'character', w.character_label, 'wb', w.property_source_id, w.property_label,
       w.character_source_id, w.character_label, 'past_submission',
       'Warner product catalogue (designflow-frontend#836, 2026-12-24)'
from core.property p
join plm.wb_property_character_normalized w
  on w.property_source_id = '2cd30294-85b9-4f3e-9886-9872d2f390d4'
where p.id = 'eb4e411e-f01d-4ab1-885b-587a1928c34d'
  and p.code = 'YC'
  and w.evidence_type = 'direct_warner_product_catalogue'
  and nullif(btrim(w.character_label), '') is not null
  and lower(btrim(w.character_label)) <> 'no reportable elements'
on conflict on constraint property_character_pick_path_key do nothing;

commit;
