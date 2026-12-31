-- derived-from: none
-- Work issue #8725 (popcre/designflow-backend#1238), sandbox half (schema dflow on
-- the DesignFlow non-production project). Live half: 20261230213853.
-- 20260710172623 was meant to widen this column, but on December 30, 2026 the
-- sandbox still refused a 51-character comment ("value too long for type
-- character varying(50)"), so it never took effect there.
-- Owner approval, Albert Hazan, 2026-12-30 3:24 PM EST: "Q218: A" (comments up to 500).
-- No row, grant or default changes. Re-applying is a no-op.
-- Rollback (forward fix):
--   alter table dflow.comments alter column comment type varchar(50);  -- refused once a longer comment exists

set lock_timeout = '5s';
set statement_timeout = '60s';

do $$
begin
  if to_regnamespace('dflow_prod') is not null then
    raise exception '#8725/20261230213711 self-check: schema dflow_prod exists here. This is the production project; never apply the sandbox half here.'
      using errcode = 'feature_not_supported';
  end if;
end $$;

alter table dflow.comments alter column comment type character varying(500);
