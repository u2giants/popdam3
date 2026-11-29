# Handoff — close-nested: #1505 guided re-tag coordinator

Written 2026-11-29 9:15 AM EST by the coordinator (Claude, edge-dev3). Private names never appear here.

## Tree closed
- #1505 catalog-guided re-tag — closed (PR 1507, 1510, 1513 merged, Railway deploy verified); worktree preserved.
- Catalog-gaps report — done; the report is private under `private-reports/` on edge-dev3 and is not in git.
- Still running separately (started by Albert): the catalog no-scrape promotion session in popcre/shared-db.

## Landed
PRs 1507, 1510, 1513 (#1505).

## Open tasks (dependency order)

### 3. Re-tag failover (#1505)
State: the re-tag is paused since 2026-11-28 6:50 PM EST, with 37,871 files done and 151,505 failed on the OpenRouter daily key limit (403). The Straitly fallback does not trigger on that error. Raising the limit is a paid upgrade and is not allowed.
Next: route OpenRouter 402/403 key-limit errors to Straitly, add a unit test, merge, then set BULK_OPERATIONS ai-tag-popsg status=running.
Done when: vision-v2 completions grow and the failure count stops growing. Context: https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-27T2110Z-edge-dev3-claude-popsg-guided-tagger.md

### 4. Finish re-tag + no-regression proof (after 3, and after 1 promotes)
Done when: no vision-v2 rows are pending or failed, and the search test set still scores at least task 1's result.

### 5. Phase 2 file-name → character candidates (#1505)
Next: in shared-db, claim first and add a read-only function (file ids → character ids of scraped assets with the same normalized file name), then union it into resolvePopSGGuide.
Done when: more files get character lists, tests pass, and it is live.

### 6. Licensor re-scrape (catalog gaps)
Brief = the private report on edge-dev3 (section E ranking). Credentials come only from 1Password; CAPTCHA, MFA or locked sites are reported as blocked.
Done when: each ranked licensor is filled (before/after counts) or reported blocked.

### 7. Catalog no-scrape promotion (already running in its own session)
Verify its result when it reports. A search-query log for PopSG does not exist; that needs its own issue only if Albert wants usage-based ranking.

## Child handoffs
- https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-27T2110Z-edge-dev3-claude-popsg-guided-tagger.md

## Safety
Never put licensed names, SKUs, or eval query strings in public files or posts. Shared-db changes are claim-first and reach production only through the automatic promotion. Secrets come only from 1Password vibe_coding. No paid upgrades.
