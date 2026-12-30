---
issue: 2213
status: OPEN
owner: claude/2213-handoff
---

# Handoff: prove the faster check-out on one real computer (issue 2213, step 3)

Written December 27, 2026 by the lead session for [issue 2213](https://github.com/u2giants/popdam3/issues/2213). Plan, read its STATUS first: [issue-2213-checkout-wait.md](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2213-checkout-wait.md).

## 0. Business decisions only the owner can make

- **After step 3 is proven, and not before: may SeaDrive be removed from AL8960OFC?** It was installed only for these measurements. Recommendation: keep it if anyone will use the helper there, otherwise remove it. Blocks nothing.

Already settled, do NOT ask again:

- December 25, 2026: installing SeaDrive on AL8960OFC (Q108, answer A). Done, and the owner signed in to it.
- December 26, 2026: installing the published helper on AL8960OFC and one sign-in to it (Q150, answer A). Both done.

## 1. What this application is

PopDAM is POP Creations' library of design files, used by designers and staff at https://dam.designflow.app. The PopDAM Helper is a small Windows and Mac program ([source](https://github.com/u2giants/popdam3/tree/main/apps/popdam-helper), [guide](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md)). "Check out" copies a file to a private work folder, locks it for others and opens it; "check in" sends it back. The helper gets files through SeaDrive, the Seafile program that shows the file server as a folder and downloads a file only when it is opened.

## 2. What we set out to do, and why

Every check-out through SeaDrive waited at least six seconds, even for a file already on the computer. The goal is to remove that wait without ever opening a half-downloaded file. Steps 1 (measure) and 2 (build and release) are done. Step 3, one real check-out and check-in of a local file and of one not downloaded, is left.

## 3. Current state

- **The fix is merged and released:** [PR 2507](https://github.com/u2giants/popdam3/pull/2507), in [seafileAdapter.ts](https://github.com/u2giants/popdam3/blob/main/apps/popdam-helper/src/main/seafileAdapter.ts) (`isFullyOnDisk`, used by `ensureHydrated`). On Windows a file whose space on disk covers its whole size is used at once. Everything else behaves as before. The published helper is 1.4.33 for Windows and Mac ([proof](https://github.com/u2giants/popdam3/issues/2213#issuecomment-8072698418)).
- **AL8960OFC, December 27, 2026:**
  - Helper **1.4.33** is installed, checksum matched, and replaced 1.0.0, which had never been signed in.
  - **The owner has signed in.** The helper registered the computer at 12:00 PM EST. Its first start logged a refusal (402) from the old, retired server address; the sign-in replaced that address.
  - SeaDrive 3.0.28 is installed, signed in and running.
  - The helper's setting `seaDriveRoot` was **missing** before. It now names the SeaDrive account folder on that computer. It is needed for step 3, because the helper does not search that drive by itself.
- **Saved old version and settings:** folder `popdam-helper-backup-2213` in the Windows user's home folder on AL8960OFC: `program-1.0.0`, `appdata-popdam-helper`, `appdata-POP-DAM-Helper` and `HOW-TO-PUT-BACK.txt`.
- **Two test files,** made for this work, 42,000,040 bytes each, random noise saved as PSD. They are the only files in the folder `_PopDAM test 2213` in the Generic Decor library, and both are in PopDAM. Search PopDAM for `popdam-test-2213`:

| File | PopDAM id | State on AL8960OFC at 11:50 AM EST | SHA-256 |
|---|---|---|---|
| `popdam-test-2213-local.psd` | `38ce2e70-983a-4de9-9f91-aabceea19696` | fully downloaded | `a30467a93a433cfab38bb09aec0a78b3ba10f2a776de12af3ba7e25f45da7aa7` |
| `popdam-test-2213-remote.psd` | `475b0ca3-f58b-4df4-b34e-d374a47f8ea5` | not downloaded, 0 bytes on disk | `e54f62403bd5f5d67d614ab6ed361a42ac02cd9160a4834bcdd73d7ba4faba93` |

- **Not started:** the timed check-outs and check-ins. The database holds no check-out of either file.
- No code, pull request or release is waiting.

## 4. What did NOT work

- **Trusting the file size.** SeaDrive shows the full size before any content arrives, so the former two equal readings never proved a download was finished. Space on disk does.
- **Measuring without SeaDrive.** No reachable computer had it, which is why it was installed on AL8960OFC.
- **Reading the remote test file before the test.** Opening, hashing, previewing or copying it through SeaDrive downloads it and spoils the measurement. Read only its size and space on disk.
- **Website tests under Node 26** fail for lack of browser storage. Use Node 24, as CI does.
- **Do not start the helper from a terminal tab.** Its output stays tied to that tab, so stopping the tab can close it. Use the Start menu.

## 5. Key findings

- A first read or a copy of a file that is not downloaded waits until all of it has arrived (about 72 seconds for 450 to 520 MB, [step 1 figures](https://github.com/u2giants/popdam3/issues/2213#issuecomment-8070129694)).
- `resolveCopyAndOpen` in [checkoutManager.ts](https://github.com/u2giants/popdam3/blob/main/apps/popdam-helper/src/main/checkoutManager.ts) falls back to a Synology folder when SeaDrive fails, with only a log line. No such folder is mapped on AL8960OFC, so a SeaDrive failure there shows as an error. Still confirm that each check-out's record names `seafile` as its source.
- The helper writes a daily log in its `POP DAM Helper` data folder, with times to the millisecond (in UTC; EST is five hours earlier).

## 6. Exact next steps

1. **On AL8960OFC, confirm the helper is running and signed in:** click the small up arrow next to the clock, then the PopDAM Helper icon. If it asks for a sign-in, the owner clicks "Continue with Microsoft" there and finishes in the browser; never type a password for them. *Worked when:* the window shows no sign-in button.
2. **Confirm the installed version equals the published one** in [latest.yml](https://github.com/u2giants/popdam3/releases/download/popdam-helper-latest/latest.yml). The helper may have updated itself; that is fine if the new version still contains `isFullyOnDisk`. Record the version. *Worked when:* both numbers match.
3. **Confirm the starting states** from size and space on disk only (Node `stat().blocks * 512`): local file at least 42,000,040, remote file 0. *Worked when:* both match. If the remote file has been downloaded, use SeaDrive's own "free up space" on that one file.
4. **Take the measurements below.** Check out each file from its page in PopDAM. *Worked when:* every line has a figure.
5. **Check both files in** from the helper window. *Worked when:* the helper shows no open check-out and the SHA-256 of each file on the file server equals the table above.
6. **Clean up,** only after both are checked in. Look in the folder `_PopDAM test 2213` first: it should hold only the two files and the file server's own `@eaDir` preview folder. Then delete that folder from the file server. PopDAM marks the files missing at a later scan. With the helper closed, remove `seaDriveRoot` from its `config.json`, because it was missing before. *Worked when:* the folder is gone and the setting is missing.
7. **Post the evidence on issue 2213,** tick what it proves, update STATUS row 3 in the plan and the issue, and tell the coordinating session. Leave the issue open until that session has checked the evidence. Say what stays installed: the helper and SeaDrive. Then ask section 0's question. *Worked when:* the issue shows the figures and the row is updated.

**Measurements still to take, all of them:**

- Local file: seconds from the check-out click until the file opens. Expected: about a second, about six seconds less than before.
- Remote file: the same seconds, and proof that the copy in the work folder is complete (SHA-256 equals the table).
- Local file: SHA-256 of the copy in the work folder.
- Both: the source used was SeaDrive, not the fallback.
- Both: seconds for the check-in, and SHA-256 on the file server afterwards.

**To go back to the old helper** (only if needed): quit the helper, copy `program-1.0.0` over the installed program folder and `appdata-popdam-helper` over the helper's settings folder. `HOW-TO-PUT-BACK.txt` names both folders.

## 7. Constraints and gotchas

- Test files only, never a designer's file.
- Windows prompts and passwords are the owner's. Change no Windows security setting and install nothing else.
- Leave SeaDrive open and installed until step 3 is proven.
- The repository is public: no staff names, licensed names, SKUs, secrets or file-server paths.
- The backup upload to the file server is a separate problem ([issue 2528](https://github.com/u2giants/popdam3/issues/2528)). If a check-in goes that way instead of through SeaDrive, record it and stop.
- In Git Bash on AL8960OFC, `TZ=America/New_York date` prints GMT. Use `TZ=EST5EDT date`.

## 8. Access and environment

- Step 3 must run on AL8960OFC. GitHub is signed in as `u2giants`; sign posts with `$AI_GH_SIGNATURE`.
- Read-only database questions: Supabase project `qsllyeztdwjgirsysgai`, table `asset_checkouts`.
- No secret is needed. Any credential would be in the 1Password vault `vibe_coding`.

## 9. Open questions and risks

- **Not measured:** a connection lost during the first read of a file, and how a Mac reports an unfinished download. Macs keep the former wait (decided December 25, 2026).
- The wait before the local file opens includes the copy and the start of the program that opens it. Report the helper's own part from its log as well as the total.
- If the figures do not show the gain, or a copy is incomplete, post that and stop. The way back is a release with the former behaviour.
