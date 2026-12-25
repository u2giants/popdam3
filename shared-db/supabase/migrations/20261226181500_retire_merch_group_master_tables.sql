-- derived-from: none
-- Claim popcre/shared-db#8208. Work issue popcre/shared-db#8200 step 4.
-- PRODUCTION SHAPE (schema dflow_prod). Non-production half: 20261226164407.
-- Replaces the reserved, never used version 20261226164408 named in that half.
--
-- Why: merchGroupMaster and merchGroupRelations were built for a merchandise
-- group redesign that Uma dropped on 2026-12-24 (designflow-item-master#441).
-- The live table stays "merchGroup". Nothing in the applications reads these
-- four tables; only get_child_id and get_parent_id do, and nothing calls those.
-- Everything is renamed, nothing is dropped, so a missed reader fails loudly.
-- Dropping is a later, separate step after at least 14 quiet days.
--
-- Rollback: rename the four tables and the two functions back. Row ids, keys,
-- indexes, grants and function bodies are unchanged by a rename.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';


lock table core."merchGroupMaster", core."merchGroupRelations",
           dflow_prod."merchGroupMaster", dflow_prod."merchGroupRelations"
  in access exclusive mode;

-- Stop if anything outside these tables has started to depend on them.
do $pre$
declare
  t oid[] := array['core."merchGroupMaster"'::regclass, 'core."merchGroupRelations"'::regclass, 'dflow_prod."merchGroupMaster"'::regclass, 'dflow_prod."merchGroupRelations"'::regclass]::oid[];
begin
  if exists (select 1 from pg_constraint
              where contype = 'f' and confrelid = any(t) and conrelid <> all(t)) then
    raise exception '#8200/20261226181500: a foreign key from another table references these tables; refuse'
      using errcode = 'dependent_objects_still_exist';
  end if;
  if exists (select 1 from pg_depend d join pg_rewrite r on r.oid = d.objid
              where d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass
                and d.refobjid = any(t) and r.ev_class <> all(t)) then
    raise exception '#8200/20261226181500: a view depends on these tables; refuse'
      using errcode = 'dependent_objects_still_exist';
  end if;
end $pre$;

alter table core."merchGroupMaster" rename to "merchGroupMaster_retired_20261224";
alter table core."merchGroupRelations" rename to "merchGroupRelations_retired_20261224";
alter table dflow_prod."merchGroupMaster" rename to "merchGroupMaster_retired_20261224";
alter table dflow_prod."merchGroupRelations" rename to "merchGroupRelations_retired_20261224";

alter function dflow_prod.get_child_id(character varying, character varying, character varying, character varying, character varying, integer)
  rename to get_child_id_retired_20261224;
alter function dflow_prod.get_parent_id(character varying, character varying, integer)
  rename to get_parent_id_retired_20261224;

commit;
