-- #7569 (claim #7567, parent #5447): the classifier view exposed the customs
-- entry number, a commercial identifier that the archive contract keeps out of
-- hts_rag (docs/customs-benchmark.md). The column stays, always NULL, because
-- designflow-backend helpers/hts-rag/customs-history.js selects it by name but
-- never uses the value. Same other columns and rows; owner and grants unchanged.
-- Drop the column once the app no longer selects it.
-- derived-from: 20261225164103
set lock_timeout = '5s';

create or replace view hts_rag.pop_filed_customs_entry
with (security_invoker = false, security_barrier = true) as
select
  o.style_number,
  o.historical_hts,
  o.original_record->>'description' as description,
  null::text as entry_number,
  o.evidence_status
from plm.customs_benchmark_observation o
where o.historical_hts is not null
  and nullif(btrim(o.original_record->>'description'), '') is not null
  and o.evidence_status in ('Historical link candidate', 'Packet-level candidate',
    'Description match — two models agree', 'Unmatched source style');

comment on view hts_rag.pop_filed_customs_entry is
  'POP filed customs entries (style, filed HTS, description) for the live HTS classifier evidence block; read-only, no source pointers. entry_number is always NULL and remains only until the app stops selecting it (#5447, #7569).';
