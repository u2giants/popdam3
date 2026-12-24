-- #7993 (popcre/designflow-item-master#489): an item's For Customer
-- name was limited to 20 characters while customer names allow 255, so a longer
-- customer could not be chosen. This field exists only in DesignFlow.
-- dflow_prod is live DesignFlow; dflow (sandbox project only)
-- is what the DesignFlow sandbox runs on, and plm is its canonical copy.
-- Widening a varchar limit rewrites no rows. No view uses the column.
-- Rollback (forward fix): narrow it again only after checking no value is longer
-- than 20 characters.
-- Owner decision 2026-12-23: "Q28: Yes, release it."
-- derived-from: none

set lock_timeout = '5s';
set statement_timeout = '60s';

alter table dflow_prod."itemHeader" alter column udf_merchgroup15_fk type character varying(255);
alter table plm."itemHeader" alter column udf_merchgroup15_fk type character varying(255);
alter table if exists dflow."itemHeader" alter column udf_merchgroup15_fk type character varying(255);
