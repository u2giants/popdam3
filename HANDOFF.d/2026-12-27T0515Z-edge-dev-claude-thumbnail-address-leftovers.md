---
issue: none  # No issue exists. This closing session was told to start nothing new, so step 1 opens one.
status: OPEN
owner: unassigned (written by the closed session for issue 2041)
---

# Thumbnail addresses: two older gaps left after issue 2041

Written December 27, 2026, about 12:15 AM EST. All times are EST. Code links are fixed to commit [37cf49a3](https://github.com/u2giants/popdam3/commit/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf). Line numbers drift, so find the named function first.

## 0. Business decisions only the owner can make

None. Nothing in this workstream needs the owner. Both gaps are technical repairs.

Already settled, do not ask again: issue 2041 is accepted and closed (December 25, 2026).

## 1. What this application is

PopDAM is POP Creations' internal picture and artwork library, at https://dam.designflow.app. Staff use it to find product art and to export spreadsheets with pictures in them. The code is https://github.com/u2giants/popdam3.

- The **website** is React, in `src/`.
- The **server functions** run on Supabase, in `supabase/functions/`. `admin-api` is one of them.
- The **bridge agent** (`apps/bridge-agent/`) runs on the file server. It reads the artwork and uploads small preview pictures ("thumbnails").
- The previews are stored in a DigitalOcean Spaces bucket named `popdam`. The first folder of each address says what it is: `/thumbnails/` for normal items, `/siblings/` for pictures found by the "Alternative Images" scan.
- A **style group** is one product with all its files. Its **cover** is the preview shown for it.

## 2. What we set out to do, and why

[Issue 2041](https://github.com/u2giants/popdam3/issues/2041), a low severity security finding, asked for limits on the service that downloads a preview for the spreadsheet export. That is finished. While measuring real previews and proving the change live, the session found two older gaps outside its scope. This file hands them over.

## 3. Current state

**Finished and live:**

- [Pull request 2301](https://github.com/u2giants/popdam3/pull/2301) is merged as [453f3b83](https://github.com/u2giants/popdam3/commit/453f3b839259ff9bb000a61259e55c2c360211ec) and was deployed on December 24, 2026 at 11:09 PM.
- [Pull request 2557](https://github.com/u2giants/popdam3/pull/2557) marked [the plan](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/docs/plans/issue-2041-thumbnail-fetch.md) done. It is documentation only.
- The [live proof](https://github.com/u2giants/popdam3/issues/2041#issuecomment-8073421700) shows 12 of 12 expected pictures in a real export.

**Gap A, not started: previews under `/siblings/` are refused.** One rule, [`isAllowedThumbnailUrl`](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/supabase/functions/_shared/validators.ts#L95-L111), accepts only addresses that start with `/thumbnails/`. It is used in two places:

1. [The export download](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/supabase/functions/admin-api/index.ts#L194). A cover stored under `/siblings/` gets "Thumbnail URL is not allowed" (400), and the spreadsheet says "Image fetch failed". On December 24, 2026 there were 2 such covers and 10 such files. **Seen live.**
2. [`handleIngestSiblingImages`](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/supabase/functions/_shared/admin-handlers/sibling-scan-handlers.ts#L353), the step behind the "Alternative Images" button that adds scanned pictures to a style group. The bridge agent always stores those previews under `/siblings/` ([scan](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/apps/bridge-agent/src/handlers/sibling-scan.ts#L113-L117), [upload](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/apps/bridge-agent/src/uploader.ts#L88-L97)). So every scanned picture that has a preview should be refused with "thumbnail_url is not an allowed thumbnail host". **Found by reading the code only. Not seen live.**

**Gap B, not started: a picture address that does not exist.** `cdn.designflow.app` has no DNS record (checked again December 27, 2026, 12:11 AM: "no such name"). These guides still give it as the picture address:

- [docs/architecture.md, line 89](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/docs/architecture.md#L89) and [line 229](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/docs/architecture.md#L229)
- [docs/agents-reference.md, line 226](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/docs/agents-reference.md#L226)

It is also in two allowed lists: [validators.ts](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/supabase/functions/_shared/validators.ts#L95-L111) and [gemini-batch.ts, line 16](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/apps/worker/src/gemini-batch.ts#L16).

## 4. What we tried that did not work

- **Blaming the new limits for the refused cover.** The rule is the same just before pull request 2301. Issue 2041 did not cause it.
- **Treating missing export pictures as this gap.** The first live export lost 6 normal pictures. The server log shows those requests never arrived. The browser on that computer was pausing pages for up to a minute. A second run was complete. Why the browser paused was not found. If normal pictures go missing, compare the server log with the browser before suspecting Gap A.
- **Trusting the existing tests for Gap A.** The [scan tests](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/supabase/functions/_shared/admin-handlers/sibling-scan-handlers.test.mjs#L209) use a `/thumbnails/` address as their sample, which the bridge agent never produces for a scan. So they cannot catch this.

## 5. Root causes and key findings

- The rule came in with [pull request 458](https://github.com/u2giants/popdam3/pull/458), commit [53e848c1](https://github.com/u2giants/popdam3/commit/53e848c1), on October 21, 2026. The step that adds scanned pictures had no address check before that.
- Every preview and cover address stored on December 24, 2026 used `popdam.nyc3.digitaloceanspaces.com`. None used `cdn.designflow.app`. The bucket's second working address is `popdam.nyc3.cdn.digitaloceanspaces.com`.
- All 341,636 stored previews were JPEG, the largest 0.35 MB ([measurement](https://github.com/u2giants/popdam3/issues/2041#issuecomment-8054032628)).

## 6. Exact next steps

1. Search the open issues for "siblings" and "Alternative Images" (none matched on December 27, 2026). Open one issue for both gaps and link this file. Done when the issue exists.
2. Confirm Gap A's second effect without changing anything: read the add-image code above and look for past attempts in the records you can read. Do not add a picture in production only to test. Done when the issue says what was confirmed and how.
3. Write the failing test first: in the scan tests, change the sample preview to `https://popdam.nyc3.digitaloceanspaces.com/siblings/one.jpg`. Done when "ingest uses the scan's file facts" fails with the refusal above.
4. Change `isAllowedThumbnailUrl` to accept `/siblings/` as well as `/thumbnails/`, on the same hosts only. Keep refusing every other folder, and test both sides. Done when the new and existing tests pass.
5. For Gap B, replace the dead address in the three guide lines with `popdam.nyc3.digitaloceanspaces.com`. Check that no stored address uses the dead one, then remove it from the two allowed lists and from the tests that use it as a sample. Done when a search for `cdn.designflow.app` finds only history.
6. Merge through a pull request and confirm the deployment is the merged commit. Then prove it live: export one item whose cover is under `/siblings/`. Done when its picture is in the spreadsheet. Delete the spreadsheet afterwards.
7. Delete this file in the pull request that finishes the work. Done when it is gone from `main`.

## 7. Constraints and gotchas

- This is security code. Never widen the hosts, allow every folder, or drop the check. The limits in [thumbnail-fetch.ts](https://github.com/u2giants/popdam3/blob/37cf49a34d0cfdfaffb9ecf080a88164b9d72baf/supabase/functions/_shared/thumbnail-fetch.ts) stay.
- Use your own worktree, branch and pull request. Never push to `main`.
- The repository is public. Post no item numbers, licensed names, staff names or file server paths. Keep exported files off GitHub.
- Merging a change under `supabase/functions/` deploys it. Check for other sessions working in `admin-api` first.
- Do not move or rename stored pictures. Their addresses are saved in the database.

## 8. Access and environment

- GitHub through `gh`, as `u2giants`. The export needs an administrator already signed in at https://dam.designflow.app. Never type a password.
- Server logs come from the Supabase connector, read only.
- Credentials are in the 1Password vault `vibe_coding`. Read the database only through the read-only login.

## 9. Open questions and risks

- Is adding "Alternative Images" really failing for staff? The code says it should have failed since October 21, 2026, but nobody has confirmed it. If it is, it matters more than the 2 covers, so do Gap A first.
- The counts (2 covers, 10 files) are from December 24, 2026. Count again before relying on them.
- Risk of the Gap A repair is low: it allows one more folder in POP's own bucket.
