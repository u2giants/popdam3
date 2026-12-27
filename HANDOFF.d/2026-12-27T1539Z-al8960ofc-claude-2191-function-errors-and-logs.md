---
issue: 2191
status: BLOCKED
owner: claude/issue-2191-settings-and-logs, claude/issue-2191-bad-requests
---

# Handoff: clear errors and searchable logs from the server functions (issue 2191)

Written December 27, 2026 by the Claude chat "2191: Clear errors and searchable logs", when Albert closed the whole group of chats.

## 0. Business decisions only the owner can make

None. Nothing here needs a business decision.

Two technical steps were refused by the permission settings of the chat (section 4). The coordinator asked Albert for a go-ahead on both. No answer was known on December 27, 2026, so do neither before he gives it:

- Merge and release [#2594](https://github.com/u2giants/popdam3/pull/2594) and then [#2595](https://github.com/u2giants/popdam3/pull/2595). Recommendation: yes. This blocks section 6, steps 3 to 7. Steps 1 and 2 (bringing the branches up to date) are not blocked.
- Send one harmless wrong request to the live functions, as proof. Recommendation: yes, but section 6, step 5 also gives a way without it.

## 1. What this application is

PopDAM is the picture and artwork library of POP Creations, used by its staff at https://dam.designflow.app. The website, two background programs (the "bridge" on the file server and the Windows agent) and the desktop helper all talk to 13 Supabase server functions, in [supabase/functions](https://github.com/u2giants/popdam3/tree/main/supabase/functions). A merge to `main` that touches that folder releases all 13 at once through [deploy-supabase.yml](https://github.com/u2giants/popdam3/blob/main/.github/workflows/deploy-supabase.yml), in about one minute.

## 2. What we set out to do, and why

The December 24, 2026 best-practices review found three things: a server fault reached the browser as a vague network failure, a wrong request was reported as a server fault and sent three times, and the logs were loose text. The plan is [issue-2191-function-errors-and-logs.md](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2191-function-errors-and-logs.md). Its section 13 says when the work is done.

## 3. Current state

| Step | State |
|---|---|
| 1. Front door catches everything | Live since December 25, 2026, 4:47 PM EST: [#2572](https://github.com/u2giants/popdam3/pull/2572) |
| 2. Built-in server | Live since December 25, 2026, 5:51 PM EST: [#2592](https://github.com/u2giants/popdam3/pull/2592) |
| 4 and 5. Named settings, log lines in the small functions | Pushed, **not merged, not deployed**: [#2594](https://github.com/u2giants/popdam3/pull/2594), branch `claude/issue-2191-settings-and-logs`, head [d140a5b66](https://github.com/u2giants/popdam3/commit/d140a5b661b669224b3af8bd077cf46da9785464) |
| 3. Wrong request gets 400 | Pushed, **not merged, not deployed**: [#2595](https://github.com/u2giants/popdam3/pull/2595), branch `claude/issue-2191-bad-requests`, head [cb7c5066c](https://github.com/u2giants/popdam3/commit/cb7c5066cbf8366a0b8e662cf4ff4f5fc9ceb447). It contains #2594 |
| 6. Live proof | Partly there, see below |

Both open pull requests had every check green on December 25, 2026, 8:07 PM EST, against `main` of that evening. Since then `main` changed the same files, so **both conflict now**. Section 6 says how to resolve each conflict.

Live proof found on December 27, 2026 in the server log, read only: 254 faults since December 26, 10:40 AM EST, each a single JSON line with function name, status, reason and request id. Most come from a database outage on December 26, 6:19 to 6:32 PM EST. Example: `dam-search-ai`, 503, December 27, 5:07 AM EST, id `1c4c73a9-bc5c-464a-b7fb-9807bb557731`. Not proved: that a person sees the reference on the screen, and that a wrong request gets 400 (step 3 is not live).

Not started: the log lines of `admin-api`, `agent-api`, `_shared/admin-handlers`, `_shared/agent-handlers`, `agent-metadata.ts`, `indexed-write-receipt.ts` and `retire-missing-handler.ts`. The task said to leave them until [#2057](https://github.com/u2giants/popdam3/issues/2057) has split the two big functions. The three console lines in `_shared/product-code.ts` and `_shared/search-spelling.ts` stay for good, because the website shares those files.

## 4. What did not work

- **The release command for #2594 was refused** on December 25, 2026, 8:08 PM EST, with no reason given. It posted on #2053, merged, and watched the release in one go. Nothing in it ran. It was not tried in another form.
- **A test request to the 13 live functions was refused** on December 25, 2026, 4:46 PM EST. It was an empty request without a sign-in. Do not send it without Albert's go-ahead.
- **Waiting with the pull-request waiter cost hours.** It only returns at a merge, a failed required check or its deadline, and the failures here were in advisory checks. Give it `--timeout-minutes 10 --allow-unqueued`; the checks take about 7 minutes.
- **`_shared/logger.ts` cannot be imported by files the website bundles**, because it uses a server-only module. That is why two shared files keep console lines.
- **TypeScript parameter properties** in `_shared` files break the plain Node tests, which only strip types.
- **Tests that read source text or give empty settings broke** when code moved: `tests/export-table.test.mjs` and `src/test/export-sql-dump-integrity.test.ts`. Both are fixed on the branches.

## 5. Findings

- The front door is `corsServe` in [_shared/http.ts](https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/http.ts). It makes the request id, answers an unexpected fault with "Something went wrong. Please try again. Reference: id", and writes one log line for every answer of 500 or more. The log writer is [_shared/logger.ts](https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/logger.ts).
- Agents never repeat a 4xx answer and may repeat a 5xx. The website repeats a 500 up to two times. So a wrong status changes behavior, not only the text.
- In `admin-api` the sign-in check must stay outside the `try` whose `catch` shows the fault text. Otherwise a caller who is not signed in could read internal details. #2595 does this and has a test ("does not show a fault of the sign-in check").
- On the Windows machine used here, four `measure-indexed-writes` Node tests and 46 website tests fail (the website tests lack browser storage). The same tests passed on GitHub.
- Seen in the log, not part of this issue, and not looked into by us: `claim_style_guide_pdf_text` ran into the database time limit 6 times on December 26, 8:09 to 8:12 PM EST, during a live test of [#2206](https://github.com/u2giants/popdam3/issues/2206), and one style group update did on December 27, 4:46 AM EST.

## 6. Exact next steps

1. **Bring #2594 up to date** (merge `origin/main` into its branch). Three conflicts, all under [supabase/functions](https://github.com/u2giants/popdam3/tree/main/supabase/functions):
   - `_shared/admin-auth.ts`: keep `main`'s import of `isAuthRetryableFetchError` and its `fetch` wrapper that records `httpStatus`. Keep our `logger` and `requiredEnv` imports, and use `requiredEnv("SUPABASE_URL")` and `requiredEnv("SUPABASE_ANON_KEY")`. Replace the `console.error` line with `logger.error("Token rejected by the user lookup", { error: userError, http_status: httpStatus ?? "no reply" })`.
   - `_shared/sku-parser.ts`: take `main`'s side whole (`const info = await getColdLionItemInfo(sku);` with its comment). A failed look-up must fail the file ([shared-db#8411](https://github.com/popcre/shared-db/issues/8411)). Remove imports that nothing uses then.
   - `verify-app-access/index.ts`: keep our form without the outer `try`/`catch`, and put `main`'s new body in it: `getUserAppAccess(userId)`, the `access.ok` check, `access.apps`. Use `requiredEnv` for both settings.

   Then search `supabase/functions` for `Deno.env.get(...)!`. `main` had 22 such lines on December 27, 2026, some of them new. Replace each one, and turn new console lines in the small functions into `logger` lines. You know it worked when that search finds nothing and all checks are green.
2. **Bring #2595 up to date** by merging the updated #2594 branch. Besides the three files above:
   - `_shared/admin-handlers/follow-coldlion.ts`: `main` deleted it; accept the deletion. Turn the two `throw new Error("after_id must be a UUID")` in `_shared/admin-handlers/metadata-handlers.ts` into `RequestError`.
   - `agent-api/index.ts`: our branch took away the outer `try`, so the long `switch` moved two spaces. Take `main`'s cases (among them `claim-style-guide-pdf-text` with `inside_pages`, `transcribe-style-guide-pdf-page` and `transcribe-pdf-page`), take away the outer `try`/`catch` again, and run the Deno formatter. Look through `main`'s new handlers for wrong input that throws a plain `Error`.

   `agent-requests.contract.test.ts` and `installed-agents.test.ts` must pass without a change by us, because installed agents cannot change with the server ([#2107](https://github.com/u2giants/popdam3/issues/2107) asked for this). You know it worked when all checks are green.
3. **With Albert's go-ahead (section 0), release #2594.** Read the newest comments on [#2053](https://github.com/u2giants/popdam3/issues/2053) and ask for a turn; ours was given back on December 27, 2026. Post the version to go back to, then merge. You know it worked when the release run succeeded, both agents checked in after it (`agent_registrations.last_heartbeat`), and the function log shows no new kind of fault. Post that it is live.
4. **Release #2595 the same way.** It closes the review finding [#2598](https://github.com/u2giants/popdam3/issues/2598). You know it worked when step 3's checks pass again and the agents' calls still answer 200.
5. **Finish the live proof on #2191.** With Albert's go-ahead: send one wrong request and find its reference in the log. Without it: use the next real fault that a person reports with a reference. Also confirm search, sign-in, check-out and agent check-ins. You know it worked when the log lines, without private details, are on the issue.
6. **After #2057 has split the two big functions,** convert their log lines (list in section 3). Agree there on who does it. You know it worked when no plain console line is left in them.
7. **Update STATUS** in the plan and in the issue text, record leftovers, delete this file, and leave closing the issue to the coordinator of the best-practices work. You know it worked when section 13 of the plan is fully ticked.

## 7. Constraints

- Every server-function merge releases all functions. One at a time, by turn on #2053.
- Do not start or edit the issues of the other coordinators (2032 to 2042, 2054 to 2062, 2104 to 2111). Leave dropped database errors (#2054), type checks (#2055) and the split (#2057) alone. Keep the form and masking of `report-client-error` (#2185).
- No personal details, keys or search words in a log line. The repository is public.
- Feature branch and pull request only; AI reviews are advice. Sign GitHub posts.

## 8. Access and environment

GitHub through the `gh` tool as `u2giants`. Supabase project `qsllyeztdwjgirsysgai` through its connector, for reading logs and tables only. No password or key was seen or changed. Type check: `deno check --frozen */index.ts` inside `supabase/functions`. Function tests: `npx vitest run supabase/functions`. Node tests: `npm run test:node`.

## 9. Open questions and risks

- A changed status could stop an agent from repeating something it should repeat. The two contract tests in section 6, step 2 guard this.
- December 25, 2026: the small functions were converted in one pull request, not one each as the plan said, to use fewer release turns.
- December 25, 2026: administrators keep seeing the fault text in `admin-api`, with the reference. Other people see only the plain text.
- To undo a release, revert its pull request; the functions release again by themselves.
