-- =====================================================================================
-- Label the character choices loaded by 20261226165301 as coming from the licensor's portal.
-- Work issue popcre/shared-db#8284; review finding popcre/shared-db#8287.
-- derived-from: 20261226165301
--
-- That load used source 'past_submission', but the names come from the Warner product
-- catalogue, not from a past form. The table had no value for that; it now accepts
-- 'licensor_portal', the value plm.property_character_candidates already returns for
-- portal names. The suggestion job still sends every such character to a person.
--
-- ROLLBACK (forward fix): set those rows back to 'past_submission', then restore the old check.
-- =====================================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table plm.property_character_pick
  drop constraint if exists property_character_pick_source_chk;
alter table plm.property_character_pick
  add constraint property_character_pick_source_chk
    check (source in ('licensing_team', 'past_submission', 'licensor_portal'));

update plm.property_character_pick
set source = 'licensor_portal', updated_at = now()
where licensor_site = 'wb'
  and source = 'past_submission'
  and source_note = 'Warner product catalogue (designflow-frontend#836, 2026-12-24)';

commit;
