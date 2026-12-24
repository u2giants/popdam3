---
issue: 8169
status: OPEN
owner: claude/exciting-stonebraker-ffdd48
repo: popcre/shared-db
---

# Handoff: 21 planned fixes from the full database audit, December 24, 2026

Written December 24, 2026, by the Claude chat "Database audit with Supabase MCP" (9a40a5e7). Times are EST.

## Goal

Fix the 21 problems found by the audit so that pages work, wasted database work stops, and rules in the database are true. The evidence is in [the full audit report](../docs/verification/database-efficiency/20261224T1755Z/full-database-audit.md). Each issue below holds a complete, self-contained plan.

## Done when

Every line below is ticked with live proof on its own issue. This file then has no purpose and is removed. The front matter names one of the last issues in the roadmap only because the format allows a single number.

## Current verified state

- The audit was read-only. No database, application or setting was changed.
- No plan has been started. All 21 issues were open when this was written.
- Duplicate checks were done against open issues on December 24, 2026.

## Remaining steps, in order

Start with the first unticked line. Open its issue and follow its plan from step 1.

### Phase 1

- [ ] **1.** PopCRM Overview panels are refused by the database since a permission clean-up (Critical; [popcre/shared-db#8152](https://github.com/popcre/shared-db/issues/8152))
- [ ] **2.** Oracle AI health reports open unlimited database connections; about 20,000 a day are refused (High; [popcre/shared-db#8153](https://github.com/popcre/shared-db/issues/8153))
- [ ] **4.** DesignFlow item page asks for a column that does not exist, silently disabling a cutover check (Medium; [popcre/shared-db#8155](https://github.com/popcre/shared-db/issues/8155))
- [ ] **5.** DesignFlow HTS preparation queries name tables without their schema and fail (Medium; [popcre/shared-db#8156](https://github.com/popcre/shared-db/issues/8156))
- [ ] **6.** DesignFlow notification, attachment, licensing and product-code lookups scan whole tables (Medium; [popcre/shared-db#8157](https://github.com/popcre/shared-db/issues/8157))
- [ ] **21.** An idle PopDAM worker asks for style-guide work every second and never finds any (Medium; [popcre/shared-db#8172](https://github.com/popcre/shared-db/issues/8172))
- [ ] **3.** Statement statistics grew eightfold for a finished test and now write about 310 GB of temporary files a day (High; [popcre/shared-db#8154](https://github.com/popcre/shared-db/issues/8154))
- [ ] **11.** Twelve exact-duplicate indexes and about sixty overlapping ones add write cost for no benefit (Low; [popcre/shared-db#8162](https://github.com/popcre/shared-db/issues/8162))

### Phase 2

- [ ] **13.** Most application logins have no query time limit, and some have no connection limit (Medium; [popcre/shared-db#8164](https://github.com/popcre/shared-db/issues/8164))
- [ ] **9.** 410 access rules re-check the user's role for every row instead of once per query (Medium; [popcre/shared-db#8160](https://github.com/popcre/shared-db/issues/8160))
- [ ] **7.** The nightly ColdLion load rewrites every row even when nothing changed (Medium; [popcre/shared-db#8158](https://github.com/popcre/shared-db/issues/8158))
- [ ] **14.** Ten data rules were added but never verified; three of them are already broken (Medium; [popcre/shared-db#8165](https://github.com/popcre/shared-db/issues/8165))
- [ ] **10.** About 5 GB of indexes were never used in 10 days, including 2.6 GB behind AI search (Medium; [popcre/shared-db#8161](https://github.com/popcre/shared-db/issues/8161))
- [ ] **8.** PopDAM heartbeat and crawl-tracking rows are rewritten constantly (Low; [popcre/shared-db#8159](https://github.com/popcre/shared-db/issues/8159))
- [ ] **12.** A few customer and factory links have no index, so changes to a customer scan large tables (Low; [popcre/shared-db#8163](https://github.com/popcre/shared-db/issues/8163))
- [ ] **19.** DesignFlow "find or create" saves are slow and have already allowed duplicates (Low; [popcre/shared-db#8170](https://github.com/popcre/shared-db/issues/8170))
- [ ] **20.** Nine access rules have no effect because row security is off on their tables (Low; [popcre/shared-db#8171](https://github.com/popcre/shared-db/issues/8171))

### Phase 3

- [ ] **15.** The audit history has no lifecycle, and an old frozen copy takes another 407 MB (Medium; [popcre/shared-db#8166](https://github.com/popcre/shared-db/issues/8166))
- [ ] **17.** DesignFlow stores some prices as approximate numbers and many dates as text (Low; [popcre/shared-db#8168](https://github.com/popcre/shared-db/issues/8168))
- [ ] **18.** The main PopDAM assets table does too many jobs, making every update expensive (Medium; [popcre/shared-db#8169](https://github.com/popcre/shared-db/issues/8169))
- [ ] **16.** Temporary backup tables and an overdue watch schema are still in production (Low; [popcre/shared-db#8167](https://github.com/popcre/shared-db/issues/8167))

## Traps and learnings

- Usage counters started again on December 14, 2026 at 5:42 PM EST. The restart in [popcre/shared-db#8154](https://github.com/popcre/shared-db/issues/8154) clears them again, so save a snapshot first.
- Several issues touch the same tables. Check claims before starting: `public.assets` in [popcre/shared-db#8163](https://github.com/popcre/shared-db/issues/8163) and [popcre/shared-db#8169](https://github.com/popcre/shared-db/issues/8169); `dflow_prod."itemAttachment"` in [popcre/shared-db#8157](https://github.com/popcre/shared-db/issues/8157) and [popcre/shared-db#8170](https://github.com/popcre/shared-db/issues/8170); `core.taxonomy_source_ref` in [popcre/shared-db#8160](https://github.com/popcre/shared-db/issues/8160) and [popcre/shared-db#8165](https://github.com/popcre/shared-db/issues/8165); the DesignFlow licensing and RFQ tables in [popcre/shared-db#8171](https://github.com/popcre/shared-db/issues/8171), [popcre/shared-db#8157](https://github.com/popcre/shared-db/issues/8157), [popcre/shared-db#8170](https://github.com/popcre/shared-db/issues/8170) and [popcre/shared-db#8168](https://github.com/popcre/shared-db/issues/8168).
- The owner has already declined leaked-password protection, and the image search index must be kept. Do not raise either again.
- The `ai_readonly_reader` login cannot read the `cron`, `storage` or `extensions` schemas. Do not switch to a stronger login.
- The Supabase log tool rejects backslashes and covers at most 24 hours per query.

Posted by Claude chat "Database audit with Supabase MCP" (9a40a5e7) on edge-dev
