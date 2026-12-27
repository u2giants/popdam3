---
issue: 2057
status: OPEN
owner: claude/71adc684 (coordinator chat, closed; the next coordinator owns this file)
---

# Maintainability fixes: coordinator handoff, nine of ten closed, one fix and seven suggested tasks not started

Written December 27, 2026 by the coordinator chat "2. Code Quality & Maintainability FIX - PopDAM", when Albert closed it and asked that all suggested tasks and everything else open go in here. All times are EST (New York). Facts were checked December 27, 2026, 4:00 to 4:15 PM, against `main` at [55409abc](https://github.com/u2giants/popdam3/commit/55409abcf).

It replaces the state and order in the [first handoff of December 24](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-24T1751Z-916-alien-claude-maintainability-plans.md), which still says "none started". Task 13 says when both files go.

## 0. Business decisions only the owner can make

**None is open.** Nothing in this work waits for a business answer from Albert.

One may come up, only if task 6 needs it: a live test of "Add to Queue" that would start, stop or queue a paid job needs his yes first. Prove as much as possible without it, then ask once.

**Already settled, do not ask again:**

- All ten fixes are approved, one nested session per issue, at most four at once (December 24, 2026).
- Worker updates while automatic tagging of new files runs: allowed for the ten issues only, "if nothing gets lost, or no paid work gets thrown away" (December 24, about 8:07 PM). Every other long paid job still stops a worker merge. It was shown to hold only while tagging uses a Meta route.
- One real "Shorten Item Descriptions" run as a test: yes (December 24). It belonged to issue 2058, which is closed.
- A cover picked by hand stays: yes. Recorded in [the decision](https://github.com/u2giants/popdam3/blob/main/docs/decisions/2026-12-25-a-chosen-cover-stays.md).
- The folder-name question in issue 2061: today's behavior was kept.
- Technical questions are not put to Albert.

## 1. What this application is

PopDAM (https://dam.designflow.app) is POP Creations' internal library of product artwork and documents. Staff browse, search, tag and check files out and in; administrators manage users, imports and agents. PopSG (https://sg.designflow.app) is its style-guide side and shares the code. Everything is in https://github.com/u2giants/popdam3, branch `main`. The data is in one Supabase Postgres database shared with other POP applications; its structure is changed only in https://github.com/popcre/shared-db.

| Part | Folder | What a merge does |
|---|---|---|
| Website (React, Vite) | [src](https://github.com/u2giants/popdam3/tree/main/src) | publishes it; live version at https://dam.designflow.app/version.json |
| Server functions (Supabase) | [supabase/functions](https://github.com/u2giants/popdam3/tree/main/supabase/functions) | releases them at once, to every agent and screen |
| Worker for long jobs (Railway) | [apps/worker](https://github.com/u2giants/popdam3/tree/main/apps/worker) | restarts it, which interrupts running jobs |
| Bridge agent on the office file server | [apps/bridge-agent](https://github.com/u2giants/popdam3/tree/main/apps/bridge-agent) | builds a version when its number changes; installing is separate |
| Windows agent that draws pictures of files | [apps/windows-agent](https://github.com/u2giants/popdam3/tree/main/apps/windows-agent) | publishes a version that installs itself |
| Desktop Helper on staff computers | [apps/popdam-helper](https://github.com/u2giants/popdam3/tree/main/apps/popdam-helper) | publishes it to all staff |

## 2. What we set out to do, and why

On December 24, 2026 Albert asked for a review of long-term maintainability ([report](https://github.com/u2giants/popdam3/blob/main/docs/audit-2026-12-24-maintainability.md)). It gave ten issues, 2053 to 2062, each with a plan in [docs/plans](https://github.com/u2giants/popdam3/tree/main/docs/plans). He then asked for one coordinator with a nested chat for each: "act as coordinator and have individual nested subsessions fix each."

**The goal: all ten issues fixed, merged, deployed and proved live, with every working feature still working.** The seven suggested tasks and the small leftovers below were found on the way. They are not part of the ten.

## 3. Current state

**Nine of the ten are closed with live proof: 2053, 2054, 2055, 2056, 2058, 2059, 2060, 2061 and 2062.** Two extra jobs are closed too: covers picked by hand (2293) and the Settings folder list (pull request 2459). Every nested chat is closed. The [progress comment on issue 2053](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8044414856) holds the status table and one ledger row per chat.

| Open work | State | Task |
|---|---|---|
| [2057](https://github.com/u2giants/popdam3/issues/2057): split the agent and admin services | Not started: no branch, no code. Nothing holds it | 1 |
| Short website outage at every release | Not started. **No issue exists yet** | 2 |
| [2434](https://github.com/u2giants/popdam3/issues/2434): saved Master Data views cannot be deleted | Not started | 3 |
| [2436](https://github.com/u2giants/popdam3/issues/2436): column widths snap back | Not started | 4 |
| [2435](https://github.com/u2giants/popdam3/issues/2435): linked item refresh times out | Not started | 5 |
| [2356](https://github.com/u2giants/popdam3/issues/2356): "Add to Queue" can mislead | **Half fixed and live.** The screen part is open | 6 |
| [2373](https://github.com/u2giants/popdam3/issues/2373): wrong "Total files" after a TIFF scan | Not started | 7 |
| [2385](https://github.com/u2giants/popdam3/issues/2385): purge fails on large batches | Not started | 8 |
| [2161](https://github.com/u2giants/popdam3/issues/2161): Throughput panel always empty | Not started | 9 |
| [2165](https://github.com/u2giants/popdam3/issues/2165): crawl card shows 0 while loading | **Looks fixed in the code**; not proved | 10 |
| [2131](https://github.com/u2giants/popdam3/issues/2131): check counts commented-out commands | Not started | 11 |
| [2641](https://github.com/u2giants/popdam3/issues/2641): two leftovers of picked covers | Not started | 12 |
| Close the whole job | Waits for task 1 | 13 |

- No code, commit, branch or pull request of this job is unmerged. Both websites served [84d30895](https://github.com/u2giants/popdam3/commit/84d30895254cd3b0bc0f32bde42410f8b4f87047) at 4:00 PM.
- This chat holds no release turn, no database claim and no lock. The database closeout check passed with zero.
- The app had shown Albert a card for each of tasks 1 to 8. They are withdrawn so that nothing starts twice; their full content is in section 6.

**Never proved live, recorded on the closed issues.** Watch for these; none needs a job of its own:

- 2055: a check-out from the desktop Helper itself, after the type checks.
- 2060: the three big screens with a normal staff account.
- 2062: a job started through the new shared check, and a full File Hygiene scan.
- 2293: a render finishing, or a file deleted, in a group with a picked cover.

## 4. What did not work

- **Starting nested sessions on an automatic turn.** The app starts one directly only on a turn driven by Albert's own typed words. On a turn begun by another session's note it refuses; only a card can be shown, and he must click it. Start as many as are ready on his turn.
- **Alarms inside a chat.** The Claude app was closed for about a day (December 25 to 26), and two chats lost their timers. For a check at a fixed time use a scheduled task, or write the time on the issue.
- **Times from Git Bash on this computer.** `TZ=America/New_York date` printed GMT labelled EST, and two public comments were five hours wrong before they were corrected. Use `TZ=EST5EDT date`.
- **Reading a file of another branch in Git Bash.** `git show origin/main:path` needs `MSYS_NO_PATHCONV=1`; with that set, drive paths must be written `D:/...`.
- **Closing a chat while its own child has just finished.** The app refuses, because the parent wakes to read the note. Wait a few minutes and try again.
- **`gh run watch`** was refused by the permission settings. Use `ai-pr-wait` in the background.
- **Line numbers in the plans.** The code moved a lot since December 24. Find the named function first.

## 5. Root causes and key findings

- **For task 1, much changed since its plan was written.** At [55409abc](https://github.com/u2giants/popdam3/commit/55409abcf), [agent-api/index.ts](https://github.com/u2giants/popdam3/blob/55409abcf/supabase/functions/agent-api/index.ts) has 5,048 lines (plan: 5,359) and [admin-api/index.ts](https://github.com/u2giants/popdam3/blob/55409abcf/supabase/functions/admin-api/index.ts) has 1,796 (plan: 2,091). Where things are now:

  | Feature | Lines in agent-api |
  |---|---|
  | Registration; pairing and start-up; updates and builds | 224; 2659, 2795; 2563 to 2658, 2809 |
  | Heartbeat and its two helpers | 265 to 1023 |
  | Style-group assignment, ingest | 1024 to 1602 |
  | Asset changes; checking for changed files | 1603 to 1765; 2302 to 2530 |
  | Scan control | 1766 to 1909, 2211 to 2301, 2531 |
  | Render queue | 1910 to 2210 |
  | Sibling and hygiene scans | 2862 to 3143 |
  | Style guides: crawl, render, PDF text | 3144 to 3920 |
  | PDF backfill; clean-up scans; PDF text sample | 3921; 4230; 4391 |
  | Compatibility audit; check-in proof; router | 4473; 4624; after 4847 |

  In admin-api: tagging comparison 762 to 1011, PDF 1012 to about 1250, inline cases at 1732, 1740 and 1780.
- **Part of step 1 of issue 2057 already exists.** Issue 2108 added [agent-contract.ts](https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/agent-contract.ts), the list of every agent message, and [a test](https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/agent-contract.test.ts) that asks the real router and fails when one is missing. [installed-agents.test.ts](https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/installed-agents.test.ts) sends the messages of the installed agents. Use them; do not write a second list. Nothing like it was found for admin-api.
- **More tests now name agent-api/index.ts:** 21 files, against eleven in the plan. List them with `git grep -l "agent-api/index.ts" -- '*.test.*'`. The ones that cut text out of the file break when code moves; the ones that load the real router do not.
- **The three Master Data faults are older than issue 2060,** which found them. Their causes are on the issues; 2434 and 2436 are proved, 2435 is not measured yet.
- **2356 lost half its cause on December 25.** Issue 2104's change [ec611c68](https://github.com/u2giants/popdam3/commit/ec611c682) lets the server accept a queued job behind a running one it conflicts with. The issue text still describes the old refusal.

## 6. Exact next steps

**You are the coordinator.** One nested session per task, in its own worktree and branch, from start to live proof. You write no fix. At most four run at once. Start them on Albert's own turn (section 4).

**Suggested first four: tasks 1, 2, 3 and 6.** Then 4 and 5 after 3; 7, 8 and 9 as places free up, one server release at a time; 10 to 12 last. Task 1 is the one that finishes the original job.

**Every brief must contain:** the issue link; read `AGENTS.md` and the newest comments on [issue 2053](https://github.com/u2giants/popdam3/issues/2053) first; section 7 of this file; "report to the coordinator only when finished, blocked, or needing a decision or a shared file".

### Task 1. Split the agent and admin services by feature ([2057](https://github.com/u2giants/popdam3/issues/2057))

1. Read the [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2057-agent-api-split.md). Recheck its section 5 against `main` with the findings above, then follow its Lead launch prompt.
2. Post on issue 2053 that you have started, with your order of features. The [agreed order](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8070276445) with issues [2107](https://github.com/u2giants/popdam3/issues/2107) and [2108](https://github.com/u2giants/popdam3/issues/2108) still holds. Its first point is done (pull request 2523). 2108 waits for you: it types each feature after you have moved it. 2107 takes only kinds you have already moved or have not reached, and nobody else edits the heartbeat while you move it.
3. Open pull requests that edit the same two files: [2595](https://github.com/u2giants/popdam3/pull/2595) (both files; waits for its owner's go-ahead), [2564](https://github.com/u2giants/popdam3/pull/2564) (draft; waits for 2107's live test) and [842](https://github.com/u2giants/popdam3/pull/842) (out of date, see task 12). Do not wait for them. One merge at a time; the next one rebases.
4. Pure moves only: no request, reply, status code or permission changes. One feature per pull request.
5. Before each merge: post the turn on 2053 with the commit to go back to, and check that nobody asked for quiet. After it: confirm the deployed commit, that both agents check in, and use the feature that moved. Never start paid work for proof.

**You'll know it worked when** section 13 of the plan is met, the live proof is on the issue, the STATUS table is the same in the issue and the plan file, and the issue is closed.

### Task 2. Stop the short website outage at every release (no issue yet: open one first)

- **Seen December 25, 2026:** both sites' `version.json` answered 503 "no available server" at 3:39:59 and 3:40:07 AM and 200 at 3:40:16 AM, during [website release run 51756568153](https://github.com/u2giants/popdam3/actions/runs/51756568153) (version `0794e44f`). It began before the first timed probe, so the real length is unknown. Only one release was watched.
- **Likely cause, not proved:** [docs/deployment.md](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md) (section Coolify) says Coolify's own health check is on for popdam-text-embed only, and that without it Coolify removes the old container about 5 seconds after the new one starts. The root [Dockerfile](https://github.com/u2giants/popdam3/blob/main/Dockerfile) checks its health every 30 seconds with no start period, and the proxy may leave a container out until its first healthy result.
- **Do:** read also the `listen [::]:80;` entry in [KNOWN_QUIRKS.md](https://github.com/u2giants/popdam3/blob/main/docs/KNOWN_QUIRKS.md). Find which Dockerfile the release uses (`Dockerfile` or `Dockerfile.ci`). Prove the cause from the container, Coolify and proxy records before changing anything. Then the fix with the fewest moving parts: the old version keeps serving until the new one answers.
- **Limits:** write down the present Coolify setting before changing it; change popdam-frontend only; never edit the server by hand. Keep the release check in [publish-frontend.yml](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-frontend.yml), both addresses, and the return to an earlier version working.
- **You'll know it worked when** both sites are probed every second through at least two real releases without one failed answer, the measurements are on the issue and `docs/deployment.md` is updated.

### Task 3. Make saved Master Data views deletable ([2434](https://github.com/u2giants/popdam3/issues/2434))

- **Cause:** `public.style_tracker_user_views` has no delete rule, and `deleteView` in [useSavedViews.ts](https://github.com/u2giants/popdam3/blob/main/src/pages/styles/useSavedViews.ts) checks only for an error, so the page says "Deleted" when nothing went.
- **Do:** an owner-only delete rule through `popcre/shared-db` (load `shared-db-change`, claim the table there), and a page that reports a failure when no row was removed. The page must also be right before the rule is live.
- **Live proof:** delete only the leftover test view "TEST 2060 renamed" in the administrator's list on the Generic sheet. Touch no other saved view.
- **You'll know it worked when** every box on the issue is met.

### Task 4. Keep Master Data column widths set by hand ([2436](https://github.com/u2giants/popdam3/issues/2436))

- **After task 3:** both edit `StylesPage.test.tsx`, and a test view can only be deleted once 2434 is live.
- **Cause, confirmed:** [StylesPage.tsx line 227](https://github.com/u2giants/popdam3/blob/55409abcf/src/pages/StylesPage.tsx#L227) gives the grid a new `defaultColDef` object on every redraw.
- **Do:** move it to a constant at file level, as [OrderListGrid.tsx](https://github.com/u2giants/popdam3/blob/55409abcf/src/components/orders/OrderListGrid.tsx#L143) already does. Check the other settings written inline on that grid. Add a test that fails first.
- **You'll know it worked when** a widened column keeps its width while the Views menu opens and closes, live, and every box on the issue is met.

### Task 5. Fix the linked item refresh in Master Data ([2435](https://github.com/u2giants/popdam3/issues/2435))

- **Problem:** after any cell edit the edit is saved, but `refresh_style_tracker_item_bridge` rebuilds the links of every row and passes the 8-second limit. Staff see a timeout message and the linked item stays old. All 12 logged calls between 12 and 4 AM on December 25 failed.
- **Do:** measure the function read-only first and find every caller. Then let an edit refresh only the rows it touched, and keep the full rebuild for the nightly item import. Raising the time limit alone is not the fix. Find out since when it fails and whether links are out of date now; if so, say how they get corrected.
- **Limits:** the function belongs to `popcre/shared-db`. Live tests use only a clearly marked row you add and delete afterwards.
- **You'll know it worked when** every box on the issue is met.
- Of the suggested tasks, this one affects staff every day; if places are short, take it before task 4.

### Task 6. Finish the "Add to Queue" fix ([2356](https://github.com/u2giants/popdam3/issues/2356))

- **Done and live:** the server accepts the queued job, with a test (see section 5). Nothing blocks this task any more: issue 2202 and pull request 2306 are finished.
- **Left:** [ConflictDialog.tsx](https://github.com/u2giants/popdam3/blob/55409abcf/src/components/settings/diagnostics/ConflictDialog.tsx#L64-L71) still says "added to queue" without waiting for the server's answer. Show success only after it accepted; otherwise say that nothing was queued. Read `usePersistentOperation.ts`, `useOperationLauncher.ts`, `QueueManagerDialog.tsx`, [BULK_JOBS.md](https://github.com/u2giants/popdam3/blob/main/docs/BULK_JOBS.md) and the worker code that starts queued jobs.
- **Check too:** the queued job really starts when the other one ends, and two conflicting jobs never run together.
- **Limit:** do not start, stop or queue a paid job in live PopDAM without Albert's yes (section 0).
- **You'll know it worked when** tests cover the accepted and the refused answer, the release is confirmed, and the issue says what was not tested live.

### Task 7. Fix "Total files" after a TIFF scan ([2373](https://github.com/u2giants/popdam3/issues/2373))

- **Cause, still in the code:** [tiff.ts line 196](https://github.com/u2giants/popdam3/blob/55409abcf/supabase/functions/_shared/agent-handlers/tiff.ts#L196) stores `total_files: inserted`, the last batch only. Live on December 25 it showed 52 beside a list of 7,952.
- **Do:** store the number of files the whole scan saved. `files_found` (8,052 then) is a different number: it also counts files in excluded folders. A batch sent twice must not count twice. Write a failing test with two batches first.
- **Limits:** pull request 2595 also edits `tiff.ts`. Do not start a whole-server TIFF scan only for this; use the next one that runs anyway, or say on the issue that it was not seen live.
- **You'll know it worked when** the two-batch test passes and the deployed version is confirmed.

### Task 8. Make the purge actions work on large batches ([2385](https://github.com/u2giants/popdam3/issues/2385))

- **Cause, read from the code and not reproduced:** [purge-handlers.ts](https://github.com/u2giants/popdam3/blob/55409abcf/supabase/functions/_shared/admin-handlers/purge-handlers.ts#L48) lines 48, 65, 150 and 163 send every id in one request filter. The limit is 100 ([docs/architecture.md](https://github.com/u2giants/popdam3/blob/main/docs/architecture.md)). A failed delete of empty style groups is not reported.
- **Do:** confirm with a failing test, split into chunks of at most 100, report a failure part-way, and make running it again safe. Do not change which files qualify.
- **Limit: never run a purge on live data to test it.** It marks real files as deleted.
- **You'll know it worked when** every box on the issue is met and the issue says plainly that no live purge was run.

### Task 9. Fill the Throughput panel ([2161](https://github.com/u2giants/popdam3/issues/2161))

The history is saved as `counter_history` but read as `heartbeat_history` in [agent-handlers.ts line 118](https://github.com/u2giants/popdam3/blob/55409abcf/supabase/functions/_shared/admin-handlers/agent-handlers.ts#L118) and [AgentThroughputChart.tsx line 32](https://github.com/u2giants/popdam3/blob/55409abcf/src/pages/settings/AgentThroughputChart.tsx#L32). `agent-handlers.ts` is a turn file (section 7). **You'll know it worked when** the panel draws the bridge's history live and a test fails if the names differ again.

### Task 10. Confirm and close the Style Guide Crawl card ([2165](https://github.com/u2giants/popdam3/issues/2165))

Later changes ([39b7745f](https://github.com/u2giants/popdam3/commit/39b7745f0) and [189cc325](https://github.com/u2giants/popdam3/commit/189cc325f)) make the [card](https://github.com/u2giants/popdam3/blob/55409abcf/src/components/settings/StyleGuideCrawlTab.tsx) show "—" until data arrives. Check each box on the issue, add the missing test for loading, failure and a real 0, and look at it live. **You'll know it worked when** every box is ticked and the issue is closed.

### Task 11. Runner check ([2131](https://github.com/u2giants/popdam3/issues/2131))

[check-test-runners.mjs](https://github.com/u2giants/popdam3/blob/main/scripts/check-test-runners.mjs) counts a test command that is only in a comment. **You'll know it worked when** a commented-out command is reported as not running, with a test. In the same visit, see whether `docs/KNOWN_QUIRKS.md` (63 KB on December 27) is still reported as too large; the 2056 chat noted that it was slightly over.

### Task 12. Picked covers: two leftovers ([2641](https://github.com/u2giants/popdam3/issues/2641))

1. A refresh at the same moment as a click can show the older cover until the next nightly rebuild. Never seen. Fix it with one condition through `popcre/shared-db`, or close it as accepted. Recommendation: accept it, because the person's choice is always saved.
2. Draft [842](https://github.com/u2giants/popdam3/pull/842) edits functions that were removed. Confirm nothing else in it is needed, then close it.

**You'll know it worked when** 842 is closed and the first point is decided on the issue.

### Task 13. Close the whole job (after task 1)

1. Check that all ten issues are closed with live proof and no nested chat of this job is open.
2. Move every task that is still open into your own new handoff.
3. Delete the first handoff of December 24 and this file in one pull request. Thirteen files link to the first one: the ten plans for 2053 to 2062, and three other sessions' handoffs (architecture, best practices, performance). Correct the links in the ten plans. Do not edit the other sessions' files.
4. Make the last edit of the [progress comment](https://github.com/u2giants/popdam3/issues/2053#issuecomment-8044414856).

**You'll know it worked when** the pull request is merged and the progress comment says the job is finished.

## 7. Constraints and gotchas

- **Turns.** Issue 2053 is closed, but its comments are still where every PopDAM chat takes turns for server functions, website, worker, bridge, Windows agent, Helper and `ci.yml`. Read the newest ones before every merge, post your turn and the version to go back to, merge one at a time, and give the turn back.
- **State of the turns on December 27, 2:59 PM:** issue 2039 holds the bridge; issues 2192, 2193 and 2556 wait behind it. For the night of December 27 to 28, issue 2206 asked for no worker restarts and no other bulk jobs. No server-function or website turn was held.
- **One session at a time** edits `supabase/functions/agent-api/index.ts`, `supabase/functions/admin-api/index.ts` or `supabase/functions/_shared/admin-handlers/agent-handlers.ts`, and one at a time edits `.github/workflows/ci.yml`.
- The security issues 2032 to 2042 have their own coordinator.
- Before a worker merge, check that no long paid job is running (exception in section 0).
- Branch and pull request only; never push to `main`. Database structure changes start in `popcre/shared-db`, never here, and never under `shared-db/` in this repository.
- Merge your own pull requests. AI review is advice; never wait for it. New checks are advisory (owner ruling, October 30, 2026).
- Production is read-only except through the normal release.
- The repository is public: no secret values, staff names, licensed names, item numbers, private addresses or file-server paths.
- Run `deno fmt` before pushing server functions, or a workflow adds a commit to the branch.
- No progress for 30 minutes means something is broken: step in.
- Check real results (merged pull request, live version, proof) before accepting "finished". Then have the chat run its wrap-up, add its ledger row, rename it "closed. …" and archive it (skill `nested-checkup`).

## 8. Access and environment

- GitHub: `gh` is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Tests from a fresh worktree: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. Page tests need `NODE_OPTIONS=--no-experimental-webstorage`. Copy the order for the agents from [ci.yml](https://github.com/u2giants/popdam3/blob/main/.github/workflows/ci.yml).
- Declare the task class with `ai-task-gates` before editing. For a documents-only pull request run `ai-doc-safety --changed origin/main` first.
- Secrets are in the 1Password vault `vibe_coding`. None came up in this chat. Never print a value.
- Questions for Albert go on his page [Questions for Albert](https://claude.ai/artifact/HPPhzjVmFJRi5qUxeakGkW). This job has none open there.
- **Left on purpose:** the computer 916-alien still has three empty worktrees and seven local branches of closed chats. None holds unmerged work of this job. They stay because an archived chat may need them to be reopened; the app reuses the folders.

## 9. Open questions and risks

- **Task 1 is the riskiest open work.** A missed import stops the service that every agent uses. The server type check (issue 2055) and the check right after each merge cover it. Going back means reverting that one pull request.
- Whether `handleIngest` should be divided later: decide after it stands alone (plan 2057, section 13).
- Whether issues 2107 and 2108 move first. Their chats were idle on December 27. If either has gone on, adjust the order on issue 2053 before editing.
- How often the website outage happens is unknown: one release was watched.

## Part (b). What each nested chat did

All were closed and archived with a clean workspace, and their pull requests are merged. "Left out" was deliberate.

### 2053: Stop status updates erasing agent settings
- **Asked and done:** agents and screens change only their own keys of the status record. Pull requests 2096, 2114, 2116, 2119, 2147 and popcre/shared-db 8204.
- **Found:** the empty Throughput panel. **Left out:** that fix (task 9).

### 2054: Report database failures
- **Asked and done:** server functions report failed reads and writes. Pull requests 2177, 2178, 2180, 2181, 2182, 2239, 2247, 2262, 2374.
- **Found:** purge fails on large batches. **Left out:** that fix (task 8), because its main failure is already visible.

### 2055: Type-check the server functions
- **Asked and done:** every server function is type-checked on each pull request. Pull requests 2269, 2300, 2350 (2267 closed; its changes are in 2300).
- **Left out:** a check-out from the Helper itself was not tested.

### 2056: Run the tests that never run
- **Asked and done:** the forgotten tests run, and a check finds new ones. Pull requests 2099, 2100, 2102, 2134.
- **Found:** the commented-out command case. **Left out:** that fix (task 11).

### 2058: Divide the background worker's main loop
- **Asked and done:** the loop is split into tested parts. Pull requests 2098, 2115, 2117, 2268. Nothing left.

### 2059: Turn on the web app's safety checks
- **Asked and done:** checks on, unused code removed. Pull requests 2094, 2095, 2101, 2120, 2122, 2123, 2163, 2167.
- **Found:** the crawl card shows 0 while loading. **Left out:** that fix (task 10).

### 2060: Break up the three largest screens
- **Asked and done:** pull requests 2270, 2290, 2383, 2417, 2418, 2419, 2420, 2427.
- **Found:** three older Master Data faults. **Left out:** those fixes (tasks 3, 4 and 5). Not tried live with a normal staff account.

### 2061: Keep one copy of each shared rule
- **Asked and done:** folder and junk-file rules live in one data file; one full scan was compared before and after. Pull requests 2272, 2328, 2331, 2372, 2637, 2651.
- **Its own child, "Settings: show every folder the server refuses":** pull request 2459, live. Nothing left.

### 2062: Share the Settings job screens' logic
- **Asked and done:** pull requests 2271, 2306, 2403, 2416.
- **Found:** "Add to Queue" and "Total files". **Left out:** those fixes (tasks 6 and 7). Not seen live: a job started through the new check, and a full File Hygiene scan.

### Keep covers that employees picked by hand (2293, extra)
- **Asked and done:** a picked cover survives the nightly rebuild; seen live December 26. Pull request 2295 and popcre/shared-db 8317.
- **Left out:** the two points of task 12.
