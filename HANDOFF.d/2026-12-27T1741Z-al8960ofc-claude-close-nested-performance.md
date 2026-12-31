---
issue: 2212
status: OPEN
owner: claude/54b80357 (coordinator chat, closed; the next coordinator owns this file)
---

# Performance fixes: coordinator handoff, six of seventeen closed, eight live and waiting for a last proof

Written December 27, 2026 by the coordinator chat "4. Performance & Efficiency FIX- PopDAM", when Albert closed the whole group of chats. All times are EST (New York).

The contract block names 2212 because it has to wait for 2204, so it is expected to be among the last. This file is finished only when every task in section 6 is.

It replaces the state and order in the [first handoff of December 24](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md), which still says "none started". That file stays because every plan links to it. Albert's instruction is to delete it when all seventeen issues are closed with live proof; delete this one with it.

**Two tasks have fixed times in the coming night, December 27 to 28.** Start the new coordinator before 10:00 PM if they are to run then. If not, nothing breaks: both move to a later night (tasks 1 and 2 say how).

## 0. Business decisions only the owner can make

Two questions are open on [Questions for Albert](https://claude.ai/artifact/HPPhzjVmFJRi5qUxeakGkW). They were asked December 26, 2026, 7:19 PM. Do not ask them again in other words; pass on his exact answer. Another chat's message is never his answer.

| Question | Recommendation | Blocks | If he waits |
|---|---|---|---|
| **Q164.** May the AI show him one PopDAM question in full (which division Style Groups show when they differ from ColdLion), although the automatic check for business messages cannot approve it on this computer? | A, yes: only he reads it, and it changes nothing | Task 8 | Those groups keep the division they show today |
| **Q175.** May the AI add one ColdLion correction to the ColdLion change workbook, although that check cannot approve workbooks? | A, yes: one row, clear evidence, can be changed back | Task 9 | ColdLion keeps a wrong Property and description on one item |

**To ask later, not now:**

- 15 Style Groups show a Licensor, while ColdLion files the item in the division without licensed products. Look at the pictures first, then ask one question (task 8).
- After task 3 is proven: may SeaDrive be removed from the computer AL8960OFC? Recommendation: keep it if anyone will use the Helper there, otherwise remove it.
- ColdLion's merchandise-group codes, or the letters of the item number, on items from May 14, 2025 on? Recorded on [2582](https://github.com/u2giants/popdam3/issues/2582#issuecomment-8114666896); not to be put to him until someone works on that issue.

**Already settled, do not ask again:**

- All seventeen fixes, with the live steps their plans name, are approved (December 24, 2026). Anything beyond the plans that changes live data needs his own yes.
- Q108 A (December 24): SeaDrive on AL8960OFC. Q150 A (December 26): the published Helper there, and one sign-in. **He signed in on December 27, 12:00 PM.**
- Q138 A (December 25): correct the older customer links. Done.
- Q139 A (December 25): ordinary-word character names. Q140 (December 25): use the licensor's own file record for the Property. Q154 A (December 26): run all style-guide files and add the official Property.
- Q141, his words (December 25): "right now it can show ColdLion's Property and division on Style Groups whose files disagree. But we need to get to the bottom of the problem and fix it at the source, not just apply bandaids".
- He said no new style-guide files are likely for a couple of weeks (December 25), so issue 2199 is watched by stored checks instead of an open chat.

## 1. What this application is

PopDAM (https://dam.designflow.app) is POP Creations' internal library of product artwork and documents. PopSG (https://sg.designflow.app) is its style-guide side and shares the code. Everything is in https://github.com/u2giants/popdam3, branch `main`. Its data is in one Supabase Postgres database (project `qsllyeztdwjgirsysgai`) shared with other POP applications; that database's structure is changed only in https://github.com/popcre/shared-db.

| Part | Folder | What a merge does |
|---|---|---|
| Website (React, Vite) | [src](https://github.com/u2giants/popdam3/tree/main/src) | publishes it; live version at https://dam.designflow.app/version.json |
| Server functions (Supabase) | [supabase/functions](https://github.com/u2giants/popdam3/tree/main/supabase/functions) | releases them at once |
| Worker for long jobs (Railway) | [apps/worker](https://github.com/u2giants/popdam3/tree/main/apps/worker) | restarts it, which interrupts running jobs |
| Bridge agent on the office file server | [apps/bridge-agent](https://github.com/u2giants/popdam3/tree/main/apps/bridge-agent) | builds a version; installing is a separate step |
| Windows agent that draws pictures of files | [apps/windows-agent](https://github.com/u2giants/popdam3/tree/main/apps/windows-agent) | publishes a version that installs itself when idle |
| Desktop Helper on staff computers | [apps/popdam-helper](https://github.com/u2giants/popdam3/tree/main/apps/popdam-helper) | publishes it to all staff |

A merge under `packages/agent-common` or `packages/path-filters` also builds a new bridge version.

Words used below: a **Style Group** is one product's set of files. **ColdLion** is the company's ERP and decides item facts. The **rebuild** is the nightly job (1:00 AM) that puts files into Style Groups.

## 2. What we set out to do, and why

On December 24, 2026 Albert asked for a performance review ([report](https://github.com/u2giants/popdam3/blob/main/docs/audit-2026-12-24-performance.md)). It gave seventeen issues, 2197 to 2213, each with a plan in [docs/plans](https://github.com/u2giants/popdam3/tree/main/docs/plans). He asked for one coordinator with a nested chat for each issue. **The goal: every one of the 17 is fixed, merged, deployed and proven live, then closed.** He also started three extra jobs: the older customer links (done), the Library's Customer filter, and the nightly rebuild (popcre/shared-db issue 8411).

## 3. Current state (checked December 27, 2026, about 12:40 PM)

| Issue | State | Task |
|---|---|---|
| [2197](https://github.com/u2giants/popdam3/issues/2197) scans re-reading files, old pictures | live; 30 of 743 marked files left | 5 |
| [2198](https://github.com/u2giants/popdam3/issues/2198) filter lists loaded while closed | live | 6 |
| [2199](https://github.com/u2giants/popdam3/issues/2199) PopSG tagging passes | live; two proofs need new style-guide files | 10 |
| [2200](https://github.com/u2giants/popdam3/issues/2200) missing-file rechecks | **closed**, live proof | |
| [2201](https://github.com/u2giants/popdam3/issues/2201) shared job record | live | 7 |
| [2202](https://github.com/u2giants/popdam3/issues/2202) job status requests | **closed**, live proof | |
| [2203](https://github.com/u2giants/popdam3/issues/2203) recounting the library | live since December 25 ([2470](https://github.com/u2giants/popdam3/pull/2470), done by an Antigravity chat) | 11 |
| [2204](https://github.com/u2giants/popdam3/issues/2204) idle agents asking for work | not started | 12 |
| [2205](https://github.com/u2giants/popdam3/issues/2205) agent status payload | **closed**, live proof | |
| [2206](https://github.com/u2giants/popdam3/issues/2206) PopSG character names | code live; 66,761 of 225,774 files run | 1 |
| [2207](https://github.com/u2giants/popdam3/issues/2207) unchanged records rewritten | **closed**, live proof | |
| [2208](https://github.com/u2giants/popdam3/issues/2208) Library double load | **closed**, live proof | |
| [2209](https://github.com/u2giants/popdam3/issues/2209) rebuild batch size | decided: stays 200 | 4 |
| [2210](https://github.com/u2giants/popdam3/issues/2210) repeated lookups | not started, may not be needed | 13 |
| [2211](https://github.com/u2giants/popdam3/issues/2211) Master Data reloads | **closed**, live proof | |
| [2212](https://github.com/u2giants/popdam3/issues/2212) PDF memory | not started | 14 |
| [2213](https://github.com/u2giants/popdam3/issues/2213) check-out wait | released in Helper 1.4.33 | 3 |

**Correction:** the coordinator's progress table and its chat said until December 27 that 2203 was not started and waited for Albert's word. That was wrong. It is live, and nothing is needed from him.

Everything is committed, pushed and merged. No pull request of this group is open. No claim, lock or release turn is held: every chat's shared-database closeout check passed, and the coordinator's own at 12:36 PM.

**Records to keep up to date:** the [progress table](https://github.com/u2giants/popdam3/issues/2197#issuecomment-8050018811) and the [tidy ledger](https://github.com/u2giants/popdam3/issues/2197#issuecomment-8071817084), both edited in place on issue 2197.

### Tree closed

All of these ran on the computer AL8960OFC. "Wrapped up" means finished, clean and not archived: archiving needs Albert's word, and their work folders can go with them.

| Chat | Id | Result |
|---|---|---|
| Performance 2197: scan picture loop | `local_23678537-f0a4-4f52-8850-50f905299cf4` | wrapped up, branches landed |
| Performance 2198: closed filter lists | `local_a27a76f7-531e-4556-87ef-0765d3729db4` | wrapped up, branches landed |
| Library Customer filter returns no style groups (started by 2198's chat) | `local_ba3d0a93-5517-41ba-9ab4-9a796b53b7d1` | wrapped up, branches landed |
| Performance 2199: PopSG tagging passes | `local_e09c80ee-e26f-4142-8b32-a3b124d70546` | archived December 25 |
| Performance 2200: missing-file rechecks | `local_c999a156-1b56-4c83-b736-fb20da9e64dd` | done, wrapped up, branches landed |
| Performance 2201: shared job record size | `local_9461aca2-54fb-4447-ba0c-3c1482fcfc39` | wrapped up, branches landed; its shared-db work folder holds one untracked `.mcp.json` nobody claims, so look at it before removing the folder |
| Performance 2202: job status requests | `local_af003d5a-c39a-4a56-906d-bfb6ce48f3b1` | done, wrapped up, branches landed |
| Performance 2205: agent status payload | `local_5b1ac106-40b4-4633-88c4-27b0227eb7e5` | archived December 25 |
| Performance 2206: PopSG character names | `local_a86e37fd-81a1-4133-8379-30346205fe86` | wrapped up, branches landed |
| Performance 2207: unchanged file records | `local_8385f452-fee9-451e-ba3f-e82815822f76` | done, wrapped up, branches landed |
| Performance 2208: Library double load | `local_19776fb5-ec7b-4808-977f-e3170f681f82` | archived December 25 |
| Performance 2209: nightly rebuild batches | `local_fefb24ab-d2e0-49f6-b931-e46d3e241fa0` | wrapped up, branches landed |
| Performance 2211: Master Data reloads | `local_f84ca52d-55d7-4cba-a527-df9a35e9c9e6` | archived December 25 |
| Performance 2213: checkout wait | `local_0b687183-5692-46b4-b15f-f995961fb6e0` | wrapped up, branches landed |
| Stop the nightly rebuild rewriting the same groups | `local_0b335fae-f782-4199-820a-e5fa6585ff66` | wrapped up, branches landed |
| Check 2,254 older customer links | `local_246235d4-f2c6-4742-9855-030c45181ebb` | archived December 25 |

### Landed (each checked as merged)

- 2197: 2236, 2321, 2432, 2433, 2621, 2626, 2687
- 2198: 2238, 2252, 2689
- 2199: 2305, 2333, 2423, 2568
- 2200: 2244, 2625
- 2201: [shared-db 8274](https://github.com/popcre/shared-db/pull/8274), 2311
- 2202: 2334, 2348, 2429, 2611
- 2203: 2470 (not by this group)
- 2205: 2235, 2259
- 2206: 2469, 2538, 2604, 2639, 2646, 2686; shared-db [8426](https://github.com/popcre/shared-db/pull/8426), [8472](https://github.com/popcre/shared-db/pull/8472), [8514](https://github.com/popcre/shared-db/pull/8514), [8578](https://github.com/popcre/shared-db/pull/8578)
- 2207: 2339, 2361, 2610
- 2208: 2263, 2390
- 2209: 2612, 2690
- 2211: 2302, 2401, 2421
- 2213: 2507, 2532, 2541, 2685
- Rebuild (shared-db 8411): [shared-db 8417](https://github.com/popcre/shared-db/pull/8417), 2574, 2577, 2586, 2613, 2693
- Customer filter and links: 2314, 2424, 2691, 2692; shared-db [8333](https://github.com/popcre/shared-db/pull/8333), [8358](https://github.com/popcre/shared-db/pull/8358), [8425](https://github.com/popcre/shared-db/pull/8425)

A bare number is a pull request at `https://github.com/u2giants/popdam3/pull/<number>`.

### Child handoffs

They hold the detail of their tasks: exact queries, limits, ways back. Do not edit them; the chat that finishes a task deletes its file.

- Task 1: [PopSG tag run](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1725Z-al8960ofc-claude-popsg-tag-run-night-2.md)
- Tasks 2, 8 and 9: [Style Group rebuild](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1729Z-al8960ofc-claude-8411-rebuild-proof.md)
- Task 3: [check-out proof](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1721Z-al8960ofc-claude-2213-checkout-proof.md)
- Task 4: [weekly rebuild check](https://github.com/u2giants/popdam3/blob/235938348be4c7e301f85ee2fb8b12d14520e068/HANDOFF.d/2026-12-27T1730Z-al8960ofc-claude-2209-weekly-rebuild-check.md)
- Task 5: [final picture count](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1725Z-al8960ofc-claude-2197-scan-picture-loop.md)
- Task 6: [filter-list call count](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1724Z-al8960ofc-claude-2198-call-count-check.md)
- Task 10: [PopSG tagging live proofs](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-25T1924Z-al8960ofc-claude-popsg-tagging-live-proofs.md)
- Task 15: [customer link proof](https://github.com/u2giants/popdam3/blob/c768e767a83286853b33285efa32698472d86fc2/HANDOFF.d/2026-12-27T1726Z-al8960ofc-claude-customer-link-proof.md)
- Task 16: [Master Data first load](https://github.com/u2giants/popdam3/blob/98a572c138c8bda01a6fea582ca589e545232269/HANDOFF.d/2026-12-25T1648Z-al8960ofc-claude-master-data-first-load-gap.md)

### Reminders and stored checks

The coordinator's three in-chat reminders (2197, 2198, 2201) and every child's timer are gone. Three checks are stored in the Claude app on AL8960OFC. They run only while the app is open there, otherwise at its next start, and may stop to ask for a permission:

| Stored check | When | Issue |
|---|---|---|
| `popdam-2197-final-check` | December 29, 2026, 10:12 AM, once | 2197 |
| `popsg-short-run-check` | weekdays about 5:35 PM from January 1, 2027 | 2199 |
| `popsg-weekly-full-pass-check` | weekdays about 6:09 PM from January 1, 2027 | 2199 |

## 4. What did not work

- **A rebuild batch of 500** (2209). Two nights were slower than 200. Do not try it again; the reason is in [configuration.md](https://github.com/u2giants/popdam3/blob/main/docs/configuration.md).
- **Large parts in the PopSG run** (2206). Parts of 10,000 files and more filled the database's disk with change log. The limits in the child handoff come from that night.
- **Following ColdLion's merchandise-group codes in the rebuild.** The codes changed meaning in May 2025, so older items would have got new codes beside old names.
- **Treating the newest submission PDF as higher than ColdLion.** The coordinator said so once and was wrong. Only the licensor's live submissions site outranks ColdLion (ruling 6.50 in the business rules).
- **Starting nested chats on an automatic turn.** The app refuses it; only a card is possible. On a turn that Albert writes, chats can be started directly, so start as many as are due on his first message.
- **Trusting an "issue not started" list without opening the issue.** 2203 had been live for two days. Read each issue's newest comments before starting a task.
- **Asking the business-message check to approve a workbook or a question text.** It answers `trusted-delivery-authority-unavailable`. Withhold; do not go round it.
- **Checking the search service on the server during the outage of December 27.** One command there was refused by the app's permission check. It was not retried, and the outage was handled by issue 2190's chat. Nothing is left to do here.

## 5. Findings

- Two rules disagreed about which files need a picture; that caused both the endless scan work and the old pictures (2197).
- The nightly rebuild judged a group by one batch of files at a time, so it wrote the same groups about 4.5 times. Group writes fell from 13,759 to 351 on the first night with the new function.
- `refresh_style_group_primaries` still saves all 11,753 groups every night without need. That is part of task 2.
- **The database's own statistics were reset on December 26, 2026, 6:22 PM** by an upgrade. Any figure taken before that must not be compared with a total after it. This matters for 2203 and 2210; 2198 and 2201 already use another method.
- The rebuild's last step, character links for files that join a product late, timed out on December 26 and 27. That belongs to [2347](https://github.com/u2giants/popdam3/issues/2347).
- The 1:00 AM rebuilds of December 14 to 22 all ended with an error, although the saved "last full run" date says December 22. Not traced. So there is no earlier full run to compare with in task 4.
- [2581](https://github.com/u2giants/popdam3/issues/2581) is closed as done. Its own comparison with ColdLion ran every 3 hours; 2574 compares every file once a day.
- Decided by the coordinator December 27, 2026: the PopSG tagging job's failure list (up to about 120 KB while it runs) stays as it is. It is small and goes when the job ends. No issue.

## 6. Exact next steps

### How to run it

1. Open the issues first and read the newest comments, then start one nested chat for each task that is due: model `claude-opus-5-6`, effort low, fresh context, own worktree from current `origin/main`. At most five at once. Write no fix yourself.
2. A dated check is a short chat started at its time. Do not keep a chat open for days.
3. Agree every release turn on [2053](https://github.com/u2giants/popdam3/issues/2053) before merging. On December 27, issue 2039 holds the **bridge** turn (1.17.26 is installed, 1.17.27 is next), and 2193 has asked for a bridge and Windows turn after it.
4. Check each result yourself: open the pull request, confirm the live version contains the merge, and confirm the evidence is on the issue. Then update the plan's STATUS and the progress table, and close the issue only with live proof.
5. If a chat makes no progress for 30 minutes, stop it and give the work to a new one.

### Calendar

| When | What | Task |
|---|---|---|
| December 27, before 10:00 PM | ask on 2053 for the night alone | 1 |
| December 28, 12:35 to 12:55 AM | save the Style Group values | 2 |
| December 28, after 2:20 AM | second proof night | 2 |
| December 28, after 2:25 AM and after task 2's check | resume the PopSG run | 1 |
| December 28, about 1:36 PM | new files get their customer link | 15 |
| December 29, 12:50 AM and 2:15 AM | weekly full rebuild (perhaps December 30) | 4 |
| December 29, after 10:12 AM | final picture count | 5, then 12 |
| December 31, from 7:32 PM | filter-list count | 6 |
| December 31, after 11:00 PM | job record after a week | 7 |
| January 1, 2027, from 10:05 AM | library counts after a week | 11 |
| January 1 to February 26, 2027, weekdays | PopSG tagging proofs (stored checks) | 10 |
| January 2, 2027, or later | measure whether 2210 is still needed | 13 |

### Task 1. Finish the PopSG tag run (issue [2206](https://github.com/u2giants/popdam3/issues/2206))

- **Goal:** every style-guide file has its character and official Property tags.
- **State:** 66,761 of 225,774 files done on December 27, 2:31 to 4:47 AM. Left: 159,013 files and the folder step. The job is stopped and nothing resumes it. Before-values are saved privately.
- **Next action:** follow section 6 of the child handoff exactly. Before 10:00 PM on the evening before the run, answer the offer on 2053 to set the worker's night limit back to 1 job. If that moment is missed, use the next night.
- **Never** press start or rebuild for file tagging on the PopSG settings page: it begins again at the first file, without the disk limits.
- **Then:** the job should record the real error text when a save fails (small change, own worker turn, coordinator sees it before merging).
- **Done when:** all files and the folder step are done, no file keeps tags from before the run, totals are compared with the forecast, ten files are checked in PopSG, figures and time per file are on the issue, and the error-text change is live. Then close 2206.
- **After:** task 2's night check on the same night. **Machine:** AL8960OFC, awake, app open. **Branch:** fresh from main.

### Task 2. Prove the nightly rebuild twice, then finish it (issue [shared-db 8411](https://github.com/popcre/shared-db/issues/8411))

- **Goal:** the nightly rebuild saves a group only when something changed.
- **State:** first proof night good: 351 writes on 351 groups, all 368 predicted groups right. Files checked were still 100,505. Expected on December 28: about 66,346 files and about 11 writes, plus the day's changes.
- **Next action:** section 6, steps 1 to 3, of the child handoff. The 47 groups changed by [2574](https://github.com/u2giants/popdam3/pull/2574) are counted apart. If the night is missed or not clean, use the next night that is **not** the weekly full run (December 29 or 30).
- **Then, after two good nights:** one claim-first change in shared-db with two parts: ColdLion items that are not current decide nothing (about 137 groups change once), and groups whose cover did not change are not saved. First check that nothing relies on every group's `updated_at` moving each night. Load the skill `shared-db-change`.
- **Also:** check 2574 and the automatic fix [2682](https://github.com/u2giants/popdam3/pull/2682) after a day of use, with the result on [2512](https://github.com/u2giants/popdam3/issues/2512). 2682 was merged December 27, 12:16 PM, and nobody has checked it live. The questions put to 2581's chat on [2583](https://github.com/u2giants/popdam3/pull/2583) were still unanswered at 12:20 PM; that chat is finished, so a week of daily comparisons without unexplained differences is enough.
- **Done when:** both nights are on 8411, the change is on production, the predicted groups changed once, the next night saves only real changes, and 8411 is closed.
- **Machine:** one with the private folder named in the child handoff. **Branch:** fresh from main in each repository.

### Task 3. Prove the faster check-out (issue [2213](https://github.com/u2giants/popdam3/issues/2213))

- **Goal:** checking out a file that is already on the computer no longer waits six seconds, and no half-downloaded file is ever opened.
- **State:** Helper 1.4.33 is installed on AL8960OFC and Albert is signed in. Two test files are in PopDAM: one on that computer, one not downloaded. The old Helper version and settings are saved.
- **Next action:** section 6 of the child handoff, from step 1. If the Helper is closed, start it from the Start menu. Do not open, preview or copy the test file that is not downloaded before the test.
- **Done when:** all timings and file comparisons are on the issue, both files are checked in intact, the test files and the added SeaDrive setting are removed, and the coordinator has checked it. Then ask the SeaDrive question in section 0 and close 2213.
- **No waiting.** It can start at once. **Must run on AL8960OFC.** **Branch:** fresh from main.
- **Watch:** [2575](https://github.com/u2giants/popdam3/pull/2575) (Helper 1.4.34, another group) waits for Albert's word. If it is released first, the Helper updates itself; that is fine if the new version still contains the fix.

### Task 4. Watch the weekly full rebuild (issue [2209](https://github.com/u2giants/popdam3/issues/2209))

- **Goal:** know that a full rebuild finishes in good time at a batch size of 200.
- **State:** the setting is 200. The December 27 nightly run took 594 s with 503 calls, the slowest 1.84 s, and 0 failed.
- **Next action:** December 29, about 12:50 AM, take the first reading; about 2:15 AM confirm that it was the full run and measure it. Exact queries and pass conditions: [comment on 2209](https://github.com/u2giants/popdam3/issues/2209#issuecomment-8126151795). If it was not the full run, repeat on December 30.
- **Done when:** the figures are on the issue against each condition, live proof is ticked, the child handoff is deleted and 2209 is closed. **Branch:** fresh from main.

### Task 5. Close the picture fix (issue [2197](https://github.com/u2giants/popdam3/issues/2197))

- **Goal:** edited files show their new picture, and scans no longer read the same files again and again.
- **State:** all five steps live. Left on December 27, 12:20 PM: 30 of 743 marked files, and 510 edited files. 7,547 pictures were requested, none twice, none failed.
- **Next action:** on December 29, after 10:12 AM, read the stored check's comment on the issue. If there is none by the end of the day, run the queries in section 6 of the child handoff.
- **Done when:** both lists are near 0 with every file left explained, no healthy file is requested repeatedly, live proof is ticked, the handoff is deleted and 2197 is closed. **Branch:** fresh from main.

### Task 6. Close the filter-list fix (issue [2198](https://github.com/u2giants/popdam3/issues/2198))

- **State:** live since December 24 and checked.
- **Next action:** December 31, at or after 7:32 PM, run the query in [this comment](https://github.com/u2giants/popdam3/issues/2198#issuecomment-8126132609) for December 28, 29 and 30. Do not leave it for long: the request logs are kept for a limited time.
- **Done when:** at least 20 Library counts, each list at most 0.5 per Library count, posted on the issue; then tick, delete the child handoff, close. **Branch:** fresh from main.

### Task 7. Close the job-record fix (issue [2201](https://github.com/u2giants/popdam3/issues/2201))

- **State:** live: 587 entries down to 33; one-day check passed.
- **Next action:** December 31, after 11:00 PM, run queries A and B in [this comment](https://github.com/u2giants/popdam3/issues/2201#issuecomment-8126130406).
- **Done when:** overdue 0, provider pointers 1, undated 7, reconciled 2, and all 8 daily runs of December 24 to 31 succeeded; then tick live proof, set STATUS row 3 to done and close. **Branch:** fresh from main.

### Task 8. The division question, and the 15 groups (issue [2512](https://github.com/u2giants/popdam3/issues/2512))

- **Waits for:** Albert's A on Q164, in his own words.
- **Next action:** refresh the counts in the private text (child handoff, step 6), post it on the Questions page under a new number, and mark Q164 answered. If he then says yes to the division question itself, save all values, count what will change, switch the setting on through PopDAM's own settings route (not between midnight and 5:00 AM), and prove that a second full run writes 0.
- **The 15 groups** in section 0 need no answer to start: look at the pictures, then ask him one question.
- **Done when:** his answers are carried out, no file of a current ColdLion item differs on division except those on the leave-alone list, and the child handoff can go.
- **After:** the switch-on waits for task 2's second good night, because that night cannot be a proof night. **Branch:** fresh from main.

### Task 9. One ColdLion correction

- **Waits for:** Albert's A on Q175, in his own words.
- **Next action:** load the skill `coldlion-mg-changes`, run its check again, and add the one row to the existing ColdLion change workbook (child handoff, step 7). Never make a new workbook.
- **Done when:** the row is in the workbook, the check says OK, and Q175 is marked answered. No issue: Q175 is its record. A few minutes; the coordinator may give it to task 8's chat.

### Task 10. Two proofs that need new style-guide files (issue [2199](https://github.com/u2giants/popdam3/issues/2199))

- **State:** live. The full run of December 25 walked the library once instead of three times: 434 of 434 files tagged.
- **Next action:** none until the two stored checks report from January 1, 2027. They post on the issue and turn themselves off.
- **Done when:** both dated proofs are on the issue. Then verify, tick, delete the child handoff and close. Turn off any stored check still on after February 26, 2027.

### Task 11. Close the library-count fix (issue [2203](https://github.com/u2giants/popdam3/issues/2203))

- **State:** live since December 25, 10:05 AM; the first live check passed. The work was done by another chat, so read the whole issue first.
- **Next action:** January 1, 2027, at or after 10:05 AM, make the seven-day comparison in the issue and in [the plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2203-library-counts.md). Its starting figures come from the database statistics, which were reset on December 26: decide first whether to count from the reset or to use the request logs, as 2198 does, and write the choice on the issue. Each press of the new Refresh button adds one of each count.
- An Antigravity reminder for January 1, 10:10 AM exists but is switched off. Check the issue so the work is not done twice.
- **Done when:** the figures show at most one of each count in five minutes per person apart from Refresh, live proof is ticked and 2203 is closed. **Branch:** fresh from main.

### Task 12. Let idle agents ask for work less often (issue [2204](https://github.com/u2giants/popdam3/issues/2204))

- **After:** task 5, otherwise its figures mix with the picture backlog.
- **State:** not started. Nearly half of all agent requests, about 92,000 a day, ask for work that is not there.
- **Next action:** the "Lead launch prompt" in [the plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2204-idle-agent-polling.md), from step 1. Recheck the code first: the plan cites `main` at `7be17764f`. Step 2 needs a Windows agent turn, step 3 a bridge turn; ask on 2053.
- **Done when:** the plan's "You'll know it worked when" is on the issue after one day of figures, and 2204 is closed. **Branch:** fresh from main.

### Task 13. Measure whether repeated lookups still matter (issue [2210](https://github.com/u2giants/popdam3/issues/2210))

- **After:** January 2, 2027, 12:46 PM: one week after 2197's last step and 2207 went live.
- **Next action:** step 1 of [the plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2210-ingest-repeated-lookups.md): measure again, from the statistics since the reset. If the cost is gone, write that with the figures and close the issue. Otherwise do steps 2 and 3, with a server-function turn from 2053.
- **Done when:** the figures decide it, and 2210 is closed. **Branch:** fresh from main.

### Task 14. Release PDF memory (issue [2212](https://github.com/u2giants/popdam3/issues/2212))

- **After:** task 12, because both change the bridge and the Windows agent.
- **Next action:** the "Lead launch prompt" in [the plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2212-pdf-memory-release.md), from step 1.
- **Done when:** the plan's measurement after the release is on the issue, and 2212 is closed. **Branch:** fresh from main.

### Task 15. New files get their customer link (issues [2299](https://github.com/u2giants/popdam3/issues/2299) and [shared-db 8331](https://github.com/popcre/shared-db/issues/8331))

- **State:** automatic linking is live; nobody has yet seen a new file or group get its link. The 2,254 older files are already corrected; do not touch them.
- **Next action:** December 28, about 1:36 PM, then each weekday until it passes, run the query in [this comment](https://github.com/u2giants/popdam3/issues/2299#issuecomment-8126185700).
- **Done when:** linked is at least 1 and missed is 0, the files show for that customer in the live Library, the completion record for 8331 is made as the child handoff says, and both issues are closed. The box about a new group needs a group row. **Branch:** fresh from main.

### Task 16. Tidy at the end

- **At any time:** the header of [plan 2205](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2205-agent-status-payload.md) still says `status: open` although the issue is closed. Correct it and refresh the document index.
- **Successor review:** [2380](https://github.com/u2giants/popdam3/issues/2380) was closed by the automatic fix [2597](https://github.com/u2giants/popdam3/pull/2597). Check that it covers both open points in the Master Data handoff; if so, delete that handoff, otherwise reopen the point.
- **When all seventeen are closed with live proof:** delete the first handoff and this one, correct every link to them, and tell Albert it is done.

### Seen, not part of the seventeen, not started

Do not start these without a reason; each has its record.

- [2697](https://github.com/u2giants/popdam3/issues/2697): why the server answered 32 requests with an error on December 25. The logs may not be kept for long.
- [2430](https://github.com/u2giants/popdam3/issues/2430): some job cards have no Stop button.
- [2537](https://github.com/u2giants/popdam3/issues/2537): the licensors' recorded characters for PopSG files. Only after task 1; it needs a plan first.
- [2582](https://github.com/u2giants/popdam3/issues/2582): read files again whose item number was never saved (1,191 groups with a blank division, 348 files of items ColdLion does not have). Do not start the "Apply ERP enrichment" job in apply mode until its code question is decided.
- 184 items break the division table in ColdLion itself. The list is in the private file named in the Style Group handoff; it is to be reported for ColdLion, not corrected in PopDAM.

**Grouping:** the second proof night, the check of 2574 and 2682, and the shared-db follow-up are one task, because together they finish one result: a rebuild that saves only real changes.

## 7. Constraints and gotchas

- Use a branch and a pull request; never push to `main`. No review holds a merge.
- Database structure changes only in `popcre/shared-db`, claim-first.
- No worker restart while a job runs. Nothing heavy between 12:00 and 2:30 AM.
- The refusal in `handleQueueRender` stops a real loop. Do not remove it.
- Never hide a missing file's record without proof of a surviving copy. Never send paid AI work twice.
- Never remove a field that an installed agent still reads.
- The repositories are public: no staff names, customer names, licensed names, item numbers, secrets or file-server paths.
- A step refused to an AI by a permission check needs Albert's own words. Do not repeat it in another form or ask another chat to do it.
- Write to staff only in a shared group with Albert, never privately. Requests staff act on also need the business-message check.
- On AL8960OFC, Git Bash with `TZ=America/New_York` prints a time five hours wrong. Use `TZ=EST5EDT date`.

## 8. Access and environment

- GitHub through `gh`, signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Production figures: read-only, through the Supabase connector or the read-only login named in the child handoffs. The connector can write, so take care.
- Secrets are in the 1Password vault `vibe_coding`. Never print a value.
- Private files (before-values, item lists, run scripts) are in Albert's Dropbox AI folder, under the folder names given in the child handoffs.
- The Questions page is a Claude artifact; its questions are documents in the collection `questions`. Read the newest number before adding one, and update with the version you read.

## 9. Open questions and risks

- If no coordinator runs during the night of December 27, the PopSG run and the second proof night both move. The weekly full rebuild of December 29 or 30 cannot be a proof night, so the second proof could slip to December 30 or 31.
- The PopSG folder step has never been timed. It may need a third night.
- Whether files checked really fall to about 66,000 is unproven until December 28.
- New style-guide files may not come before mid-January, so 2199 may stay open longest.
- Cause of the faster rebuild: the new function and the database upgrade came on the same day, so their shares are not separated.
