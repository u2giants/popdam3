---
summary: "Counter readings for PopSG search documents (#5758 Step 4): update rate far below threshold; 70% HOT gate retirement confirmed 2026-12-22."
kind: proof
status: done
read-when: checking why the PopSG search-document 70% HOT gate was retired
---

# style_guide_search_documents — interim counter reading (#5758 Step 4, #5886)

Read-only production reading by scheduled task `sg-search-hot-gate-decision`
on 2026-12-14 8:00 AM EST
(Supabase MCP, read-only user, SELECT only).

The Monday 2026-12-14 db-bloat-weekly report had not posted on #5886 at read
time (last two scheduled runs, 2026-11-30 and 2026-12-07, ended in failure), so
the counters were read directly from `pg_stat_user_tables`.

```sql
select now(), n_live_tup, n_tup_upd, n_tup_hot_upd, n_dead_tup, last_autovacuum
from pg_stat_user_tables where relname = 'style_guide_search_documents';
```

| Reading | Time (EST) | n_tup_upd | n_tup_hot_upd | live rows |
|---|---|---|---|---|
| Baseline (30-day reading, PR #7532) | 2026-12-07 10:13 PM | 312,643 | 0 | 249,345 |
| This reading | 2026-12-14 8:00 AM | 314,738 | 0 | 241,859 |

`pg_stat_database.stats_reset` is null and the counter grew, so the window is
continuous. Dead tuples: 147; last autovacuum 2026-12-09 10:10 PM EST.

Window: 6 days 9 h 47 min (6.41 days). Updates in window: 2,095.
Rate: 2,095 / 249,345 rows / 6.41 days ≈ **0.0013 updates/row/day**
(0.0014 using the current 241,859 live rows). HOT: 0%.

Threshold (weekly check, plan Step 6): flag only when HOT < 50% **and**
> 0.2 updates/row/day. Measured rate is ~150× below it.

## Decision

Confirmation of the Step 4 HOT ≥ 70% gate retirement for
`public.style_guide_search_documents` remains pending. The interim reading
ended 14 hours and 13 minutes short of a full seven days. Measure through
at least 10:13 PM EST on 2026-12-14 before confirming retirement.
Reinstate it
only if the weekly check later reports > 0.2 updates/row/day for this table.
Rationale stays as in
[`../20261208T0404Z/sg-search-hot-diagnosis.md`](../20261208T0404Z/sg-search-hot-diagnosis.md).

## Confirmation (2026-12-22 5:33 PM EST)

The database restarted 2026-12-14 5:42 PM EST, which reset the table counters, so
this is a new window from that restart (read-only production SELECT):
7.99 days, `n_tup_upd` 2,797, `n_tup_hot_upd` 0, 246,482 live rows, 323 dead
tuples, last autovacuum 2026-12-17 2:08 PM EST. Rate ≈ **0.0014
updates/row/day**, over a full seven days and ~140× below the 0.2 threshold.

**The HOT ≥ 70% gate for `public.style_guide_search_documents` is retired
(confirmed).** Reinstate only if the weekly check reports > 0.2
updates/row/day for this table.
