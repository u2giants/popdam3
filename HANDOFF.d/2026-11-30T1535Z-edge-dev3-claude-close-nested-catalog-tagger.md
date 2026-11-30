# Close-nested handoff — PopSG catalog links + tagger provider work (2026-11-30 10:35 AM EST)

Coordinator session: local_3fbde3de (catalog no-scrape links). Licensed names stay out of public posts.

## Tree closed
| Session | Final state | Branch / worktree |
|---|---|---|
| Coordinator (catalog links) | done | shared-db worktree `shared-db-wt-catalog` clean, landed |
| glm-subscription (local_4451b82f) | done | branches merged and deleted; worktree preserved, clean |
| └ zai-cap-recovery (local_2a00a7eb) | done | branches merged and deleted; worktree preserved |
| relace-fp4 (local_533806ad) | done | no commits; worktree preserved |
| └ provider-registry (local_bf3b3d40) | done | shared-db PR merged |

## Landed (verified merged)
- popcre/shared-db#7235 — catalog links migration 20261225151804, live 2026-11-29 12:55 PM EST (style_guide 0→3,413; property_style_guide 0→889; source edges 0→1,671; property_alias 0→108; licensor_alias 10→13; PopSG decisions 0→153 covering 117,799 files).
- u2giants/popdam3#1534, #1537, #1575 — tagger runs on the GLM coding subscription only (deploy 10:05 AM EST; logs show only host zai-coding).
- u2giants/popdam3#1574 — faster recovery after subscription rate limits.
- popcre/shared-db#7246, #7292, #7295 — company-wide OpenRouter provider list.
- Handoffs: #1578, #1579, #1580.

## Child handoffs (read these; do not edit)
- https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026:11:30T1530Z-edge-dev3-claude-glm-subscription-tagger.md
- https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026:11:30T1530Z-hetz-claude-popsg-failed-retry.md
- https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026:11:30T1528Z-edge-dev3-claude-relace-provider-wrapup.md
- Private catalog notes (this machine only): side-session-notes folder of local_3fbde3de, `catalog-no-scrape-links-2026-11-29.md`.

## Open tasks

### 1. Finish the PopSG re-tag run on the subscription (merged from three child reports)
- State: run `popsg-guided-20261127` retries failures on its own at ~940/h; 16,162 failed at 10:28 AM EST; expected finish ~3 AM EST 2026-12-01.
- Next: query `style_guide_tagging_state` (pipeline=vision) counts by status and failed error details; check Railway logs show only host zai-coding.
- Done when: failed count stops falling, run reports done, every remaining failure has a known cause reported to Albert.
- Issue: https://github.com/u2giants/popdam3/issues/1505 — fresh from main.

### 2. Prove no z-ai call reaches OpenRouter (parallel with 1)
- Next: search Railway logs since 10:05 AM EST 2026-11-30 for model-call hosts other than zai-coding and for "OpenRouter 401".
- Done when: zero such entries over a full day; then tell Albert he may re-enable his OpenRouter key.
- Ref: https://github.com/u2giants/popdam3/pull/1575 — fresh from main.

### 3. Search test set vs baseline (after: 1)
- Next: run the #1505 test set against baseline run 46033084361.
- Done when: results reported to Albert. Issue #1505 — fresh from main.

### 4. Apps obey central provider list
- Owned by an already-running session following its plan STATUS: https://github.com/popcre/shared-db/issues/7294. Do not duplicate; verify progress only.

### 5. Monitor + ai-devops obey provider list (after: 4)
- Next: port the PopDAM provider-registry client; each app's OpenRouter calls send the list's ignore/order.
- Done when: live-proven per app. Issues: monitor #47, https://github.com/popcre/ai-devops/issues/2925 — no owner yet.

### 6. Character links for five licensors (catalog follow-up)
- Guide→character links need curated `core.character` rows first (curated Master Data lane, claim-first in popcre/shared-db). Also deferred: file→guide rows, DCP guide-number join, ambiguous umbrella folders. Details in the private catalog note.

### 7. Licensor list cleanup in ColdLion (no owner)
- `core.licensor` is a nightly MG05 copy; duplicate/"- DESPERATE" rows must be cleaned at the source. Needs a ColdLion owner.

## Owner decisions pending
- OpenRouter daily key limit: any paid raise is Albert's call. With subscription-only routing, it is not blocking the run.
