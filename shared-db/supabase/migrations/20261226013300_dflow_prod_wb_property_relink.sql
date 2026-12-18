-- Claim (see PR "Work issue" line). DATA ONLY, PRODUCTION SCHEMA dflow_prod, no structure change.
-- Put the 25 active DC and Harry Potter properties (50 rows: CW001 + SP001) back under the Warner Bros
-- licensor row. They sit under the retired DC / HARRY POTTER licensor rows, which ColdLion has switched
-- off, so no one can choose them in a style review (popcre/designflow-item-master#381, review 28).
-- Rule: docs/decisions/2026-11-01-dc-harry-potter-under-warner-bros.md (6.34). core.property already
-- holds all 25 codes under WB. ColdLion's feed has no parent field, so the nightly sync cannot do this.
-- Owner approval: Albert Hazan, 2026-12-18 12:02 PM EST, "yes, move them back under Warner Bros".
-- Writes parent_id only. Every row is pinned by id, division, code and current parent.
-- Guards: refuses if a Warner Bros row is not the active WB licensor of its division, if a pinned row
-- changed, or if any active property is still under the retired DC / HP rows afterwards.
-- A database that holds none of the pinned licensor rows is skipped with a NOTICE.
-- Rollback (atomic; expect 15, 10, 15, 10 rows):
--   begin;
--   update dflow_prod."merchGroup" set parent_id = 196 where parent_id = 9 and mg_id in
--     (1704,1709,1714,1771,1783,1801,1859,1863,1875,1901,3128,5473,5484,5506,5507);
--   update dflow_prod."merchGroup" set parent_id = 200 where parent_id = 9 and mg_id in
--     (1742,5562,5563,5564,5565,5566,5567,5568,5569,5570);
--   update dflow_prod."merchGroup" set parent_id = 1110 where parent_id = 1123 and mg_id in
--     (1944,1953,2009,2021,2039,2097,2101,2112,2134,3214,4170,5733,5744,5766,5767);
--   update dflow_prod."merchGroup" set parent_id = 1114 where parent_id = 1123 and mg_id in
--     (1980,5821,5822,5823,5824,5825,5826,5827,5828,5829);
--   commit;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
declare
  present int;
  n int;
begin
  if to_regclass('dflow_prod."merchGroup"') is null then
    raise notice 'WB property relink: dflow_prod."merchGroup" absent; nothing to do';
    return;
  end if;

  select count(*) into present
    from (values (9,'CW001','WB'), (196,'CW001','DC'), (200,'CW001','HP'),
                 (1123,'SP001','WB'), (1110,'SP001','DC'), (1114,'SP001','HP')) v(id, div, code)
    join dflow_prod."merchGroup" m on m.mg_id = v.id and m."divisionCode_fk" = v.div
     and m."mgTypeCode" = '05' and m.mg_code = v.code;
  if present = 0 then
    raise notice 'WB property relink: pinned DesignFlow production licensor rows absent here; skipped';
    return;
  elsif present <> 6 then
    raise exception 'WB property relink: only % of 6 pinned licensor rows match; refusing', present;
  end if;

  perform 1 from dflow_prod."merchGroup" where mg_id in (9, 1123) and is_active for update;
  get diagnostics n = row_count;
  if n <> 2 then
    raise exception 'WB property relink: Warner Bros is not active in both divisions; refusing';
  end if;

  with spec(id, div, code, old_parent, new_parent) as (values
    (1704, 'CW001', 'AQ', 196, 9),
    (1709, 'CW001', 'BA', 196, 9),
    (1714, 'CW001', 'BM', 196, 9),
    (1771, 'CW001', 'FS', 196, 9),
    (1783, 'CW001', 'GN', 196, 9),
    (1801, 'CW001', 'JG', 196, 9),
    (1859, 'CW001', 'SG', 196, 9),
    (1863, 'CW001', 'SM', 196, 9),
    (1875, 'CW001', 'TB', 196, 9),
    (1901, 'CW001', 'WW', 196, 9),
    (3128, 'CW001', 'SGT', 196, 9),
    (5473, 'CW001', 'BC', 196, 9),
    (5484, 'CW001', 'BV', 196, 9),
    (5506, 'CW001', 'DK1', 196, 9),
    (5507, 'CW001', 'DK2', 196, 9),
    (1742, 'CW001', 'DH', 200, 9),
    (5562, 'CW001', 'H1', 200, 9),
    (5563, 'CW001', 'H2', 200, 9),
    (5564, 'CW001', 'H3', 200, 9),
    (5565, 'CW001', 'H4', 200, 9),
    (5566, 'CW001', 'H5', 200, 9),
    (5567, 'CW001', 'H6', 200, 9),
    (5568, 'CW001', 'H7', 200, 9),
    (5569, 'CW001', 'H8', 200, 9),
    (5570, 'CW001', 'H9', 200, 9),
    (1944, 'SP001', 'AQ', 1110, 1123),
    (1953, 'SP001', 'BM', 1110, 1123),
    (2009, 'SP001', 'FS', 1110, 1123),
    (2021, 'SP001', 'GN', 1110, 1123),
    (2039, 'SP001', 'JG', 1110, 1123),
    (2097, 'SP001', 'SG', 1110, 1123),
    (2101, 'SP001', 'SM', 1110, 1123),
    (2112, 'SP001', 'TB', 1110, 1123),
    (2134, 'SP001', 'WW', 1110, 1123),
    (3214, 'SP001', 'SGT', 1110, 1123),
    (4170, 'SP001', 'BA', 1110, 1123),
    (5733, 'SP001', 'BC', 1110, 1123),
    (5744, 'SP001', 'BV', 1110, 1123),
    (5766, 'SP001', 'DK1', 1110, 1123),
    (5767, 'SP001', 'DK2', 1110, 1123),
    (1980, 'SP001', 'DH', 1114, 1123),
    (5821, 'SP001', 'H1', 1114, 1123),
    (5822, 'SP001', 'H2', 1114, 1123),
    (5823, 'SP001', 'H3', 1114, 1123),
    (5824, 'SP001', 'H4', 1114, 1123),
    (5825, 'SP001', 'H5', 1114, 1123),
    (5826, 'SP001', 'H6', 1114, 1123),
    (5827, 'SP001', 'H7', 1114, 1123),
    (5828, 'SP001', 'H8', 1114, 1123),
    (5829, 'SP001', 'H9', 1114, 1123)
  )
  update dflow_prod."merchGroup" m
     set parent_id = s.new_parent
    from spec s
   where m.mg_id = s.id and m."divisionCode_fk" = s.div and m."mgTypeCode" = '06'
     and m.mg_code = s.code and m.parent_id = s.old_parent and m.is_active;
  get diagnostics n = row_count;
  if n <> 50 then
    raise exception 'WB property relink: % of 50 pinned rows matched; refusing', n;
  end if;

  select count(*) into n from dflow_prod."merchGroup"
   where parent_id in (196, 200, 1110, 1114) and "mgTypeCode" = '06' and is_active;
  if n <> 0 then
    raise exception 'WB property relink: % active properties still under the retired licensors', n;
  end if;
end $$;
