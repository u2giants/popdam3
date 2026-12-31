---
issue: 2186
status: OPEN
owner: claude/87d4e419 (coordinator chat, closed; the next coordinator owns this file)
---

# Best-practices fixes: coordinator handoff, five of eleven closed

Written December 27, 2026 by the coordinator chat "5. Best Practices & Language-Specific FIX- PopDAM", when Albert closed the whole group of chats. All times are EST (New York).

The contract block names 2186 because it cannot close before January 15, 2027, so it is expected to be the last of the eleven. This file is finished only when every task in section 6 is.

This file replaces the state and the order in the [first handoff of December 24](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md). That file still says "none started", which is no longer true. It stays only because every issue links to it; delete it together with this one.

## 0. Business decisions only the owner can make

**Blocking. Asked on December 27, 2026, not answered.** The safety checks refused these steps to an AI without Albert's own words. A coordinator's message does not count, and nobody may work around the refusal. Put all three to him in one message at the start, then pass his exact words on.

| # | Question for Albert | Recommendation | Blocks | If he waits |
|---|---|---|---|---|
| A | May the outage email be extended to notice searches that are too slow? This needs two changes to the server setup: a new download source for its add-ons, and the email change itself. | Yes | Task 1, steps 1 and 2; tasks 7 and 8 | A search outage like the one on December 27 sends no email |
| B | May the clearer error messages and searchable logs go live, and may one harmless wrong request be sent to the live site as proof? | Yes | Task 2 from its release on | Staff see vague errors when a request is wrong; faults in part of the server are harder to find |
| C | May the repaired desktop Helper go out to staff, and may its backup upload then be switched on? | Yes | Task 3, and one proof in task 4 | A check-in fails when a computer cannot write to the file server directly; the old file stays safe |

**Already settled, do not ask again:**

- The Mac checks wait until January 15, 2027 (December 24, 2026).
- Outage email: a check every 5 minutes, one email per outage, only after two failed checks in a row, to Albert (December 24, 2026, "Q90: A").
- The coordinator watches each release and wakes the waiting chat when it ends (December 25, 2026, "Yes, watch them").
- Reviews are advice and never hold a merge.

## 1. What this application is

