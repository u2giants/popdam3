---
issue: 2380
status: OPEN
owner: claude/issue-2380-handoff
---

# Master Data: two small leftovers from the reload work of issue 2211

Issue 2211 is finished, live and closed. The automatic review of its first pull request left [issue 2380](https://github.com/u2giants/popdam3/issues/2380) open with three points. One is fixed; two remain. Nobody has started them.

## 0. Business decisions only the owner can make

None.

## 1. What this application is

PopDAM (https://dam.designflow.app) is POP Creations' internal library of product artwork and product data. Its Master Data page (`/styles`) is a spreadsheet of product styles that staff add to, edit and delete from. It is a React site using TanStack Query for loading and Supabase for data and live change messages. A merge to `main` publishes the site; https://dam.designflow.app/version.json shows the live commit.

## 2. What we set out to do, and why

Each added or deleted row made every open Master Data page download its whole sheet again. [Issue 2211](https://github.com/u2giants/popdam3/issues/2211) made a burst of changes cause one reload, and made added and deleted rows show at once. The plan is [here](https://github.com/u2giants/popdam3/blob/a4f98dd0816c9c4afa68bd68fd604364cc22dc7b/docs/plans/issue-2211-master-data-reloads.md).

## 3. Current state

- **Done and live:** [2302](https://github.com/u2giants/popdam3/pull/2302), [2401](https://github.com/u2giants/popdam3/pull/2401) and the records, [2394](https://github.com/u2giants/popdam3/pull/2394) and [2421](https://github.com/u2giants/popdam3/pull/2421). The live result is [on the issue](https://github.com/u2giants/popdam3/issues/2211#issuecomment-8060129776): rows show or go within about one second, with one reload in each window. The test row was deleted and its absence confirmed in the database.
- **Review point 2 (two reloads in the window that acts): fixed** by 2401 and measured live. The code has since moved to [useStyleRows.ts](https://github.com/u2giants/popdam3/blob/a4f98dd0816c9c4afa68bd68fd604364cc22dc7b/src/pages/styles/useStyleRows.ts).
- **Review point 1 (a row added during the first download can be missed): still open.** Not started.
- **Review point 3 (the guide overstates what a return to the tab saves): still open.** Not started.
- Nothing is uncommitted or half-built.

## 4. What we tried that did not work

- **Relying on "a refresh request restarts a running load".** That is true only once the sheet has some data. See section 5.
- **The existing test for an older load** ([line 478](https://github.com/u2giants/popdam3/blob/a4f98dd0816c9c4afa68bd68fd604364cc22dc7b/src/test/master-data-realtime.test.ts#L478)) does not settle it; step 2 below needs its own case for the first page.
- The live checks started from fully loaded sheets, so they say nothing about it.

## 5. Root causes and key findings

- **Point 1.** `reloadSheet` ([line 110](https://github.com/u2giants/popdam3/blob/a4f98dd0816c9c4afa68bd68fd604364cc22dc7b/src/pages/styles/useStyleRows.ts#L110)) and `reloadAfterOwnChange` ([line 77](https://github.com/u2giants/popdam3/blob/a4f98dd0816c9c4afa68bd68fd604364cc22dc7b/src/pages/styles/useStyleRows.ts#L77)) call `invalidateQueries`. In TanStack Query's `Query.fetch`, a running request is cancelled only when the query already has data; otherwise the caller joins the running request. So if a row is added after the server read the first page, and the quiet period ends before that page arrives, the reload is swallowed. `patchPages` also does nothing while there is no data. The row can then stay missing until the next change or refresh; a loaded sheet counts as fresh for five minutes ([line 9](https://github.com/u2giants/popdam3/blob/a4f98dd0816c9c4afa68bd68fd604364cc22dc7b/src/pages/styles/useStyleRows.ts#L9)). Deleted rows are safe when their message was among the first five of a burst, because their ids are filtered out.
- This was found by reading the code on December 25, 2026. It has **not** been reproduced. The window is short: the first page only, not the later pages.
- **Point 3.** The row count query has no fresh time of its own ([line 32](https://github.com/u2giants/popdam3/blob/a4f98dd0816c9c4afa68bd68fd604364cc22dc7b/src/pages/styles/useStyleRows.ts#L32)), so it uses the app default of five seconds ([line 39](https://github.com/u2giants/popdam3/blob/a4f98dd0816c9c4afa68bd68fd604364cc22dc7b/src/lib/query-client.ts#L39)). By the code, a return to the tab can still send the count and similar small lookups, while [the guide](https://github.com/u2giants/popdam3/blob/a4f98dd0816c9c4afa68bd68fd604364cc22dc7b/docs/MASTER_DATA.md#L183) says it "downloads nothing". No sheet reload happens; that was measured.

## 6. Exact next steps

1. Start a branch from `origin/main` and check that no open pull request changes `useStyleRows.ts`. *You'll know it worked when* the open list shows none, or you have agreed the order with its owner.
2. Add a failing test to [master-data-realtime.test.ts](https://github.com/u2giants/popdam3/blob/a4f98dd0816c9c4afa68bd68fd604364cc22dc7b/src/test/master-data-realtime.test.ts): hold the first page's response, deliver an INSERT message, wait past 500 ms, release a response without the new row, and expect a second load that shows it. *You'll know it worked when* it fails on the present code because no second load happens. If it passes instead, point 1 is not a defect: record that on issue 2380 and skip step 3.
3. Fix it in `useStyleRows.ts` with the least code. Suggested: when the sheet still has no data, keep the reload waiting and run it when the first load ends. Cover the window's own add as well. *You'll know it worked when* the new test passes and every existing case in that file still passes, above all the one-reload cases.
4. Correct the guide sentence to say that no sheet rows are downloaded, and that the small count and lookup requests may still run. *You'll know it worked when* the sentence matches section 5.
5. Open one pull request, let the required checks pass, merge it, and confirm the live version contains it. Then close issue 2380 and delete this file. *You'll know it worked when* `/version.json` shows a commit containing the merge.

## 7. Constraints and gotchas

- Never push to `main`. AI reviews are advice and are never waited for.
- Website merges publish only the newest merge; read [issue 2053](https://github.com/u2giants/popdam3/issues/2053) for the turn order first.
- The repository is public: no staff names, licensed names, item numbers, secrets or server paths.
- No live test row is needed. Staff use the live sheet, and the tests can hold a response where a live check cannot.
- With Node 26, run tests with `NODE_OPTIONS=--no-experimental-webstorage`. If `path-filters` tests fail on missing exports, run `npx tsc -p packages/path-filters`.

## 8. Access and environment

The `gh` login `u2giants` is enough. No secret and no database access is needed.

## 9. Open questions and risks

- **Risk:** a careless fix brings back two reloads. The one-reload tests guard against it.
- **Decision, December 25, 2026:** these two points were left for a later session because this one was told to wrap up and start nothing new.
