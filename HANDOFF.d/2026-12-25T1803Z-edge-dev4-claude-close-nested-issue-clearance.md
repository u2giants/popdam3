---
issue: 2546
status: OPEN
owner: unassigned (coordinator chat 0b4e6ce6 closed; the next coordinator takes it)
---

# PopDAM issue clearance: everything still open on December 25, 2026

Written December 25, 2026, about 1:05 PM EST. All times are EST. "Coordinator" means the chat that wrote this; "subsession" means a chat it started.

## 0. Business decisions only the owner can make

**None. Nothing in this list waits for Albert.** An optional question about hiding note-only search matches is in the [search handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-25T1755Z-edge-dev4-claude-search-notes-and-temp-files.md); the recommendation is to leave it, so do not ask unless staff complain.

Already settled, do not ask again:

| Decision | When | Where it applies |
|---|---|---|
| AI models, backups and allowed lists are chosen only in Central Admin | Dec 24 | Tasks 7, 8 |
| When Meta refuses: Meta key 1, Meta key 2, Muse Ember 1.1 through OpenRouter, then the backup, automatically ([decision](https://github.com/u2giants/popdam3/blob/main/docs/decisions/2026-12-24-image-tagging-order-when-meta-refuses.md)) | Dec 24 | Task 7 |
| Same order for every other AI job ("A, do that everywhere", [issue 2467](https://github.com/u2giants/popdam3/issues/2467)) | Dec 25 | Task 7 |
| New files must never go untagged out of fear of tagging old ones twice | Dec 24 | Tasks 6, 7 |
| The 9 links left in the old character table are not carried over | Dec 24 | Task 1 |
| The paid two-file tagging check for the two licensors is approved ("yes", 9:52 AM, as recorded on 8188) | Dec 25 | Task 2 |
| The database restart is done; no further restart is authorized | Dec 25 | Task 5 |
| Mac tests are snoozed until January 15, 2027; do not mention a Mac before then | Dec 24 | "Only watched" |
| Folder renaming ([963](https://github.com/u2giants/popdam3/issues/963)) is parked until Albert raises it | Dec 15 | "Only watched" |

## 1. What this application is

[PopDAM](https://dam.designflow.app) is POP Creations' library of artwork and product files, used by its staff. Files are grouped into Style Groups, one per product. PopSG, part of the same code, holds the licensors' style guides. A program called the worker (hosted on Railway, service `popdam3`) tags pictures with AI models and sorts new ERP items. Agents on the file server and on Windows scan files and make thumbnails. ColdLion is POP's ERP system.

- Code: https://github.com/u2giants/popdam3. A merge to `main` deploys the website, the worker and the server functions.
- Database: one Supabase database shared by POP's applications. Its structure changes only through https://github.com/popcre/shared-db.
- AI model choices and keys: https://github.com/u2giants/central_admin.

## 2. What we set out to do, and why

On December 24, 2026 Albert asked for nested chats to resolve each open PopDAM issue that nobody was working on. The coordinator grouped the issues into subsessions by subject. On December 25 he asked to close the whole tree and to put what is left, including 2090, 8187 and 8188, into one handoff.

The many PopDAM issues opened since then (audit findings, review findings, dependency updates) are **not** part of this list. Many belong to other coordinators that are active now. Check an issue's comments and open pull requests before touching one.

## 3. Current state

### Tree closed

Every subsession has reported, its work is merged, and none is working.

| Subsession | Result | Branches |
|---|---|---|
| Search and database speed (96cb4a46) | 1458, 1433, 1052, 1039, 995, 781, 760, 804 closed; 2492 released at 1:01 PM, not yet checked in PopDAM | landed |
| Suspect character names (29e3d9b7) | 2175 closed; 2347 fixed and 560 older files done, live proof open | landed |
| AI provider routing (89d68d7d) | 1863, 2091 and the routing findings closed; 2090 holds the rest | landed |
| PopSG library completeness (8e47a993) | 107 closed | landed |
| Character links and catalog data (46dbff94) | 680, 797, 1193, 1313 closed; opened 8187 and 8188 | landed |
| Pre-2020 tech packs and licensing sheets (273934c0) | 2022 closed | landed |
| Duplication cleanups (0422b312) | 470 closed; 1200 has only Mac tests left | landed |
| PopSG filters on phones | live; merges no longer cancel a started website release | landed |
| PopSG picture tagger | 1466, 1468, 1474, 1477, 1484, 1499, 1509, 1532, 2026 closed | landed |
| ERP sorting and descriptions | 1884, 1877, 1868, 1867, 1778, 2030 closed | landed |
| PDF reading (32080c2c) | 1873, 1879, 1882, 1886, 1891, 1897, 1980 closed; 2045 opened | landed |
| Missing files, agents and access (400a4e0f) | 1223, 1215, 681, 468, 1905 closed | landed |
| Release checks and documentation (8a91dfdb) | 977, 949, 861, 849, 819, 1328 closed | landed |
| Sign-in, Orders and Master Data (3ba5d09c) | 1998, 1943, 1858, 1032, 932 closed; 2087 opened | landed |

### Landed

- **popdam3:** [2025](https://github.com/u2giants/popdam3/pull/2025), [2027](https://github.com/u2giants/popdam3/pull/2027), [2028](https://github.com/u2giants/popdam3/pull/2028), [2029](https://github.com/u2giants/popdam3/pull/2029), [2046](https://github.com/u2giants/popdam3/pull/2046), [2048](https://github.com/u2giants/popdam3/pull/2048), [2050](https://github.com/u2giants/popdam3/pull/2050), [2051](https://github.com/u2giants/popdam3/pull/2051), [2064](https://github.com/u2giants/popdam3/pull/2064), [2068](https://github.com/u2giants/popdam3/pull/2068), [2072](https://github.com/u2giants/popdam3/pull/2072), [2073](https://github.com/u2giants/popdam3/pull/2073), [2079](https://github.com/u2giants/popdam3/pull/2079), [2080](https://github.com/u2giants/popdam3/pull/2080), [2086](https://github.com/u2giants/popdam3/pull/2086), [2133](https://github.com/u2giants/popdam3/pull/2133), [2143](https://github.com/u2giants/popdam3/pull/2143), [2150](https://github.com/u2giants/popdam3/pull/2150), [2172](https://github.com/u2giants/popdam3/pull/2172), [2227](https://github.com/u2giants/popdam3/pull/2227), [2289](https://github.com/u2giants/popdam3/pull/2289), [2294](https://github.com/u2giants/popdam3/pull/2294), [2304](https://github.com/u2giants/popdam3/pull/2304), [2332](https://github.com/u2giants/popdam3/pull/2332), [2358](https://github.com/u2giants/popdam3/pull/2358), [2428](https://github.com/u2giants/popdam3/pull/2428), [2431](https://github.com/u2giants/popdam3/pull/2431), [2493](https://github.com/u2giants/popdam3/pull/2493), [2502](https://github.com/u2giants/popdam3/pull/2502), and the handoffs [2352](https://github.com/u2giants/popdam3/pull/2352), [2503](https://github.com/u2giants/popdam3/pull/2503), [2544](https://github.com/u2giants/popdam3/pull/2544), [2545](https://github.com/u2giants/popdam3/pull/2545).
- **shared-db:** [8175](https://github.com/popcre/shared-db/pull/8175), [8217](https://github.com/popcre/shared-db/pull/8217), [8405](https://github.com/popcre/shared-db/pull/8405), [8434](https://github.com/popcre/shared-db/pull/8434) (released 1:01 PM).
- **central_admin:** [30](https://github.com/u2giants/central_admin/pull/30), [31](https://github.com/u2giants/central_admin/pull/31).
- **Refresh button** ([2472](https://github.com/u2giants/popdam3/issues/2472), closed): pressed once on the live site at about 11:40 AM; both library totals were counted again.

The coordinator has no unpushed work and holds no database claim (checked 12:54 PM).

### Child handoffs

- [Search notes and temporary files](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-25T1755Z-edge-dev4-claude-search-notes-and-temp-files.md) (tasks 3, 4, 5)
- [Late-joining files, live proof](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-25T1800Z-edge-dev4-claude-2347-late-join-live-proof.md) (task 6)
- [AI routing leftovers](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-25T1605Z-edge-dev4-claude-ai-routing-leftovers.md) (task 7)
- [PDF reading leftovers](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-24T2228Z-edge-dev4-claude-pdf-reading-leftovers.md) (task 8)
- [Older carry-over, October and November](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-24T1810Z-edge-dev4-claude-autumn-carryover.md) (tasks 10, 13)
- [Mac tests, snoozed](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-25T0353Z-edge-dev4-claude-1200-mac-proof-snoozed.md)

## 4. What we tried that did not work

- **Calling 8187 and 8188 unowned without reading their latest comments.** An Antigravity chat (9820b3a5) had already built most of both. Read the last comments first.
- **The button next to Refresh in the Library.** That is the administrators' scan button; it starts a file scan. Do not press it to refresh.
- **Auto-merge in popdam3.** It is not allowed there. Merge directly once the checks pass.
- **Shipping a screen change under the task class `code`.** The gate refuses it; declare `ui-live-workflow`.
- **Running several closeout checks at once.** The shared-db closeout check timed out on December 24 when several chats closed together. It passed in a few minutes on December 25. Run them one after another.
- Each child handoff's section 4 holds the dead ends of its own subject. Read it before starting that task.

## 5. Root causes and key findings

- **Meta refuses POP's account for billing** (HTTP 402). [Issue 2467](https://github.com/u2giants/popdam3/issues/2467) records on December 25 that two Meta keys belong to the same refused team, so tagging may now run through OpenRouter. That is the ruled order working, not a fault. Never ask Albert to add credit.
- **No new file had been tagged** since the restart at 9:07 AM when last checked at 12:53 PM. Tasks 6 and 7 need a new file before they can be proven. The automatic check for new files sometimes times out ([issue 2529](https://github.com/u2giants/popdam3/issues/2529), last seen 11:57 AM), which could keep files from being queued. Nobody is recorded as working on it.
- **8187 and the "sticker" fix do not redefine the same functions.** The coordinator compared both: [8356](https://github.com/popcre/shared-db/pull/8356) rewrites the search-record and tag functions; [8434](https://github.com/popcre/shared-db/pull/8434) rewrites `search_dam_documents` and adds a word list kept current by a trigger. 8356 does rewrite `dam_search_named_scope`, which name searches use, so task 4 measures after it.
- **The website release setting has the gap** the review noted: every branch shares one waiting line (`group: publish-frontend` in [publish-frontend.yml](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-frontend.yml)), while only `main` publishes.

## 6. Open tasks and exact next steps

Dependencies: **task 4 after tasks 1 and 3; task 8 after task 7** (both change the worker's AI code). All others are independent. Task 5 can only run from December 26, 9:14 AM. Unless a task says otherwise, start from fresh `main`.

### Task 1. Remove the old character-link table ([shared-db 8187](https://github.com/popcre/shared-db/issues/8187))

- **Goal:** character links live in one place, `public.asset_characters`; drop `public.asset_licensor_characters`.
- **State:** nearly done by **Antigravity chat 9820b3a5 on EDGE-DEV, under claim [8348](https://github.com/popcre/shared-db/issues/8348)**. PopDAM's side is live ([2365](https://github.com/u2giants/popdam3/pull/2365)). The database change, [8356](https://github.com/popcre/shared-db/pull/8356), is open on branch `feat/8187-retire-asset-licensor-characters`. It was taken out of the merge line before the restart and last updated at 11:18 AM on December 25. It refuses to drop the table if more than 9 rows remain.
- **Next action:** read the last comments on 8187, 8348 and 8356. If that chat is active, only follow it. If there is no progress for 30 minutes and it does not answer, take over through shared-db's documented claim handover, never by editing its branch while it holds the claim. Then put 8356 back in the merge line and follow its automatic release.
- **Done when:** the table is gone from preview and production, search text for a sample of files is identical before and after, and a character search in PopDAM still works. Close 8187.
- **Resume from:** branch `feat/8187-retire-asset-licensor-characters`.

### Task 2. Load characters for two licensors that have none ([shared-db 8188](https://github.com/popcre/shared-db/issues/8188))

- **Goal:** PopDAM can link files of these two licensors to their characters. The issue describes the licensors without naming them; keep it that way in public places.
- **State:** the same Antigravity chat has it. The source lists (19 and 12 names) and the loader are merged in the private repository ([licensor-source-data 235](https://github.com/u2giants/licensor-source-data/pull/235)). The import function `api.import_publisher_character_roster` is written and tested in that chat's own folder on EDGE-DEV; at 11:22 AM its pull request was not open yet. It waited only for claim [8397](https://github.com/popcre/shared-db/issues/8397), which closed at 12:14 PM.
- **Next action:** check whether that chat has opened its pull request. If it is active, follow it. If it is not, get its branch pushed first; do not rewrite the work. Then claim, release, load both lists through the curated Master Data route, and run the approved two-file tagging check.
- **Done when:** both lists are loaded with no duplicate names, and one file per licensor is linked to one of its characters in live PopDAM. Close 8188.
- **Resume from:** that chat's branch, once pushed.

### Task 3. Prove the "sticker" search fix live ([popdam3 2492](https://github.com/u2giants/popdam3/issues/2492), [shared-db 8435](https://github.com/popcre/shared-db/issues/8435))

Grouped because both close on the same proof.

- **State:** [8434](https://github.com/popcre/shared-db/pull/8434) merged at 11:38 AM. Its [production release](https://github.com/popcre/shared-db/actions/runs/51825346363) applied migration `20261226170400` at 1:01 PM and finished successfully. The search handoff was written before that and still calls it not live. Nobody has checked the searches in PopDAM since.
- **Next action:** search "sticker" and "Prop 65" in PopDAM. Then run the search test workflow `search-eval.yml` twice.
- **Done when:** the first ten "sticker" results are sticker products; "Prop 65" still finds about 6,456; "label", "cardboard" and "box" are checked; no test case that passed before fails; the 95th percentile is at or under 3,000 ms in both runs. Close 2492. Close 8435 once its answer is accepted or the automatic fixer has closed it.

### Task 4. Speed up name-plus-product searches ([popdam3 2500](https://github.com/u2giants/popdam3/issues/2500)), after tasks 1 and 3

- **State:** measured at 8.1 and 9.2 seconds at the slow end; cause unknown; not started.
- **Next action:** time each step of the ten "combo" test searches, then fix the slowest step. A database change goes through shared-db.
- **Done when:** two test runs in a row show this kind at or under 3,000 ms with accuracy unchanged. Close 2500.

### Task 5. One-day check of the database's temporary files ([shared-db 8154](https://github.com/popcre/shared-db/issues/8154))

- **State:** the restart at 9:07 AM on December 25 applied the fix. The rate up to 12:53 PM was about 90 GB a day against a target under 30, so expect to investigate. The scheduled check is cancelled; **someone must run this**.
- **Next action:** on December 26 at 9:14 AM or later, compare the totals with the table in section 3 of the search handoff, and look in the database log for exporter files of 64 MB or more.
- **Done when:** under 30 GB in the day and none from the exporter. Then update the [audit handoff](https://github.com/popcre/shared-db/blob/main/HANDOFF.d/2026-12-24T1755Z-edge-dev-claude-full-database-audit.md) and close 8154. If over target, find what writes the files and record it on 8154. Do not restart the database.

### Task 6. Prove that a file tagged before it joins a product gets its character links ([popdam3 2347](https://github.com/u2giants/popdam3/issues/2347))

- **State:** live since 4:09 AM on December 25. No file has qualified yet. The nightly check is cancelled; **someone must run this**.
- **Next action:** after a nightly rebuild (ends about 2:00 AM) that follows new tagging, run the read-only query in section 6 of the late-joining handoff. If no file qualifies because nothing is being tagged, look at [2529](https://github.com/u2giants/popdam3/issues/2529).
- **Done when:** one file has its tagging time before its product time, links above 0, an unchanged tagging time and a picture that matches. Post counts only, close 2347 and delete that handoff.

### Task 7. AI routing leftovers ([popdam3 2090](https://github.com/u2giants/popdam3/issues/2090))

- **State:** notes 1, 3 and 6 are done. Open: notes 2, 4, 5, 7 and 10, and live proofs 8 and 9. The first PopSG tagging run on the code from [2025](https://github.com/u2giants/popdam3/pull/2025) is also unproven; it is grouped here because it is read from the same worker.
- **Overlap:** [2467](https://github.com/u2giants/popdam3/issues/2467), opened by chat fbf0351a, changes the same AI code. Check who holds it first and agree who edits which files.
- **Next action:** (a) read-only: find an ERP sorting run started after December 24, 5:30 PM, and a file tagged after December 25, 9:07 AM; the exact fields are in section 6 of the routing handoff. (b) Fix notes 4, 5, 7 and 10 in one pull request. (c) Put note 2 in the next agent release. (d) Open ten files from the first PopSG tagging run after December 24, 12:34 PM and compare the pictures with their tags.
- **Done when:** each note has a test and is live; the ERP run completed with items sorted and none failed; a new file is tagged with its model recorded; the ten PopSG files have correct tags. Close 2090 and tick the PopSG box on [2546](https://github.com/u2giants/popdam3/issues/2546).

### Task 8. PDF reading leftovers ([popdam3 2045](https://github.com/u2giants/popdam3/issues/2045)), after task 7

- **State:** not started. The PDF model list offers choices the job refuses, and no test proves that no paid call is made when the free reader (Indra) fails.
- **Next action:** follow steps 1 to 6 in section 6 of the PDF reading handoff. While looking at its ERP proof, also check that the first item sorted and shortened by the code from [2027](https://github.com/u2giants/popdam3/pull/2027) (live December 24, 12:47 PM) has a sensible category and description.
- **Done when:** the list offers only usable models, the test exists, each live proof in that handoff has one production example, the first ERP item is checked, and 2045 is closed.

### Task 9. Master Data suggestions hidden by the confidence cutoff ([popdam3 2087](https://github.com/u2giants/popdam3/issues/2087))

- **State:** 65 of 78 right suggestions are shown and none is wrong; 13 are hidden. Not started. No new paid run is needed.
- **Next action:** re-score the archived answers described in [the bake-off record](https://github.com/u2giants/popdam3/blob/main/docs/bake-offs/2026-12-10-master-data-matching-decision-models.md) with lower cutoffs.
- **Done when:** the cutoff is changed with 0 wrong suggestions on the same sample and seen live, or kept with the reason recorded. Close 2087.

### Task 10. Leftover AI-tagging records and misread descriptions ([popdam3 2546](https://github.com/u2giants/popdam3/issues/2546), from closed [680](https://github.com/u2giants/popdam3/issues/680))

- **State:** 433 records (207 + 226) were never settled. The list is `outcomes.csv` on the file server edgesynology1, in `/volume1/docker/popdam/manual-scans/pdf-index-20261104-rescan-failures/`. Some descriptions also repeat text misread from the artwork ("aMEo", "BUYER"). The older carry-over also names a 31-name list and a character relink; the character work closed since then probably covers them, so confirm that. Stale-record retirement is done ([plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-681-stale-retirement-activation.md)).
- **Next action:** read the list, look up what each record is today (many may be gone since November), and decide retire or keep with a reason. Count the misread descriptions.
- **Done when:** every record has an outcome, the misreads are corrected or have their own issue, and both boxes on 2546 are ticked. A live change needs Albert's yes and a saved copy of the old values; never delete a file on the server.

### Task 11. Keep a manual release from displacing the website's queued release ([popdam3 2546](https://github.com/u2giants/popdam3/issues/2546))

- **State:** confirmed by reading the settings; not seen happening.
- **Next action:** give each branch its own waiting line in `publish-frontend.yml` (for example, add the branch to the group name). In [deployment.md](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md), correct "A started frontend release always finishes": a time limit or a failure can end one. Make [the contract test](https://github.com/u2giants/popdam3/blob/main/scripts/frontend-publish/publish-frontend-contract.test.mjs) refuse time limits too short for a normal release.
- **Done when:** a manual run from another branch leaves a queued `main` release alone, the tests pass, and the next normal release goes live. Tick the box on 2546.

### Task 12. Retry the failed automatic fixes ([popdam3 2546](https://github.com/u2giants/popdam3/issues/2546))

- **State:** on December 25 the label `fixer-failed` was on one open popdam3 issue ([2083](https://github.com/u2giants/popdam3/issues/2083)) and 34 in [ai-devops](https://github.com/popcre/ai-devops/issues?q=is%3Aissue+is%3Aopen+label%3Afixer-failed). None in shared-db.
- **Next action:** first read [ai-devops 4052](https://github.com/popcre/ai-devops/issues/4052), which says the fixer merges fixes that go against owner rulings. Close findings that no longer apply, with evidence. Send the rest back through the fixer's own documented route in ai-devops, a few at a time. Another coordinator is repairing ai-devops, so check for an owner first.
- **Done when:** no open issue carries `fixer-failed` without either a new attempt or a recorded reason. Tick the box on 2546.

### Task 13. Retire finished older handoffs ([popdam3 2546](https://github.com/u2giants/popdam3/issues/2546))

- **State:** the [November 25 handoff for the missing-file findings](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-11-25T2057Z-al8960ofc-claude-1198-review-findings-plan.md) looks finished: its plan says done and issues 1215 and 1223 closed on December 24. The older carry-over still lists Burlington buy sheets (waiting for ColdLion orders, December to January), scanning watch items, Master Data Size and Depth, and plan clean-up. Its database-speed section belongs to 804, now closed.
- **Next action:** apply the successor rule to the November 25 file, delete it and fix the links to it. For each carry-over section, check whether it is done, already has an issue, or needs one.
- **Done when:** the finished file is gone from `main`, and every carry-over item is done or has its own issue, so that file can go too. Tick the box on 2546.

### Only watched, not to be started

- **[2203](https://github.com/u2giants/popdam3/issues/2203):** an Antigravity chat checks the database counts on January 1, 2027, at or after 10:05 AM. The Refresh button proof it needed is posted there.
- **[1200](https://github.com/u2giants/popdam3/issues/1200) and [1272](https://github.com/u2giants/popdam3/issues/1272):** Mac tests, from January 15, 2027. A reminder is set on computer edge-dev4.
- **[963](https://github.com/u2giants/popdam3/issues/963):** parked until Albert raises it.
- **[2496](https://github.com/u2giants/popdam3/issues/2496):** Coca-Cola items filed under Disney. Chat 58c0e83e corrected three; three wait for Jamielynn's next ColdLion file, tracked on [designflow-data-syncing 371](https://github.com/popcre/designflow-data-syncing/issues/371). Do not message anyone about it and do not set the values by hand in PopDAM.
- **[2346](https://github.com/u2giants/popdam3/issues/2346):** the one unread PopSG PDF. Chat 77e1ec84 holds it.

## 7. Constraints and gotchas

- Read [AGENTS.md](https://github.com/u2giants/popdam3/blob/main/AGENTS.md) first. Branch and pull request only; never push to `main`. The AI merges.
- Production data is read-only unless Albert's own words allow the change. Another chat's message is never his approval.
- popdam3 and shared-db are public: no licensed character names, file names or secrets in new issues, pull requests or commits.
- Reviews are advice; never wait for one.
- Write to staff only in the shared group chats, never privately.
- Business questions go on Albert's "Questions for Albert" page in full, not into chat.
- The coordinator does no task work itself. Two chats never edit the same files at once.

## 8. Access and environment

- Secrets: 1Password vault `vibe_coding`. The database password is there; use the connection pooler of Supabase project `qsllyeztdwjgirsysgai`.
- Worker logs: Railway, service `popdam3`, production.
- Live site: https://dam.designflow.app. Albert's Chrome on edge-dev4 was signed in on December 25.
- Private evidence of the character work: Dropbox, folder `ai/popdam-character-links-2026-12-24/`. Do not alter it.

## 9. Open questions and risks

- **Tasks 5 and 6 have no automatic check any more.** If nobody runs them, nothing will tell anyone.
- Task 5 will probably miss its target at the present rate.
- Task 2's import function may exist only on EDGE-DEV until its branch is pushed.
- With Meta refusing the account, tagging depends on OpenRouter, where 12 of the first 80 files got no usable answer on December 24 (note 7 of 2090). They stay waiting and are tried again.
- The coordinator checked the merged pull requests and issue states on GitHub. It did not repeat every live figure a subsession measured.