PopDAM (https://dam.designflow.app) is POP Creations' internal library of product artwork and documents. PopSG (https://sg.designflow.app) is its style-guide side and shares the code. Its parts, all in https://github.com/u2giants/popdam3, branch `main`:

| Part | Folder | What a merge does |
|---|---|---|
| Website (React, Vite, on Coolify) | [src](https://github.com/u2giants/popdam3/tree/main/src) | releases it; the live version is at https://dam.designflow.app/version.json |
| Server functions (Supabase) | [supabase/functions](https://github.com/u2giants/popdam3/tree/main/supabase/functions) | releases all of them at once |
| Worker for long jobs (Railway) | [apps/worker](https://github.com/u2giants/popdam3/tree/main/apps/worker) | restarts it |
| Bridge agent on the office file server | [apps/bridge-agent](https://github.com/u2giants/popdam3/tree/main/apps/bridge-agent) | builds a new version; installing is a separate step |
| Windows agent that draws pictures of files | [apps/windows-agent](https://github.com/u2giants/popdam3/tree/main/apps/windows-agent) | publishes a version that installs itself when no picture is being drawn |
| Desktop Helper on staff computers | [apps/popdam-helper](https://github.com/u2giants/popdam3/tree/main/apps/popdam-helper) | publishes it to all staff |
| Text search service (server "hetz") | [apps/text-embed](https://github.com/u2giants/popdam3/tree/main/apps/text-embed) | releases it |

The settings of the server hetz are in the public repository https://github.com/u2giants/ansible. A merge there changes nothing by itself; the "apply" workflow does.

## 2. What we set out to do, and why

On December 24, 2026 Albert asked for a review against current best practices. It found eleven problems, filed as issues 2183 to 2193, each with a complete 13-section plan ([report](https://github.com/u2giants/popdam3/blob/main/docs/audit-2026-12-24-best-practices.md)). He then asked for "a new session to act as coordinator and have individual nested opus 5.6 low subsessions fix each". The goal: all eleven fixed, live and proven.

## 3. Current state (checked December 27, 2026, about 10:50 AM)

| Issue | State |
|---|---|
| [2183](https://github.com/u2giants/popdam3/issues/2183) Settings overwriting saved values | closed, live |
| [2184](https://github.com/u2giants/popdam3/issues/2184) Full updates for the Windows agent | closed, live |
| [2185](https://github.com/u2giants/popdam3/issues/2185) Website error screen | closed, live |
| [2186](https://github.com/u2giants/popdam3/issues/2186) Supported Electron and Node | live on Windows; only the Mac part is open: task 10 |
| [2187](https://github.com/u2giants/popdam3/issues/2187) Time limits on network calls | all code live; proofs open: task 4 |
| [2188](https://github.com/u2giants/popdam3/issues/2188) Clean stop and crash | closed, live |
| [2189](https://github.com/u2giants/popdam3/issues/2189) One server release at a time | closed, live |
| [2190](https://github.com/u2giants/popdam3/issues/2190) Text search health | service live; outage email change not released: task 1 |
| [2191](https://github.com/u2giants/popdam3/issues/2191) Clear errors and searchable logs | half live; two pull requests open: task 2 |
| [2192](https://github.com/u2giants/popdam3/issues/2192) Forgotten failures in the code | not started: task 5 |
| [2193](https://github.com/u2giants/popdam3/issues/2193) Check settings at start | not started: task 6 |

**Live versions at 9:37 AM:** bridge 1.17.26 (`bf693efe`), Windows agent 0.17.7.281 (`89f383ca`), worker `75f985ef3`, Helper 1.4.33. Both agents were checking in without errors.

**Open pull requests of this group:** [2594](https://github.com/u2giants/popdam3/pull/2594) and [2595](https://github.com/u2giants/popdam3/pull/2595) (issue 2191), [2573](https://github.com/u2giants/popdam3/pull/2573) and [2575](https://github.com/u2giants/popdam3/pull/2575) (issue 2528), [ansible 53](https://github.com/u2giants/ansible/pull/53) (issue 2190). Everything is pushed. 2594, 2595 and 2575 conflict with `main`. Nothing is half-merged, and no turn, timer, claim or lock is held.

**Not on GitHub:** a private trial kit for task 3, in Albert's Dropbox, folder `ai/popdam3-2528-trial-kit`.

### Tree closed

| Chat | Id | Result | Its branches |
|---|---|---|---|
| 2183: Stop Settings overwriting saved values | `local_ea51a090-d6d4-4119-bb7c-9c42ca002743` | done, archived December 25 | landed |
| 2184: Full updates for the Windows agent | `local_a0fbf5da-ee54-4047-852e-8a843c78b691` | done, archived December 25 | landed |
| 2185: Website error screen | `local_648ed507-f070-4360-b6dc-0987883a47be` | done, archived December 25 | landed |
| 2189: One server release at a time | `local_d9ffb7c8-4e0c-40fa-960c-d1722dad6445` | done, archived December 25 | landed |
| 2188: Clean stop and crash | `local_418335a9-cbe6-4570-a53e-99ef9243f2e6` | done, wrapped up, not archived | landed and deleted |
| 2187: Time limits on network calls | `local_27035fee-4383-4b30-b1b8-82a9ec8d8fcd` | wrapped up, not archived | landed; `claude/issue-2187-bridge-limits` is kept but not needed (its content shipped in 2321) |
| 2190: Text search health reporting | `local_0c5b22cc-966a-41d9-ab98-221aa4fc5c3f` | wrapped up, not archived | landed; ansible `claude/search-health-real-search` open |
| Release the search outage email from hetz (started by 2190's chat) | `local_e6940467-78b2-473a-acd9-6e11850a26e4` | done, wrapped up, not archived | ansible pull request 49 landed |
| 2191: Clear errors and searchable logs | `local_8dd62725-ef39-4847-8ac7-a62ef3e5e960` | wrapped up, not archived | `claude/issue-2191-settings-and-logs`, `claude/issue-2191-bad-requests` open |
| 2528: Make the helper's backup upload work | `local_0993253f-8715-43ad-84cb-893be4415d55` | wrapped up, not archived | `claude/issue-2528-share-name`, `claude/issue-2528-fallback-upload` open |

The work folders of the wrapped-up chats hold no unsaved work (checked at 10:47 AM) and may go when those chats are archived. Archiving them needs Albert's word.

### Suggested tasks (cards)

Albert asked for every suggested task to be in this file. Three cards were waiting, none started. Their full, updated briefs are tasks 5, 6 and 7. Start them from here, not from the cards, so that none runs twice:

- "2192: Catch forgotten failures in the code" is task 5.
- "2193: Check worker and agent settings when they start" is task 6.
- "Make the daily server check pass again" is task 7.

The chats of 2187, 2188, 2191, 2528 and the hetz release reported no waiting cards. 2190's chat did not send its own report; its handoff names no card.

### Landed (each checked as merged)

- 2183: 2243, 2249, 2260, 2276, 2277, 2279, 2353
- 2184: 2237, 2246, 2261, 2283, 2388
- 2185: 2335, 2343, 2485
- 2187: 2514, 2520, 2524, 2530, 2540, 2676; the bridge part inside 2321
- 2188: 2241, 2242, 2255, 2256, 2371, 2622, 2673
- 2189: 2481, 2490, 2510
- 2190: 2230, 2231, 2234, 2240, 2245, 2325, 2351, 2571, 2672, 2674; [ansible 49](https://github.com/u2giants/ansible/pull/49)
- 2191: 2572, 2592, 2675
- 2528: 2677 (handoff only)

Each number is a pull request at `https://github.com/u2giants/popdam3/pull/<number>`.

### Child handoffs

They hold the detail of their tasks. Do not edit them; the chat that finishes a task deletes its file.

- [2187, network time limits](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1540Z-al8960ofc-claude-network-time-limits.md)
- [2190, text search health](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1535Z-al8960ofc-claude-text-search-health.md)
- [2191, errors and logs](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1539Z-al8960ofc-claude-2191-function-errors-and-logs.md)
- [2528, Helper backup upload](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1540Z-al8960ofc-claude-2528-helper-fallback-upload.md)
- Written by other chats, for task 10: [the check on a real Mac](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-25T1643Z-edge-dev-antigravity-issue-2186-mac-proof.md) and [GitHub's Mac installer test](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T0020Z-edge-dev-claude-2186-github-mac-test.md)

## 4. What did not work

- **Releasing on the coordinator's word.** The app's safety check stopped the merges of 2573 and 2594, 2191's test request and the add-on change for the server setup. Each needs Albert's own words. Passing on his exact words is right. Giving the approval yourself, repeating the command in another form or doing the step for the other chat is not.
- **Waiting for galaxy.ansible.com**, the download site for the server setup's add-ons. It has answered 503 since at least 5:33 AM on December 27 and still did at 10:47 AM. Task 1 goes around it.
- **Trusting the search service's plain health address.** It stayed green while every search failed.
- **Starting nested sessions on a turn that a chat's note or an automatic event began.** The app refuses it, and only a card is possible. On a turn that Albert writes, sessions can be started directly, so start as many as allowed on his first message.
- **Saying "nothing is needed" without a fresh check.** Check against GitHub or the live system in the same turn, and say plainly what is not done.
- **Waiting on optional review jobs.** They cost hours and never hold a merge.

Each child handoff has its own list in section 4.

## 5. Findings

- "Failed to load" must not be treated as "never set", and "loaded" is not the same as "works". Issues 2183 and 2190 came from these two mistakes.
- Search failed at 4:25 and 5:07 AM on December 27 ([issue 2670](https://github.com/u2giants/popdam3/issues/2670)). Seen: the idle search service was partly moved out of memory while The Oracle's brain held 13 to 14.5 GB of the server's 31 GB. That this caused it is likely, not proven.
- A review finding opens its own issue and an automatic fixer tries it. It failed twice on [2556](https://github.com/u2giants/popdam3/issues/2556), so read such issues before closing their parent.
- Limits accepted when 2188 was closed: the restart after a crash is proven by tests only, and about three hours of the bridge's one-day watch are not covered by any record.
- Three leftovers of earlier chats are closed: 2344, 2354 and 2355.

## 6. Exact next steps

### How to run it

1. Put questions A, B and C to Albert in one message. Do not hold the tasks that need no answer.
2. Start one nested session per task: model `claude-opus-5-6`, effort low, fresh context, own worktree. **At most four at once** (Albert's instruction). Write no fix yourself.
3. Suggested first four: **task 1** (it has a date, December 31), **task 2** (its branches can be brought up to date before the answer), **task 5** and **task 6**. Then 3, 7, 8, 9 and 11 as places and answers come. Task 4 needs a few minutes on December 28 after 6:00 PM.
4. Check every result yourself against the merged pull request, the live version and the proof on the issue. Close an issue only when section 13 of its plan is met.
5. Keep the [progress comment on 2183](https://github.com/u2giants/popdam3/issues/2183#issuecomment-8050000733) current, edited in place. It also holds the list of finished chats.

**Grouped:** task 1 holds the email change, the overnight proof and the log count, because together they close 2190. Task 10 holds the Mac parts of 2186, 2187 and 2528, because one visit to a Mac proves all three.

**Order between tasks:** 7 and 8 after step 1 of task 1. Task 4's upload proof after task 3. Tasks 5, 6 and 9 and the test fix in task 4 all touch the agents, so they take turns on [2053](https://github.com/u2giants/popdam3/issues/2053).

### Task 1. Finish 2190: the outage email notices slow searches

- **State:** see section 3 of its [handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1535Z-al8960ofc-claude-text-search-health.md), which has the exact, tested text of the add-on change.
- **Next action:** with Albert's yes to A, do its steps 1 and 2: the add-on source as its own pull request in https://github.com/u2giants/ansible, then [ansible 53](https://github.com/u2giants/ansible/pull/53), released with the single tag `search_health_alert`. Without it, do step 3 (first searches of a morning are fast after a quiet night).
- **Has a date:** step 4, the count of failed searches by reason, **on December 31, 2026, before 7:50 PM**. Afterwards the oldest records are gone. It needs no answer from Albert.
- **Resume from:** ansible branch `claude/search-health-real-search` for 53; fresh from `main` for the rest.
- **Done when:** the 5-minute check on the server reads `/health/search`; the first searches after a quiet night work and the service log shows no slow self-check; the counts are on [2190](https://github.com/u2giants/popdam3/issues/2190); section 13 of its plan is met.

### Task 2. Finish 2191: clear errors and searchable logs

- **State:** steps 1 and 2 of the plan are live. [2594](https://github.com/u2giants/popdam3/pull/2594) and then [2595](https://github.com/u2giants/popdam3/pull/2595) are written and conflict with `main`.
- **Next action:** section 6, steps 1 and 2 of its [handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1539Z-al8960ofc-claude-2191-function-errors-and-logs.md): bring both branches up to date; each conflict is explained there. This needs no answer. With Albert's yes to B, release 2594, then 2595, each in its turn on 2053, and send the one test request.
- **Waits for others:** the log lines of the two large functions come after [2057](https://github.com/u2giants/popdam3/issues/2057), which another coordinator runs. Agree there who does it.
- **Resume from:** `claude/issue-2191-settings-and-logs`, then `claude/issue-2191-bad-requests`.
- **Done when:** both are live and both agents checked in after each release; a reference seen by a person is found in the log; a wrong request gets 400; [2598](https://github.com/u2giants/popdam3/issues/2598) is closed; section 13 of the plan is met.

### Task 3. Release the repaired Helper (issue 2528)

- **State:** built and tried on Windows against the real file server. Nothing is merged, released or switched on.
- **Next action:** with Albert's yes to C, section 6 of its [handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1540Z-al8960ofc-claude-2528-helper-fallback-upload.md), strictly in order: merge [2573](https://github.com/u2giants/popdam3/pull/2573); resolve the two conflicts in [2575](https://github.com/u2giants/popdam3/pull/2575), take [2645](https://github.com/u2giants/popdam3/pull/2645) into the same release and merge; set the file server address **only when staff computers run 1.4.34**, because 1.4.33 can write a password into its own computer's log; repeat the live proof.
- **Resume from:** `claude/issue-2528-share-name`, then `claude/issue-2528-fallback-upload`.
- **Done when:** a Windows computer updated itself to 1.4.34; a 600 MB upload survives a 3-minute network cut and its checksum **on the server** matches; the test file is restored; the result is on 2187; [2528](https://github.com/u2giants/popdam3/issues/2528) is closed.

### Task 4. Finish 2187: time limits on network calls

- **State:** all code is live. 7,246 pictures were drawn after the release, none failed.
- **Next action:** section 6 of its [handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T1540Z-al8960ofc-claude-network-time-limits.md): (1) three read-only queries after a full working day, first possible on Monday, December 28, 2026, after 6:00 PM; (2) repair the two tests in [2556](https://github.com/u2giants/popdam3/issues/2556), best together with another agent release, because the merge publishes a Windows agent; (3) take the upload proof from task 3; (4) open an issue for TIFF jobs that stay "in progress" for ever when an answer is lost, if none covers it. That repair starts in https://github.com/popcre/shared-db and is not part of 2187.
- **For the coordinator to weigh at closing:** the picture check ran on a PC with the same code, not on the live bridge, and the bridge's pairing limit is proven by a test only.
- **Resume from:** fresh from `main`.
- **Done when:** the figures and the upload proof are on 2187, 2556 is closed, and the Mac part (task 10) is proven.

### Task 5. 2192: catch forgotten failures in the code (suggested task)

- **State:** not started, nothing blocks it.
- **Brief:** You are the lead for https://github.com/u2giants/popdam3/issues/2192. Read the whole plan in the issue, then [AGENTS.md](https://github.com/u2giants/popdam3/blob/main/AGENTS.md). Recheck section 5 against current `origin/main` before editing. Work from step 1 to live proof, through branches and pull requests that you merge yourself. Follow the lead launch prompt at the end of the plan. Report only when finished, blocked, or needing a shared file or a decision.
- **Limits:**
  - Start with step 1 (website only: copy buttons, downloads, sign-in check) and prove it live on https://dam.designflow.app. Then step 2 (the lint rules), then step 3, one program per pull request.
  - [src/hooks/useAuth.tsx](https://github.com/u2giants/popdam3/blob/main/src/hooks/useAuth.tsx) decides who is signed in. Keep its order of events, and do not sign out a person whose connection only dropped for a moment.
  - Take a turn on 2053 for `.github/workflows/ci.yml` and for every merge that touches an agent, a shared agent package or the worker. On December 27 issue 2039 held the bridge turn. Do not raise the bridge version yourself; ask there which release takes your change.
  - New checks are advisory and must not block a merge.
  - If the app refuses one of your commands, do not work around it: report it as blocked.
- **Resume from:** fresh from `main`.
- **Done when:** section 13 of the plan is met, each live version is confirmed to be the merged one, the proof is on the issue, and the STATUS table is current in the plan file and in the issue. The coordinator closes the issue.

### Task 6. 2193: check worker and agent settings when they start (suggested task)

- **State:** not started. It waited for 2188 and 2111; both are closed.
- **Brief:** You are the lead for https://github.com/u2giants/popdam3/issues/2193. Read the whole plan in the issue, then [AGENTS.md](https://github.com/u2giants/popdam3/blob/main/AGENTS.md). Recheck section 5 against current `origin/main` before editing. Work from step 1 to live proof, through branches and pull requests that you merge yourself. Follow the lead launch prompt at the end of the plan. Report only when finished, blocked, or needing a shared file or a decision.
- **Limits:**
  - Read closed issue [2111](https://github.com/u2giants/popdam3/issues/2111) first. The agents' old multi-tenant mode and its settings are gone, so some names in the plan may no longer exist.
  - 2188's start-up and stop code is in the same files. Keep its behavior.
  - [docs/configuration.md](https://github.com/u2giants/popdam3/blob/main/docs/configuration.md) must also cover newer settings, such as the worker's day and night limits on jobs at once (issue 2104).
  - One program per pull request, one merge at a time, each in its turn on 2053. The worker restarts on a merge: only when no long or paid job runs.
  - The bridge ships only with a version bump. Add your part to a release agreed on 2053.
  - Change no production value.
- **Resume from:** fresh from `main`.
- **Done when:** section 13 of the plan is met and the start-up lines of all three programs, without values, are on the issue. The coordinator closes the issue.

### Task 7. Make the daily server check pass again (suggested task), after step 1 of task 1

- **State:** the daily comparison of the server hetz with its written setup has failed every day since at least December 11, 2026, over three old differences: [ansible 52](https://github.com/u2giants/ansible/issues/52). On December 27 it stopped earlier, at the download site that is down.
- **Brief:** Work in https://github.com/u2giants/ansible, never in popdam3. Read the issue and the repository's AGENTS.md. The differences are the third-party APT source files, the APT cache refresh that follows from them, and `corepack@0.34.7` among the global npm tools. For each one, find out which side is right before changing anything. Correct the repository where the server is right. Where the repository is right, bring the server in line only through the normal "apply" workflow with the narrowest tag, one run at a time, after checking that no other run is active. Never edit the server by hand. [Pull request 50](https://github.com/u2giants/ansible/pull/50) belongs to a POP CRM chat: do not edit it, and agree the order in comments.
- **Permission:** the repository's safety check may ask for Albert's own words before a release. Then report it as blocked.
- **Resume from:** fresh from `main`.
- **Done when:** a fresh "check" run ends with `changed=0`, or every remaining difference is named and belongs to another open pull request; the sites on the server still answer; issue 52 is closed with links to the runs.

### Task 8. The mail key on hetz, after step 1 of task 1

- **State:** [ansible 54](https://github.com/u2giants/ansible/issues/54). A changed mail key has to be copied to the server by hand, and a backup of the old, dead key is still there. Nothing is broken today.
- **Next action:** as written in the issue. It may run in the same session as task 7, after it; both change the server setup and may need Albert's own words.
- **Resume from:** fresh from `main`.
- **Done when:** a release run writes the settings file without showing the key, a test email is accepted, the backup is gone, and the issue is closed.

### Task 9. Three small faults around the Windows agent

- **State:** [2475](https://github.com/u2giants/popdam3/issues/2475), left over from 2184; nobody has it. Four setup scripts may not load in the older Windows PowerShell, a fresh install as a service restarts badly, and "Send Test Job" picks a file that is always skipped. An old install folder may be deleted too. The live machine is not affected.
- **Next action:** as written in the issue. Look at what the old folder contains before deleting it.
- **Resume from:** fresh from `main`; turn on 2053.
- **Done when:** tests cover all three, one test job from Settings makes a real picture on the live machine, the old folder is gone, and the issue is closed.

### Task 10. The Mac proofs, not before January 15, 2027

- **State:** waits by Albert's decision. Covers 2186 (the check on a real Mac, and GitHub's Mac installer test, which cannot pass since pull request 2445), 2187 (the Helper updates itself and an upload survives a cut) and 2528 (the backup upload on a Mac).
- **Next action:** on or after January 15, 2027, follow the two Mac handoffs in section 3, then section 6, step 4 of 2187's handoff. Do it with the Helper that task 3 released.
- **Resume from:** fresh from `main`.
- **Done when:** the proofs are on 2186 and 2187, both issues meet section 13 of their plans, and the coordinator closes them.

### Task 11. A memory limit for The Oracle's brain

- **State:** [theoracle 2901](https://github.com/u2giants/theoracle/issues/2901), filed December 27, 2026; no answer yet and nobody has it. The brain uses almost half of the shared server's memory and has no limit, which probably slowed PopDAM's search.
- **Next action:** in The Oracle's repository, by its own rules: measure what the brain needs at its normal peak, then set a limit above it. A limit that is too low would stop the brain in the middle of its work. Do not change it from PopDAM.
- **Resume from:** fresh from that repository's `main`.
- **Done when:** the brain has a limit it does not reach in normal work, the server keeps enough free memory to release the services beside it, and 2901 is closed.

### Last step, for the coordinator

When 2186, 2187, 2190, 2191, 2192 and 2193 are closed with live proof and tasks 3, 7, 8, 9 and 11 are done or have an owner elsewhere, delete this file and the first handoff of December 24 in one pull request. You'll know it worked when all eleven issues show as closed and neither file is on `main`.

## 7. Constraints and gotchas

- **Turns:** shared files and every release take a turn in comments on [2053](https://github.com/u2giants/popdam3/issues/2053) (closed, still used for this). Read the newest posts, post before merging with the version to go back to, and post again when it is live. On December 27 issue 2039 held the bridge turn, and issue 2206 planned to continue its long PopSG tagging run in the night of December 27 to 28: no worker restart then.
- One server-function merge at a time; check that both agents check in after it. Only one session at a time edits `supabase/functions/agent-api/index.ts`, `supabase/functions/admin-api/index.ts`, `_shared/admin-handlers/agent-handlers.ts` or `.github/workflows/ci.yml`.
- Do not start or edit issues 2032 to 2042, 2054 to 2062, 2104 to 2111 or the ones in the [performance handoff](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-24T2330Z-al8960ofc-claude-performance-plans.md). Other coordinators run them.
- Never change the bridge agent's self-updater. Never repeat a paid call or an email after a timeout.
- Database structure changes start only in https://github.com/popcre/shared-db.
- Branch and pull request; never push to `main`. Reviews are advice.
- The repositories are public: no secrets, staff names, licensed names, SKUs or file-server paths.
- In Git Bash on these Windows computers, `TZ=America/New_York date` prints GMT; use `TZ=EST5EDT date`.

## 8. Access and environment

- GitHub: `gh` is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Supabase (project `qsllyeztdwjgirsysgai`) and Railway (project `popdam`) connectors work; use them to read. Function logs: 24 hours per query, kept 7 days.
- Secrets are in the 1Password vault `vibe_coding`. Never print a value.
- The chats ran on the computer al8960ofc. No task needs that computer, except to reopen an old chat.

## 9. Open questions and risks

- Until task 1 is released, slow searches send no email.
- Whether the search service stays fast after a quiet night is not proven.
- The pull requests of tasks 2 and 3 drift further from `main` each day. The conflicts described in the handoffs were read on December 27.
- Whether POP CRM's own failure alerts work with the mail key replaced on December 25 is not known. The CRM coordinator chat was told that day.
- 2191's chat could not check for pending knowledge notes ("unsafe storage"). It knows of none that it created. The coordinator's own check found none.

**Completeness check (December 27, 2026).** Could a new developer continue without the chat? Yes: sections 1 to 3 give the background and state, section 6 has every task with its next action and proof, and the child handoffs hold the detail. Is every owner question in section 0? Yes: A, B and C are the only ones found in this file and in the four child handoffs. Are the failures recorded? Yes: section 4 here and in each child handoff.
