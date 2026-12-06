---
issue: 1273
status: OPEN
repo: u2giants/popdam3
---

# Master Data Size and Depth cutover (#1273): Depth editor, carryover, DesignFlow pickers

## Goal
One set of approved Size and Depth values across PopDAM Master Data and DesignFlow items; staff pick Depth on both Licensed and Generic rows and it carries to the DesignFlow item when the row links.

## Done-when
Signed-in sandbox shows the shared options and existing selections stay visible; one disposable row per sheet saves, reloads, links, transfers and shows the same Depth in DesignFlow; conflict and failed-transfer cases leave the existing item untouched; both pickers compared side by side and recorded on #1273.

## Current verified state (checked 2026-12-06)
- https://github.com/u2giants/popdam3/issues/1273 OPEN; last comment 2026-11-24 17:34Z. No newer PR found (latest: #1314 merged 2026-11-24).
- Done: PopDAM Size picker uses shared values (PR #1292); Depth storage migration live (shared-db #6984 closed, PR #6985); Generic sheet load timeout fixed (shared-db PR #7027 merged 2026-11-24; production Generic sheet loaded 3,339 rows and Size picker proven, comment 2026-11-24 17:34Z). The older handoff's "Generic timeout" risk is therefore resolved.
- Still open: Depth editor on both PopDAM sheets, DesignFlow Size/Depth consumers, carryover on link.
- Owner decision (quote): "Let staff choose Depth on both Licensed and Generic rows and carry it over when linked." Different DesignFlow Depth = conflict to surface before transfer. Production DesignFlow DB move is Uma's separate project.

## Remaining steps
1. Confirm shared-db production has the staged Depth column, validation trigger, view and role grants (already verified 2026-11-23; re-read only). Do not replay migrations.
2. DesignFlow sandbox consumers (under each repo's rules, GATEKEEPER.md for DesignFlow): use canonical Size/Depth keys, keep legacy fields and stored selections; keep ColdLion company/division/group/code for Size writes.
3. PopDAM Depth picker on both sheets using the staged Depth read view (by loaded row IDs; inactive value stays visible on its row, new selections active-only).
4. On link: resolve the exact writable DesignFlow item (tracker bridge IDs resolve ColdLion mirror records, so a bridge ID alone is not enough), check for conflicting Depth, write via the audited item-write API, clear staged Depth only after confirmed write, idempotent retries.
5. Side-by-side picker comparison in signed-in sandbox; record builds and fixtures on #1273; remove legacy writers only after parity.

## Traps / learnings
- Stored DesignFlow item Depths: 26 nonblank equal a canonical label, 20,478 need interpretation (16,655 zeros). Never bulk-backfill from label/numeric string.
- An earlier comparison used a dormant mirror; use the table serving Item Details.
- EP001 MG04 is Pages, outside Size. Compare Size within same company and division.
- Full local PopDAM test suite had 10 failures identical to unchanged main.
- Local GCP identity could not read the sandbox DB login secret; use authenticated browser session and read-only management API.
- Keep fixtures disposable, sandbox only; production read-only.

## Windows notes
No Linux-only tools. Browser Microsoft SSO and gh auth must be redone on the Windows machine; Supabase PAT from 1Password `vibe_coding` via op_run.

## Source handoffs replaced
2026-11-23T2020Z-edge-dev3-codex-1273-size-depth.md

## Next-session prompt
```
Repo: u2giants/popdam3 (Windows: C:\repos\popdam3, fresh worktree). Read HANDOFF.d/2026-11-23T2020Z-edge-dev3-codex-1273-size-depth.md from main on GitHub plus this consolidated handoff, then issue https://github.com/u2giants/popdam3/issues/1273 newest comments. Note the Generic sheet timeout is already fixed. First action: check #1273 and the plan plan_master_data_designflow_reference_cutover.md STATUS, then start the PopDAM Depth editor/carryover work from remaining step 3.
```
