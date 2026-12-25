-- derived-from: none
-- Repair the rows behind the last three unverified data rules, then verify them
-- (#8165, steps 3 to 5).
--
-- 1. core.taxonomy_source_ref: rows written before #2355 have no first-seen and no
--    last-seen date. Both are filled from evidence, never from today's date:
--      first_seen_at = created_at. The column means "when this source assertion was
--        first recorded", and its own comment names created_at for these rows. Every
--        other row already follows that rule.
--      last_seen_at = the latest date the source's own landing row was still seen, when
--        that is later than created_at; otherwise created_at.
--    Only the two date columns change, so the last-seen trigger, which fires on the
--    source-facing columns, does not record a false sighting.
-- 2. plm.art_piece_attachment: two rows (an image and its thumbnail) point at art piece
--    790, which no longer exists. The same art was entered again as art piece 1404, with
--    the same source file name and a byte-identical thumbnail. They are re-linked to it.
--    A database without that evidence is left alone.
--
-- Every original row is kept in archive first, next to the new value and the evidence.
-- No taxonomy record and no attachment is deleted.
--
-- Rollback: copy the original columns back from the two archive tables. The three
-- rules must first be replaced by NOT VALID ones that allow the old rows.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

-- Hold writers, not readers, so no row can change between the copy and the repair.
lock table core.taxonomy_source_ref, plm.art_piece_attachment in share row exclusive mode;

create table archive.taxonomy_source_ref_dates_8165 as
select r.*,
       coalesce(r.first_seen_at, r.created_at) as new_first_seen_at,
       coalesce(r.last_seen_at,
                greatest(r.first_seen_at, r.created_at, e.landing_last_seen_at)) as new_last_seen_at,
       'created_at'::text as first_seen_basis,
       case when e.landing_last_seen_at > r.created_at then e.landing_table
            else 'created_at' end as last_seen_basis,
       e.landing_first_seen_at,
       e.landing_last_seen_at,
       now() as repaired_at
  from core.taxonomy_source_ref r
  left join lateral (
    select 'ingest.raw_record'::text as landing_table,
           min(l.imported_at) as landing_first_seen_at, max(l.imported_at) as landing_last_seen_at
      from ingest.raw_record l
     where r.source_system = 'designflow_plm'
       and l.source_system = r.source_system
       and l.source_table = r.source_table
       and l.source_id = r.source_id
    having count(*) > 0
    union all
    select 'plm.opa_property', l.first_seen_at, l.last_seen_at
      from plm.opa_property l
     where r.source_system = 'disney_opa' and r.source_table = 'plm.opa_property'
       and l.licensed_property_id::text = r.source_id
    union all
    select 'plm.wb_property', min(l.first_seen_at), max(l.last_seen_at)
      from plm.wb_property l
     where r.source_system = 'warner_product_catalogue' and r.source_table = 'plm.wb_property'
       and l.source_namespace = r.source_system
       and l.source_id = r.source_id
    having count(*) > 0
    union all
    select 'coldlion.merch_group_detail', min(l.first_seen_at), max(l.last_seen_at)
      from coldlion.merch_group_detail l
     where r.source_system = 'coldlion' and r.source_table = 'merchGroupDetails'
       and concat_ws('/', btrim(l.company_code), btrim(l.division_code),
                     btrim(l.mg_type_code), btrim(l.mg_code)) = r.source_id
    having count(*) > 0
  ) e on true
 where r.first_seen_at is null or r.last_seen_at is null;

create table archive.art_piece_attachment_relink_8165 as
select a.*,
       p.id as new_art_piece_id,
       'Art piece 790 is gone. 1404 is the same art entered again: same source file name, same image size, byte-identical thumbnail.'::text as evidence,
       now() as repaired_at
  from plm.art_piece_attachment a
  join dflow_prod.art_piece p on p.id = 1404
  join dflow_prod.art_piece_attachment b
    on b.art_piece_id = p.id
   and b.display_type = a.display_type
   and regexp_replace(b.file_name, '^(images|thumbs)-[0-9]+-', '')
     = regexp_replace(a.file_name, '^(images|thumbs)-[0-9]+-', '')
 where a.id in (1559, 1560)
   and a.art_piece_id = 790
   and not exists (select 1 from dflow_prod.art_piece x where x.id = a.art_piece_id);

alter table archive.taxonomy_source_ref_dates_8165 add primary key (id);
alter table archive.art_piece_attachment_relink_8165 add primary key (id);

revoke all on archive.taxonomy_source_ref_dates_8165, archive.art_piece_attachment_relink_8165
  from public, anon, authenticated, service_role;
grant select on archive.taxonomy_source_ref_dates_8165, archive.art_piece_attachment_relink_8165
  to ai_readonly_reader;
comment on table archive.taxonomy_source_ref_dates_8165 is
  'Original core.taxonomy_source_ref rows that had no first-seen or last-seen date, with the date given to each and the evidence used (#8165).';
comment on table archive.art_piece_attachment_relink_8165 is
  'Original plm.art_piece_attachment rows that pointed at a missing art piece, with the art piece they were re-linked to and why (#8165).';

update core.taxonomy_source_ref r
   set first_seen_at = a.new_first_seen_at,
       last_seen_at = a.new_last_seen_at
  from archive.taxonomy_source_ref_dates_8165 a
 where r.id = a.id;

update plm.art_piece_attachment r
   set art_piece_id = a.new_art_piece_id
  from archive.art_piece_attachment_relink_8165 a
 where r.id = a.id;

-- Each of these reads every row and stops the whole change if one still breaks the rule.
alter table core.taxonomy_source_ref validate constraint taxonomy_source_ref_first_seen_present;
alter table core.taxonomy_source_ref validate constraint taxonomy_source_ref_last_seen_present;
-- Production and preview have this key; a database rebuilt from these files alone does not.
do $art$
begin
  if exists (select 1 from pg_constraint
              where conrelid = 'plm.art_piece_attachment'::regclass
                and conname = 'art_piece_attachment_art_piece_id_fkey') then
    alter table plm.art_piece_attachment validate constraint art_piece_attachment_art_piece_id_fkey;
  end if;
end
$art$;

comment on column core.taxonomy_source_ref.first_seen_at is
  'When this source assertion was first recorded. Never moves forward and never null. Rows that predate issue #2355 were given created_at (#8165).';
comment on column core.taxonomy_source_ref.last_seen_at is
  'When the source most recently still asserted this. Advanced to now() by core.bump_taxonomy_source_ref_last_seen, whose trigger fires only on an update that re-supplies the source-facing columns, so an importer upserting only entity_id keeps it honest without naming it while a metadata-only correction is not logged as a sighting. Not advanced when the caller supplies a value of its own, and not advanced by an update that sets missing_since -- recording an absence is not a sighting. Never null: rows that predate issue #2355 were given the last date their source landing row was seen, else created_at (#8165).';

commit;
