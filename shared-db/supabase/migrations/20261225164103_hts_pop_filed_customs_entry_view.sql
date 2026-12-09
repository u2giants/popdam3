-- Issue #5447 (claim #7567); designflow-backend: the live HTS classifier shows
-- the closest POP filed customs entries to the model as evidence (owner request
-- 2026-12-08 "Yes, build it"; POP-257 measurement 60% -> 90% top-10 6-digit).
-- derived-from: none
--
-- A narrow read-only view: five fields only (style, filed code, description,
-- entry number, evidence status). No source file names, hashes, packet pointers
-- or artifacts. The view runs as its owner so the runtime logins need no grant,
-- policy or column access on plm.customs_benchmark_observation itself.
-- Only filed lines with a single code and a description are exposed; research
-- leads, unresolved links, multi-code lines and withheld clock bundles are not.

create or replace view hts_rag.pop_filed_customs_entry
with (security_invoker = false, security_barrier = true) as
select
  o.style_number,
  o.historical_hts,
  o.original_record->>'description' as description,
  o.original_record->>'entry' as entry_number,
  o.evidence_status
from plm.customs_benchmark_observation o
where o.historical_hts is not null
  and nullif(btrim(o.original_record->>'description'), '') is not null
  and o.evidence_status in ('Historical link candidate', 'Packet-level candidate',
    'Description match — two models agree', 'Unmatched source style');

comment on view hts_rag.pop_filed_customs_entry is
  'POP filed customs entries (style, filed HTS, description, entry number) for the live HTS classifier evidence block; read-only, five fields, no source pointers (#5447, designflow-backend customs-history).';

revoke all on hts_rag.pop_filed_customs_entry from public, anon, authenticated;
grant select on hts_rag.pop_filed_customs_entry to designflow_hts_prod_runtime, designflow_hts_alsand_runtime;
