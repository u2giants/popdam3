-- derived-from: none
-- Work issue #8725, claim #8726 (popcre/designflow-backend#1238).
-- An item comment may be up to 500 characters. The application already accepts
-- that, but the live column holds 50, so a longer comment is refused.
-- Sandbox half: 20261230213711 (schema dflow).
-- Owner approval (GATEKEEPER Rule 1), Albert Hazan, 2026-12-30 3:24 PM EST:
--   asked "May item comments in live DesignFlow be up to 500 characters long,
--   instead of 50?", choice A "Yes, make both changes", answered "Q218: A"
--
-- app_comment_id becomes uuid, as supabase/tests/dflow_prod_cutover_columns_contract.sql
-- requires. Live has integer, empty in every row on 2026-12-30; a database built
-- from these migrations already has uuid. The cast keeps empty values and uuids,
-- and fails, changing nothing, if an integer value is found.
-- No row, grant, default or index changes.
-- Rollback (forward fix):
--   alter table dflow_prod.comments alter column comment type varchar(50);  -- refused once a longer comment exists
--   alter table dflow_prod.comments alter column app_comment_id type integer using app_comment_id::text::integer;

set lock_timeout = '5s';
set statement_timeout = '60s';

alter table dflow_prod.comments alter column comment type character varying(500);
alter table dflow_prod.comments alter column app_comment_id type uuid using app_comment_id::text::uuid;
