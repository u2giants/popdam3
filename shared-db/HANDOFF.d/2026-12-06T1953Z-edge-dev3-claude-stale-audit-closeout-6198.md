---
issue: 6198
status: OPEN
repo: popcre/shared-db
---

# Stale-database-objects audit (#6198): final reconcile and close-out

Consolidated 2026-12-06 from three Dropbox-only Codex handoffs (never on GitHub). Most of their work has since been delivered; only the close-out remains.

## Goal
Finish the read-only audit of stale/duplicate database objects https://github.com/popcre/shared-db/issues/6198 truthfully: its checklist matches reality, remaining proof items are explicit, and any real follow-up has a named owner on an existing issue.

## Done when
#6198's checklist boxes reflect delivered work, a signed dated closing comment states what is proven vs unproven (esp. real app use of the test lookup), and the issue is closed or kept open only for a named unproven item.

## Current verified state (GitHub, 2026-12-06)
- #6198 OPEN (updated 2026-12-01). Two checklist boxes are still unticked although delivered: "Shared test retained-copy removal and normal Item Master read" and "Production retained-copy removal and normal Item Master read".
- Test item-category lookup fix delivered: https://github.com/popcre/shared-db/pull/6983 MERGED 2026-11-23; coordinator confirmed 2,509 pairs on the current app item list; decision: keep the existing function and May 14 2025 cutoff, retirement optional; no attributable DesignFlow caller found. Real app-use proof stays unproven.
- Retained-copy cleanup delivered 2026-11-30/12-01 (comment 2026-12-01 02:07 UTC): non-production (xupnyeifmpsacrqahwwm) pair `20261112` dropped via shared-db PR #7342 (apply run 46553868953 success); production (qsllyeztdwjgirsysgai) pair `20261115` dropped via claim #7339 / PR #7340 (migration 20261225153711 ..._core_merch_group_prod_drop_retired.sql), verified absent live. https://github.com/popcre/designflow-item-master/issues/205 is CLOSED (2026-12-01); #4706 and #4707 CLOSED.
- All 826 original candidate entries are dispositioned (private report).
- Private report: Dropbox `ai/stale-table-audit-2026-11-12.md` (not in Git; copy to the new machine's Dropbox before the wipe; a Dropbox-only HANDOFF.d also holds the three source files).

## Remaining steps
1. Re-fetch #6198, #205, #4706, #4707 and confirm the two delivered cleanup items above (read-only catalog check: both retired pairs absent, normal Item Master merchandise-group read works). Do not run any destructive step.
2. Tick the two boxes only with that evidence; post a signed final comment (use the repo's signature helper) with aggregate counts only, no licensed rows.
3. Close #6198, or leave it open only for "real application use of the test lookup" if someone owns it; keep the follow-up on existing issues (no duplicate tracker).

## Traps and learnings
- Seven-reader claim on #205 was wrong: source-label matches are not physical reads; cumulative scan counters are not function calls; literal-name absence cannot disprove dynamic callers.
- Read-only role could inspect but not execute the production resolver; do not claim a functional replay.
- Inherited malformed git env (GIT_CONFIG_COUNT without KEY entries) breaks git: run with `env -u GIT_CONFIG_COUNT -u GIT_CONFIG_PARAMETERS`.
- Do not reuse old plans claiming production still uses Cloud SQL or core groups; do not touch the Nov 11 snapshot or the production incident copy; no CASCADE/manual production drops; structural DB work only via claim-first shared-db route.

## Replaces
- 2026-11-23T150616Z-edge-dev3-codex-stale-audit-continuation.md (superseded; its read-only recheck was done)
- 2026-11-23T1641Z-edge-dev3-codex-stale-audit-implementation-prompts.md (both prompts delivered)
- 2026-11-23T1748Z-edge-dev3-codex-6198-coordinator-closeout.md (basis; both lanes delivered)

## Windows notes
Read-only DB access used a local sandbox query helper (`q.sh`, from the dflow_plm checkout) and Supabase MCP; q.sh is bash, so run via Git Bash/WSL. The private report lives in Dropbox (`ai/`); on Windows it is under the Dropbox folder.

## Next-session prompt
```text
Repo: popcre/shared-db (C:\repos\shared-db, fresh worktree; read AGENTS.md first). Read this handoff from the repo's HANDOFF.d on GitHub: HANDOFF.d/2026-12-06T1953Z-edge-dev3-claude-stale-audit-closeout-6198.md (it was written from Dropbox-only files, so if it is not on the default branch yet, ask the parent session to commit it). Issue: https://github.com/popcre/shared-db/issues/6198. First action: re-read #6198 and confirm with read-only catalog checks that both retired merchandise-group copy pairs are gone, then tick the two cleanup boxes and post the signed close-out comment. Read-only; no database writes.
```
