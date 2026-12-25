-- derived-from: none
-- Claim popcre/shared-db#8208. Work issue popcre/shared-db#8200 step 4.
-- DesignFlow NON-PRODUCTION ONLY (schema dflow). Production half: 20261226164408.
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

-- Its own statement: the sandbox lane refuses one that names dflow_prod beside a live schema.
do $target$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#8200 self-check: schema dflow_prod exists here; DesignFlow non-production only'
      using errcode = 'feature_not_supported';
  end if;
end $target$;

lock table core."merchGroupMaster", core."merchGroupRelations",
           dflow."merchGroupMaster", dflow."merchGroupRelations"
  in access exclusive mode;

-- Stop if anything outside these tables has started to depend on them.
do $pre$
declare
  t oid[] := array['core."merchGroupMaster"'::regclass, 'core."merchGroupRelations"'::regclass, 'dflow."merchGroupMaster"'::regclass, 'dflow."merchGroupRelations"'::regclass]::oid[];
begin
  if exists (select 1 from pg_constraint
              where contype = 'f' and confrelid = any(t) and conrelid <> all(t)) then
    raise exception '#8200/20261226164407: a foreign key from another table references these tables; refuse'
      using errcode = 'dependent_objects_still_exist';
  end if;
  if exists (select 1 from pg_depend d join pg_rewrite r on r.oid = d.objid
              where d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass
                and d.refobjid = any(t) and r.ev_class <> all(t)) then
    raise exception '#8200/20261226164407: a view depends on these tables; refuse'
      using errcode = 'dependent_objects_still_exist';
  end if;
end $pre$;

alter table core."merchGroupMaster" rename to "merchGroupMaster_retired_20261224";
alter table core."merchGroupRelations" rename to "merchGroupRelations_retired_20261224";
alter table dflow."merchGroupMaster" rename to "merchGroupMaster_retired_20261224";
alter table dflow."merchGroupRelations" rename to "merchGroupRelations_retired_20261224";

alter function dflow.get_child_id(character varying, character varying, character varying, character varying, character varying, integer)
  rename to get_child_id_retired_20261224;
alter function dflow.get_parent_id(character varying, character varying, integer)
  rename to get_parent_id_retired_20261224;

commit;
