-- #7993 (popcre/designflow-item-master#489): owner decision 2026-12-24, "255
-- characters is a bit egregious. make it 32." Narrows an item's For Customer
-- name from 255, set by 20261226163805, to 32. The longest name an item holds is
-- 19 and the longest one staff can choose is 24. A longer value stops this change;
-- nothing is cut. No view uses the column.
-- dflow_prod is live DesignFlow; dflow exists only in the sandbox project.
-- Rollback (forward fix): widen it again.
-- derived-from: none

set lock_timeout = '5s';
set statement_timeout = '60s';

alter table dflow_prod."itemHeader" alter column udf_merchgroup15_fk type character varying(32);
alter table plm."itemHeader" alter column udf_merchgroup15_fk type character varying(32);
alter table if exists dflow."itemHeader" alter column udf_merchgroup15_fk type character varying(32);
