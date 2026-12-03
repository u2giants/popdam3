# Close-nested handoff — catalog/tagger coordinator (2026-12-03 2:35 PM EST)

Coordinator session: local_7d62f9f5 (machine edge-dev3). Started from
HANDOFF.d/2026-11-30T1535Z-edge-dev3-claude-close-nested-catalog-tagger.md.
Licensed names stay out of public posts.

## Tree closed
| Session | Final state | Branch / PR |
|---|---|---|
| popsg-retag (local_78ed962d) | done, closed | no commits |
| no-openrouter-proof (local_2d6d89e2) | done, closed | u2giants/popdam3#1631 merged |
| └ fork (local_f147560b) | done | u2giants/popdam3#1617 merged |
| └ └ ambiguous-job-reconcile (local_c887ca77) | done | popcre/shared-db#7355 merged |
| character-links (local_c093cbad) | done; WWE blocked | popcre/shared-db#7323, #7462 merged |
| licensor-cleanup (local_738af494) | done, closed | u2giants/popdam3#1590 merged |

## Landed (verified merged on GitHub)
- PopSG re-tag: all 221,034 files tagged, 0 failed; u2giants/popdam3#1505 closed.
- Search test set (run 46666155269, 2026-12-01): sg_guides 64/65 (baseline 60), sg_files 64/65 (baseline 57), 0 errors.
- Tagger uses GLM subscription only; no OpenRouter calls since 2026-11-30 10:42 AM EST (#1631, #1617).
- Character links for four portal licensors (2,718 rows at proof time): popcre/shared-db#7323, #7462.
- Desperate Enterprises note (licensor "- DESPERATE" rows are sub-licensed brands, not duplicates): #1590.
- Provider list adoption: popcre/shared-db#7294 closed 2026-11-30.

## Child handoffs
- None written in popdam3 by children; see each PR above for its record.

## Open tasks

### 1. Monitor + ai-devops obey the company-wide OpenRouter provider list
- State: prerequisite popcre/shared-db#7294 closed. No work started.
- Next: port the PopDAM provider-registry client (see u2giants/popdam3#1588 docs) into the monitor app and ai-devops; each app's OpenRouter calls send the list's ignore/order. One PR per repo.
- Done when: live-proven per app (a real request shows the list's ignore/order applied).
- Issues: monitor repo issue #47 (find its repo), https://github.com/popcre/ai-devops/issues/2925. Fresh from main.

### 2. WWE guide-to-character links (blocked on data)
- State: all 54 WWE character evidence rows come from submission IP labels with no folder or asset; WWE portal guide pages show only logos, artwork and arena photos, no wrestler names (checked 2026-12-03).
- Next: find a source that names wrestlers per guide or asset (e.g. tagging guide images, or another WWE system); only then load links claim-first in popcre/shared-db (load shared-db-change).
- Done when: WWE guide→character links exist in production with source evidence, or a documented decision that WWE is out of scope.
- Blocker: no data source identified. Fresh from main.

## Owner decisions pending
- None.
