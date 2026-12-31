---
issue: 2198
status: OPEN
owner: claude/issue-2198-handoff
---

# Library filter lists: one dated check left, December 31, 2026

The change is finished, live and checked in the browser. Only a count of production requests remains.

## 0. Business decisions only the owner can make

None. Nothing in this workstream needs the owner.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork and documents, used by employees to browse, search and tag design files. The website is https://dam.designflow.app (React), on a Supabase database shared with other POP applications (project `qsllyeztdwjgirsysgai`). Repository: https://github.com/u2giants/popdam3, branch `main`.

## 2. What we set out to do, and why

A performance review on December 24, 2026 found that every visit to the Library page asked the database for filter lists (customers, materials, folder programs, and filter options), about three seconds of work, although the filter panel starts closed. The goal: ask only when the panel is open. Full plan: https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2198-closed-filter-queries.md

## 3. Current state

- Done, merged and deployed: https://github.com/u2giants/popdam3/pull/2238 (commit https://github.com/u2giants/popdam3/commit/7875809a124f717b2865077a84361c45887cf245). The site ran exactly that commit when it was checked on December 24.
- Live check passed: nothing is requested while the panel is closed, each list once on opening, nothing on reopening, and the filters behave as before. Evidence: https://github.com/u2giants/popdam3/issues/2198#issuecomment-8050959420
- The page still passes the panel state to all four lists on `main` as of December 27: https://github.com/u2giants/popdam3/blob/44abe99e4d0430af6fb1d70c366111850970770a/src/pages/Index.tsx#L106-L127
- Plan status merged: https://github.com/u2giants/popdam3/pull/2252
- Not done: the December 31 count. Issue 2198 is open and `live proof` is unticked.

## 4. What did not work

- **Counting with the database statistics (`pg_stat_statements`).** This was the first plan. The upgrade reset them on December 26 at 6:22 PM EST, and they now purge rarely used entries (37 purges in 18 hours), so a missing count would look like a pass. Do not go back to it.
- **The older log address `analytics/endpoints/logs.all`.** It answers 410 and is gone. Use the Supabase connection's `query_logs` tool.
- **Log windows longer than 24 hours.** The tool's own description says they are refused; run one day at a time.
- **Running all tests locally on Node 26.** 13 tests in 5 unrelated files fail because of that version's web storage; they fail on unchanged code too. They pass with `NODE_OPTIONS=--no-experimental-webstorage`, and in CI, which uses Node 24.

## 5. Key findings

- In the request logs, the Library's own count request (`HEAD /rest/v1/style_groups` from a browser) stands for Library use. Rows that are not from a browser come from other programs and must be left out.
- December 22 and 23 together, before the change: 1.55 customers, 1.14 materials and 1.56 folder-program requests per Library count. December 25 and 26, after it: 4, 4 and 6 requests against 56 Library counts. That is encouraging but holiday traffic, so it is not the proof.
- https://github.com/u2giants/popdam3/issues/2203 reduced the Library count requests on December 25. That makes the test stricter, not easier.

## 6. Exact next steps

1. On December 31, 2026, at or after 7:32 PM EST, run the query in https://github.com/u2giants/popdam3/issues/2198#issuecomment-8126132609 for December 28, 29 and 30, one day at a time. You'll know it worked when each day returns a `HEAD` row with `browser` = 1, or the day clearly had no use.
2. Apply the pass rule in that comment: at least 20 Library counts, and each list at most 0.5 per Library count. You'll know it worked when the rule gives one answer: pass, too little use, or not a pass.
3. Post the three days' counts and the verdict on issue 2198, signed with `$AI_GH_SIGNATURE`. On a pass, tick `live proof` in the issue and in the plan file, set step 3 to done, delete this handoff in the same pull request, then close the issue. If there was too little use, write the new date on the issue. If it is not a pass, follow the comment's last rule and leave the issue open. You'll know it worked when the issue shows the result and any pull request is merged.

## 7. Constraints and gotchas

- Production is read-only for this check.
- The repository is public: no staff names, licensed names, SKUs, secrets or file-server paths.
- Never push to `main`; use a branch and a pull request. AI review is advice and is not waited on.
- People do open the panel, and one request each per opening is correct. A few requests are expected.

## 8. Access and environment

- GitHub: `gh`, signed in as `u2giants`.
- Logs: the Supabase connection's `query_logs` tool, project `qsllyeztdwjgirsysgai`. No other secret is needed.

## 9. Open questions and risks

- Log retention was not looked up. On December 27 the logs still held December 22, which is enough for this check if it runs on time. A long delay could lose the days.
- Decision, December 27, 2026: the request logs replace the database statistics, for the reasons in section 4.
- The Customer filter that returned no style groups is separate work, in https://github.com/u2giants/popdam3/issues/2299. It has its own session and is not part of this handoff.
