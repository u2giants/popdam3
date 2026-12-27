-- derived-from: none
-- #8159: let PopDAM's status rows be updated in place.
--
-- An update that changes an indexed column rewrites every index of the row. Two indexes sit on
-- columns that change on every status write:
--
--   public.idx_sg_file_crawl_seen_root_run   48 MB. Each nightly crawl stamps all 226,000 rows
--     with its run. Not one use from December 14 to 25, 2026. There is one root and, after a
--     crawl, one run, so the crawl count reads the whole table anyway: 93 ms as planned today
--     against 279 ms when forced through the index. The reconcile step turns index reads off
--     itself for the same reason (#3458).
--   public.idx_agent_registrations_last_heartbeat   a two-row table, rewritten four times a
--     minute.
--
-- Fill factor 80 leaves room on each page for the new row versions. Replaying the crawl on
-- production's real row layout: in-place updates go from 0% to 87% on the first night and 98%
-- by the fourth (80 to 86% without it), and the table grows by about 2 MB.
--
-- Transactional, not CONCURRENTLY, because of the migration runner (precedent 20261226170013).
-- lock_timeout makes it give up rather than queue behind a crawl.
--
-- ROLLBACK: a forward migration with these exact definitions.
--   CREATE INDEX idx_sg_file_crawl_seen_root_run ON public.style_guide_file_crawl_seen (root_label, crawl_run_id, style_guide_file_id);
--   CREATE INDEX idx_agent_registrations_last_heartbeat ON public.agent_registrations (last_heartbeat);
--   ALTER TABLE public.style_guide_file_crawl_seen RESET (fillfactor);

begin;

set local lock_timeout = '5s';

alter table public.style_guide_file_crawl_seen set (fillfactor = 80);

drop index if exists public.idx_sg_file_crawl_seen_root_run;
drop index if exists public.idx_agent_registrations_last_heartbeat;

commit;
