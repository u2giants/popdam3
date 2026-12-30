---
issue: 2186
status: BLOCKED
owner: claude chat f315f881 (edge-dev); nobody is working on it until January 15, 2027
---

# Helper on Electron 45 (#2186): GitHub's Mac test always fails, and what else is left

Issue: <https://github.com/u2giants/popdam3/issues/2186>.
The check on a real Mac has its own handoff: [2026-12-25T1643Z-edge-dev-antigravity-issue-2186-mac-proof.md](https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-25T1643Z-edge-dev-antigravity-issue-2186-mac-proof.md) (called "the real-Mac handoff" here). This file does not repeat its steps. It adds the one piece of work that file does not name, and corrects two facts in it that have changed.

## 0. Business decisions only the owner can make

**None. Nothing in this workstream needs the owner before January 15, 2027.**

Already settled, do NOT re-ask:

- December 24, 2026 (Albert): "snooze all Mac-related issues/tasks until Jan 15th." Recorded on [#2186](https://github.com/u2giants/popdam3/issues/2186#issuecomment-8054689643). The words cover the repair in section 6 too, so it waits. Do not ask about a Mac before that date.
- June 25, 2026 (Albert): the installers stay unsigned ([guide](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md#going-back-to-an-earlier-version)). Buying an Apple certificate is not a way out of the problem below.
- October 30, 2026 (Albert): only checks that stop production-data damage or secret leaks may block a merge. This Mac test is advisory and stays advisory.

## 1. What this application is

PopDAM is POP Creations' library of licensed artwork. Designers check artwork out, edit it and check it back in with a desktop program, the POP DAM Helper (Windows and Mac, built with Electron). Code: [apps/popdam-helper](https://github.com/u2giants/popdam3/tree/main/apps/popdam-helper). Guide: [POPDAM_HELPER.md](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md). Staff install it from the release [popdam-helper-latest](https://github.com/u2giants/popdam3/releases/tag/popdam-helper-latest). Windows updates itself; a Mac stays on its version until someone installs the new one by hand.

## 2. What we set out to do, and why

1. Repair the Windows self-update, which stopped halfway and left the Helper closed ([#2313](https://github.com/u2giants/popdam3/issues/2313)).
2. Move the Helper from Electron 31, which stopped getting security fixes in January 2025, to a supported version ([#2186](https://github.com/u2giants/popdam3/issues/2186)).
3. Find out why the installer sometimes crashed on a new Windows computer ([#2370](https://github.com/u2giants/popdam3/issues/2370)).

## 3. Current state (checked December 26, 2026, 7:20 PM EST)

Everything this chat changed is merged and live. Nothing is uncommitted or half-applied.

| Work | Where | State |
|---|---|---|
| Self-update repaired, Helper 1.4.30 | [#2324](https://github.com/u2giants/popdam3/pull/2324) | merged, #2313 closed with proof |
| Electron 45.8.2, Helper 1.4.31 | [#2330](https://github.com/u2giants/popdam3/pull/2330) | merged, proven live on Windows |
| Guides and live proof | [#2384](https://github.com/u2giants/popdam3/pull/2384) | merged |
| Cause of the installer crash, and its test | [#2562](https://github.com/u2giants/popdam3/pull/2562) | merged, #2370 closed |
| Plan steps 4 and 5 (Node 20, weekly support check) | [#2479](https://github.com/u2giants/popdam3/pull/2479), [#2488](https://github.com/u2giants/popdam3/pull/2488), [#2489](https://github.com/u2giants/popdam3/pull/2489) | merged by an Antigravity chat |

Staff are now offered **1.4.33** (released by other chats). In [run 51834931309](https://github.com/u2giants/popdam3/actions/runs/51834931309), 1.4.29 and 1.4.30 each updated themselves to it from the real release, 5 of 5.

**Changed since the real-Mac handoff was written:** the current version is 1.4.33, not 1.4.31, and #2370 is closed, not open.

**Open on #2186, and who holds it:**

| What is missing | Held by |
|---|---|
| The check on a real Mac (plan step 6) | Nobody. Waits for January 15, 2027. Steps in the real-Mac handoff |
| GitHub's Mac test, which cannot pass (this file) | Nobody. Same date |

**The failing test.** Every pull request that touches the Helper runs [popdam-helper-installer-test.yml](https://github.com/u2giants/popdam3/blob/main/.github/workflows/popdam-helper-installer-test.yml). Its job "Mac installers, Apple Mac test" fails each time, and "Intel Mac test" is then skipped because it needs that job. Three runs read, all with the same last line:

- [51943370489](https://github.com/u2giants/popdam3/actions/runs/51943370489) (December 26, 6:48 AM EST)
- [51842674701](https://github.com/u2giants/popdam3/actions/runs/51842674701) (December 25, 3:20 PM EST)
- [51842235716](https://github.com/u2giants/popdam3/actions/runs/51842235716) (December 25, 3:16 PM EST)

`Error: macOS password access blocked verification of sign-in, saved uploads and editing after reinstall`

So since December 25 a red Mac check says nothing about the change being tested, and the Intel Mac is not tested at all.

## 4. What we tried that did NOT work

- **Letting the test stop and report success when macOS asks** (as merged in #2330). A reviewer called that a false pass ([finding #2413](https://github.com/u2giants/popdam3/issues/2413)): sign-in, waiting uploads and editing after the reinstall were not checked, yet the job was green.
- **Making it an error** ([#2445](https://github.com/u2giants/popdam3/pull/2445), another chat). That made it fail every time, because macOS always asks.
- **Do not hunt for a Helper fault in the log lines around the failure.** `Error: ZIP file not provided`, `checkout link missing token` and `Unexpected token '<'` also appear there. They are not what fails the job. The first comes from the old 1.4.29, which looks for a Mac update file we do not publish; the second is the test's deliberate broken link.
- **Windows crash hunt, finished:** do not reopen it. electron-builder 24 read past the end of a text; electron-builder 26, used since 1.4.31, does not. Numbers are on [#2370](https://github.com/u2giants/popdam3/issues/2370).

## 5. Root cause

The Mac files are unsigned. macOS keeps the key to the saved sign-in ("popdam-helper Safe Storage") for the exact program that made it, so a new version put over the old one makes macOS ask a person for permission. The Helper stays closed until someone answers. GitHub's Mac has nobody to answer.

The test is `macReinstall` in [installer-test.cjs, lines 364 to 395](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/apps/popdam-helper/scripts/installer-test.cjs#L364-L395). It installs 1.4.29, signs in, puts the new version over it, then waits for the Helper or for the question (`SecurityAgent`). Line 388 throws when the question came. Everything before it passes: the whole `features` part (sign-in, settings, upload list, web link, check-out, check-in) on a clean install of the new version.

## 6. Exact next steps

**Start on or after January 15, 2027, fresh from `main`.** There is no branch to resume.

1. **Check that it still fails and nobody took it.** Read the newest comments on [#2186](https://github.com/u2giants/popdam3/issues/2186) and the latest pull request run of the workflow.
   - You'll know it worked when: the newest Mac job ends with the error above, or you see that it was repaired and skip to step 4.
2. **Give the question its own outcome: neither a pass nor a failure.** In `macReinstall`, when the question appears, stop the Helper as line 387 does, print a GitHub warning (`::warning::`) saying "NOT VERIFIED: macOS asked for permission, so sign-in, waiting uploads and editing after the reinstall were not checked", and end without the "All checks passed" line and without an error. Keep these as real failures: the Helper neither starts nor asks within 90 seconds; any check fails when macOS does not ask. Do not answer the question by script and do not loosen the key's protection: a real person will still see the question, so that would prove nothing.
   - You'll know it worked when: on the pull request the Apple Mac job finishes with the visible warning, and the Intel Mac job runs after it.
3. **Update the guide in the same pull request:** the sentence about this failure under "Testing the installers without publishing" in [POPDAM_HELPER.md](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md).
   - **Any merge that touches `apps/popdam-helper/`, even only its test, rebuilds the installers and replaces the files staff download** ([publish-popdam-helper.yml](https://github.com/u2giants/popdam3/blob/main/.github/workflows/publish-popdam-helper.yml)). Leave the version number alone: this repair changes nothing for staff, and Helpers that already have that version do not update. Read the newest comments on [#2053](https://github.com/u2giants/popdam3/issues/2053), where chats announce merge pauses.
   - You'll know it worked when: the pull request is merged and `popdam-helper-latest` still serves a version whose files match its `latest.yml`.
4. **Do the real-Mac check** by the steps in the real-Mac handoff, with the version current on that day.
   - You'll know it worked when: its list is posted on #2186 with the Helper and macOS versions.
5. **Close:** tick the open boxes on #2186 and in the [plan](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2186-supported-electron-and-node.md), delete this file and the real-Mac handoff under the successor rule, close #2186.
   - You'll know it worked when: #2186 is closed and neither file is on `main`.

If no Mac can be reached, steps 1 to 3 can still be finished alone. Leave #2186 open and say what is missing.

## 7. Constraints and gotchas

- Branch and pull request only, never a push to `main`. Merge only after the real checks finish. The Mac job itself is advisory.
- The repository is public: no staff names, file server paths, licensed names or secret values.
- Ask staff only in the shared `<Name>+Claude+Albert` Teams group, never privately.
- GitHub sometimes has no Mac free; a cancelled Mac job is then not a test result. Run it again.
- Never cache electron-builder's downloaded tools in the workflows: that once shipped broken uninstallers.
- Never test with live artwork, and leave the real Helper profile on the computer you work on alone.
- **Going back to an older version:** 1.4.28 to 1.4.31 and 1.4.33 each have their own release, such as [popdam-helper-v1.4.33](https://github.com/u2giants/popdam3/releases/tag/popdam-helper-v1.4.33). Steps are in the [guide](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md#going-back-to-an-earlier-version).

## 8. Access and environment

- GitHub as `u2giants`. Sign every post. No secret is needed for steps 1 to 3. Credentials live in the 1Password vault `vibe_coding`; never write values.
- Node 24, as in the workflow. The Mac jobs run only on a pull request, not when the workflow is started by hand.

## 9. Open questions and risks

- **A real Mac:** what happens after "Always Allow" is untested, and the macOS version of the one registered staff Mac is unknown. Electron 45 needs macOS 13.
- **Not proven by this chat:** a check-in to the real file server with the Electron 45 version (the tests use a stand-in server and folder), and a staff computer watched while it updates.
- **Staff versions, counts only, as last read on December 25, 2026:** 6 registered. 4 of the 5 Windows ones were last seen on 1.4.18 or older, and those install an update only after someone quits the Helper from its tray icon. Read `helper_version` and `last_seen_at` in `helper_devices` (read-only) for today's counts.
- **Later, each already in the [guide](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md#runtime-and-oldest-supported-computers-2186):** Electron 45 support ends April 27, 2027 (a weekly check warns); before Electron 46, saved credentials must move to the new `safeStorage` methods; with electron-builder 27, remove the written exception for `tar`.

## Prompt for the next session

```text
Repository: https://github.com/u2giants/popdam3, fresh from main. Do not start before January 15, 2027 (owner decision).

Goal: finish https://github.com/u2giants/popdam3/issues/2186. The desktop Helper already runs on Electron 45 and is live and proven on Windows. Two things are left: GitHub's Mac installer test always fails because macOS asks for permission and nobody can answer, and the check on a real Mac.

Read first:
https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-27T0020Z-edge-dev-claude-2186-github-mac-test.md
https://github.com/u2giants/popdam3/blob/main/HANDOFF.d/2026-12-25T1643Z-edge-dev-antigravity-issue-2186-mac-proof.md

Next action: section 6, step 1 of the first file. Give the test a visible "not verified" outcome that is neither a pass nor a failure, so the Intel Mac test runs again. Merging Helper changes releases to staff: read section 6 step 3 and the newest comments on https://github.com/u2giants/popdam3/issues/2053 first.

Done when: the Apple Mac job ends with that warning and the Intel Mac job runs, the real-Mac list is posted on issue 2186, both handoff files are deleted and the issue is closed. Never push to main. The repository is public: no names, paths or secrets.
```
