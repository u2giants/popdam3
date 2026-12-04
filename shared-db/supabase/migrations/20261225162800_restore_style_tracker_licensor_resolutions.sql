-- popcre/shared-db#7080: carry saved manual licensor choices across the C4 retirement.
-- derived-from: 20261225120502
begin;

-- Use the archive only to identify the former target. Apply C4's code-first,
-- unique-name fallback against the current canonical licensors.
update plm.style_tracker_value_resolution r
set target_schema = 'core',
    target_table = 'licensor',
    target_id = c.id,
    target_label = c.name
from archive.licensors_before_c4_20261124 l
join core.licensor c on c.id = coalesce(
  (select min(candidate.id::text)::uuid
   from core.licensor candidate
   where lower(candidate.code) = lower(case l.external_id when 'DS' then 'DY' when 'WWE' then 'WW' else l.external_id end)
   having count(*) = 1),
  (select min(candidate.id::text)::uuid
   from core.licensor candidate
   where lower(btrim(candidate.name)) = lower(btrim(l.name))
   having count(*) = 1)
)
where r.field_key = 'licensor'
  and r.resolution_type = 'canonical'
  and r.target_schema = 'public'
  and r.target_table = 'licensors'
  and r.target_id = l.id;

commit;
