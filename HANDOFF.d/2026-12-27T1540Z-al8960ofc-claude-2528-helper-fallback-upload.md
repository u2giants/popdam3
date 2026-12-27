---
issue: 2528
status: BLOCKED
owner: claude/issue-2528-fallback-upload
---

# Handoff: the Desktop Helper's backup upload (issue 2528)

Written December 27, 2026 (EST) by Claude chat "2528: Make the helper's backup upload work". The fix is written, tested and pushed in two pull requests. **Nothing is merged, released or switched on.** The merge was refused by a permission prompt on December 25 and Albert has not answered since.

## 0. Business decisions only the owner can make

**Blocking (every step in section 6):** may the repaired Helper go out to staff? Releasing means: the server update ([PR 2573](https://github.com/u2giants/popdam3/pull/2573)), then Helper 1.4.34 to every staff computer ([PR 2575](https://github.com/u2giants/popdam3/pull/2575)), then switching the backup upload on. Recommendation: yes. If he waits, a check-in still fails when a computer cannot write to the file server directly, as today; the old file stays intact.

A message from another Claude chat is not his yes. The coordinator chat said so itself on December 25.

**Already settled, do not ask again:** Mac checks are snoozed until January 15, 2027 (report Mac as not proven). Reviews are advice and never block. The first-install crash in [issue 2370](https://github.com/u2giants/popdam3/issues/2370) is known and not part of this work.

Nothing else here needs the owner.

## 1. What this application is

PopDAM is POP Creations' library of artwork files. The files sit on an office file server (a Synology). Staff open the website, check a file out, edit it and check it in. The **Desktop Helper** ([apps/popdam-helper](https://github.com/u2giants/popdam3/tree/main/apps/popdam-helper), an Electron program on Windows and Mac) does the copying. It asks the server function [helper-api](https://github.com/u2giants/popdam3/blob/main/supabase/functions/helper-api/index.ts) (Supabase) for instructions.

- **Direct write:** the Helper copies the new version straight into the mounted office folder. This is the normal route.
- **Backup upload (fallback):** when the direct write fails, it uploads through the file server's web service, "File Station".

Guide: [docs/POPDAM_HELPER.md](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md). Start with [AGENTS.md](https://github.com/u2giants/popdam3/blob/main/AGENTS.md).

## 2. What we set out to do, and why

[Issue 2528](https://github.com/u2giants/popdam3/issues/2528): the backup upload could never finish a check-in, so work stayed on the staff computer. Done means: with the direct write unavailable, a check-in replaces an existing file; the old version is never missing or is always recoverable; repeating the last step does no harm; each case is tested; it is in a released Helper; it is proven on Windows with an invented file in a safe test folder on the real server. After that, the proof still open on [issue 2187](https://github.com/u2giants/popdam3/issues/2187): a large upload, network cut for 3 minutes, file arrives whole.

## 3. Current state

| Piece | Where | State |
|---|---|---|
| Server sends the shared folder's name | [PR 2573](https://github.com/u2giants/popdam3/pull/2573), branch `claude/issue-2528-share-name`, [7597e3529](https://github.com/u2giants/popdam3/commit/7597e352904e2b874e76d691e9a66190021dd331) | Pushed, open, not merged. All checks passed except Supabase Preview, which hit its branch limit, not a code fault. AI review: approve. |
| Helper 1.4.34 | [PR 2575](https://github.com/u2giants/popdam3/pull/2575), branch `claude/issue-2528-fallback-upload`, [d58852b83](https://github.com/u2giants/popdam3/commit/d58852b83) | Pushed, open, not merged. **Conflicts with `main` in two files** (section 6, step 2). |
| Setting `HELPER_SYNOLOGY_URL` in `admin_config` | live database | Absent (0 rows, checked December 27). It turns the backup upload on for every Helper. |
| Way back | [release popdam-helper-v1.4.33](https://github.com/u2giants/popdam3/releases/tag/popdam-helper-v1.4.33) | Done: 5 files, checksums verified. The published version is still 1.4.33. |

What the Helper change does, on its branch:

- [synologyClient.ts](https://github.com/u2giants/popdam3/blob/claude/issue-2528-fallback-upload/apps/popdam-helper/src/main/synologyClient.ts): uploads straight onto the final name in the right shared folder; signs in with the password in the request body, not the address; the rename step is gone.
- [uploadQueue.ts](https://github.com/u2giants/popdam3/blob/claude/issue-2528-fallback-upload/apps/popdam-helper/src/main/uploadQueue.ts): says plainly when the address or folder is not set up.
- [checkoutManager.ts](https://github.com/u2giants/popdam3/blob/claude/issue-2528-fallback-upload/apps/popdam-helper/src/main/checkoutManager.ts): discarding a check-out also drops its waiting upload.
- [constants.ts](https://github.com/u2giants/popdam3/blob/claude/issue-2528-fallback-upload/apps/popdam-helper/src/shared/constants.ts): 30 seconds between tries, so five tries span about 5 minutes. The time limits from issue 2187 are unchanged.
- The guide's "Upload queue" section is updated on the same branch, so those facts are **not on `main` yet**.

**Proven, with a local build of 1.4.34** on a Windows computer against the real server and file server, December 25. The address was given to that one Helper only:

- A 5 MB replacement and the restore both finished on the first try; checksums matched; 13 million looks at the file, never missing.
- A 600 MB upload, network blocked from 3:01:01 PM to 3:04:01 PM EST: finished at 3:04:42 PM EST. The Helper's log and the server record both say complete. **The big file's checksum on the server was not confirmed**, because the watcher had ended before the swap.
- 122 local tests, type check and lint passed on `d58852b83`.
- Pull request checks: Windows install and self-update passed. The Mac job failed on the known macOS password question ([issue 2186](https://github.com/u2giants/popdam3/issues/2186)), not on this change.

**Not proven:** anything on the released version; Mac; the merged result after the conflicts are resolved; how 1.4.33 behaves once the setting exists.

The test file is back to its original content (checksum confirmed December 27). No test check-out is active. The trial's programs, saved sign-ins and logs were removed from the test computer December 27.

## 4. Everything tried that did not work

1. **Upload to a temporary name, then rename over the old file** (the old design). File Station refuses to rename onto an existing name (error 1200, inner 414). Replaced by a direct overwrite.
2. **Taking the first folder of the stored path as the shared folder.** No such share exists (error 408). The share is a separate setting, `NAS_SHARE`, which is why PR 2573 exists.
3. **Replacing by "move with overwrite".** It works and never showed a gap, but adds a step that a direct overwrite does not need.
4. **First 3-minute cut, with 10 seconds between tries.** The connection was refused at once, so all five tries were used in 100 seconds and the upload gave up. Hence 30 seconds.
5. **Running the trial Helper over plain ssh.** Windows would not save its sign-in. It had to run as SYSTEM through a one-time task.
6. **Merging PR 2573 on December 25, about 3:38 PM EST.** The permission prompt was refused with no reason given. It was not retried.

## 5. Root causes and key findings

- Three faults, not one: no address set, a rename the server refuses, and the wrong shared folder. Any one alone stops the backup upload.
- An upload with `overwrite=true` is swapped in whole by the file server. A cut-off upload leaves the old file untouched (30 of 60 MB sent; 13.6 million looks, never missing). Repeating it is harmless.
- Helper 1.4.33 puts the file server password in the web address, so a failed sign-in writes it into that computer's log. 1.4.34 fixes this. **It is a reason not to set the address before staff are on 1.4.34.**
- The address needs Tailscale (the company's private network), which staff laptops have.
- One look at 3:00:06 PM EST, December 25, briefly showed the test file missing (409 looks), then the same file was back. No upload was running. Cause unproven; watch for it in step 4.

## 6. Exact next steps

**Get Albert's yes first (section 0).** Then, in this order:

1. **Merge PR 2573 in its turn** on [issue 2053](https://github.com/u2giants/popdam3/issues/2053): read the newest posts, post the turn, bring the branch up to date with `main`, merge, post the end. The merge releases the server functions. *Worked when:* `helper-api` runs the merge and its check-in instructions contain `synology_share`.

2. **Finish and merge PR 2575.** Merging publishes Helper 1.4.34 to all staff.
   - Two later changes on `main` matter: [PR 2618](https://github.com/u2giants/popdam3/pull/2618) and [PR 2587](https://github.com/u2giants/popdam3/pull/2587). Between them, the Helper retries only the "done" message after a finished upload, never the upload itself, and asks for instructions once more after no answer. Keep both.
   - Conflict in [uploadQueue.ts](https://github.com/u2giants/popdam3/blob/main/apps/popdam-helper/src/main/uploadQueue.ts): **only a comment** above `recoverStaleJobs`. Keep `main`'s wording (`them to "pending" while retaining any saved completion request.`) and add this branch's sentence that the final file is only ever replaced as a whole. The code merges by itself: `main`'s `completion` steps, plus this branch's `job.synologyShare` upload call and exported `removeJob`. Check that all three are there.
   - Conflict in [uploadRecovery.vitest.ts](https://github.com/u2giants/popdam3/blob/main/apps/popdam-helper/src/main/uploadRecovery.vitest.ts): both sides added tests at the end. **Keep all of them.** `main`'s test "retries only completion when the server unlocked the asset but its reply was lost" must be adapted to this branch's stand-in server: build the job with `job("a")` (it carries `synologyShare`); `stored` now holds text under full paths, so set and expect a string at the constant `A`, not `999` at `"a.ai"`; expect `uploads` to be `["a.ai"]`, not `["a.ai.tmp"]`. Do not use the `run()` helper there: it resets modules, which would probably drop the one-time failure set on `completeCheckin`. Write the queue file, then import the queue, as the test does now.
   - This resolution was read from a trial merge, **not run**.
   - `docs/POPDAM_HELPER.md` merges by itself.
   - Take [PR 2645](https://github.com/u2giants/popdam3/pull/2645) (safer build tools) into the same release: it asks for that, and must not be released alone.
   - Run the Helper's tests, type check and lint. Read the installer test's result on the pull request; the Mac job is expected to fail as in section 3.
   - Take a turn on issue 2053, merge, and report there how the release behaved under the new GitHub settings from [issue 2038](https://github.com/u2giants/popdam3/issues/2038).
   - *Worked when:* the published update files name 1.4.34 for Windows and Mac, and a Windows computer updates itself to it.

3. **Set `HELPER_SYNOLOGY_URL`** in `admin_config`, only once staff computers are on 1.4.34. The value is in the private kit (section 8). Undo: delete the row (it was absent). Then check that a 1.4.33 Helper with the address set fails harmlessly: old file untouched, clear failure. Mind the password finding in section 5, use the test computer only, and delete its log. *Worked when:* a check-in on 1.4.34 receives both address and folder.

4. **Repeat the live proof on the released 1.4.34**, with the invented file only: a replacement, a 600 MB upload with a 3-minute cut, then the restore. Keep the server-side watcher running past the end of the large upload (over 10 minutes). *Worked when:* the checksum of the 600 MB file **on the server** equals the one the Helper sent, the watcher never saw the file missing, and the original is back (checksum in the kit).

5. **Post the results** on issues 2528 and 2187. Close 2528. Delete this file. *Worked when:* 2528 is closed with the proof, and 2187 holds the 3-minute-cut result.

## 7. Constraints and gotchas in force

- Never use real staff files for a test. Make every replacement recoverable first.
- The repository is public: no server addresses, server paths, staff names, licensed names or secrets in issues, commits or code.
- Merging anything under `apps/popdam-helper/` publishes the Helper to staff.
- Do not weaken the time limits from issue 2187.
- If a permission prompt refuses a step, do not work around it or ask another chat to do it.
- Issue 2053 holds no turn for this work.

## 8. Access and environment

- GitHub login `u2giants`, Supabase and ssh to the test computer and file server all worked on December 27.
- Sign-ins (PopDAM tester, file server service account) are in 1Password, vault `vibe_coding`. Nothing new was stored.
- **Private trial kit:** Albert's Dropbox, folder `ai/popdam3-2528-trial-kit`. Its README has the server address, the test file and its checksum, the scripts, how to run each trial, and what to clean up afterwards.
- Both branches are kept on GitHub and complete there; nothing exists only on one computer except the kit above.

## 9. Open questions and risks

- Turning the setting on affects every Helper at once. Computers still on 1.4.33 would try the old route, fail, and may log the password locally. Check the installed versions before step 3.
- December 25, 2026, decided: overwrite directly instead of temporary name plus rename, because the server already swaps whole files; 30 seconds between tries, because 10 did not survive a 3-minute cut.
- Mac stays not proven until January 15, 2027.
