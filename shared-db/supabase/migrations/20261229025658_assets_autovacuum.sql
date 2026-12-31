-- Version: 20261229025658
-- derived-from: none
-- Issue: popcre/shared-db#8648 (app u2giants/popdam3#2529).
-- PopDAM asks every five minutes whether files wait for AI tagging. With none
-- waiting, get_ai_tag_candidates checks every untagged file whose group is
-- already tagged, through two index-only scans. At the default 20% threshold the
-- table goes unvacuumed for weeks, so both scans read the table as well. Live
-- proof 2026-12-28: 34,000 heap fetches and 9.4s when not in memory, past the 8s
-- PostgREST limit.
-- Vacuum this table about every 2,000 dead rows so those scans stay in the index.
alter table public.assets set (
  autovacuum_vacuum_scale_factor = 0,
  autovacuum_vacuum_threshold = 2000
);
