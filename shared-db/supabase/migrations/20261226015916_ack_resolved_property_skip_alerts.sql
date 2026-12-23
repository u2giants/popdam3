-- Work issue popcre/shared-db#6854 (version 20261226015916). DATA ONLY, no structure, permission, policy or trigger change.
-- Acknowledges the three open 'coldlion_core_property_sync' skip alerts whose codes are now resolved.
-- Without this the newest open row is reported again as a new issue every time the old one is closed
-- (tools/report-coldlion-property-skip-alert.mjs reads every unacknowledged row).
-- A code is resolved when either
--   * it is not an active MG06 value in a licensed division. MG06 means Property only in CW001 and
--     SP001 (owner ruling 6.42), so an EH001-only code such as BNK never needed a property; or
--   * it has an active core.property under its expected licensor (codes are unique only per licensor).
-- A row with any unresolved code stays open. Uses the audited acknowledgement function, which only
-- appends to the row. A database without these rows does nothing.

set lock_timeout = '5s';
set statement_timeout = '60s';

select plm.acknowledge_taxonomy_sync_alert(
         a.id,
         jsonb_build_object(
           'actor_type', 'automation',
           'actor', 'shared-db migration 20261226015916',
           'on_behalf_of', 'shared-db maintainers',
           'reason', 'Each code has an active shared property under its licensor, or is not an active MG06 value in a licensed division.',
           'evidence', 'popcre/shared-db#6854; owner request of 2026-12-22 to resolve open issues'))
  from plm.taxonomy_sync_alert a
 where a.id in ('608529fc-e9e9-40d6-98d0-4324bb195958',
                'a99d7e9f-a0e7-4621-bbb8-c18f16cfa04b',
                '394e5efc-f6b1-40ae-b303-f07110da3fb5')
   and a.source_name = 'coldlion_core_property_sync'
   and a.acknowledged_at is null
   and not exists (
         select 1
           from jsonb_array_elements_text(a.payload->'codes') as c(code)
          where exists (select 1 from coldlion.merch_group_detail d
                         where d.company_code = 'EDGEHOME' and d.division_code in ('CW001', 'SP001')
                           and d.mg_type_code = '06' and d.mg_code = c.code and d.active = 'Y')
            and not exists (
                  select 1
                    from (values ('DBD', 'DAB'), ('DBU', 'DAB'), ('DMB', 'DAB'), ('DMU', 'DAB'),
                                 ('DBR', 'DFD'), ('DFD', 'DFD'), ('DMG', 'DFD'),
                                 ('DCR', 'DMC'), ('DHM', 'DMC'), ('DMT', 'DMC'), ('DPB', 'DMC'),
                                 ('DCA', 'DCV'), ('DET', 'DGM'), ('DFB', 'DGM'),
                                 ('PF', 'PF'), ('SBR', 'SB'), ('ME', 'DY')) as e(code, licensor_code)
                    join core.licensor l on l.code = e.licensor_code
                    join core.property p on p.licensor_id = l.id and p.code = e.code and p.status = 'active'
                   where e.code = c.code));
