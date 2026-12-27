---
issue: 2187
status: OPEN
owner: claude/94c1d6db (session closed; anyone may take it)
---

# Network time limits (#2187): all code is live, four proofs and one test fix remain

## 0. Business decisions only the owner can make

None. Nothing in this workstream needs the owner.

Already settled, do not re-ask: **all Mac work is snoozed until January 15, 2027** ([owner decision, December 24, 2026](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8054690024)). Do not ask for a Mac before then.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork and documents (website: https://dam.designflow.app). PopSG is its style-guide side and shares the code. Repository: https://github.com/u2giants/popdam3. The parts that matter here:

- **Server functions** (Supabase edge functions, `supabase/functions`): the agents talk only to the one called `agent-api`.
- **Windows agent** (`apps/windows-agent`): draws pictures of design files ("renders") on an office PC. It updates itself.
- **Bridge agent** (`apps/bridge-agent`): scans the office file server. It is updated only on request, from Settings.
- **Helper** (`apps/popdam-helper`): the desktop program staff use to check files out and in.

## 2. What we set out to do, and why

Many network calls never gave up by themselves, so one silent connection could hold an agent's check-in, or every waiting upload in the Helper, for minutes or longer. The goal: every call has a limit, and a slow but moving upload still finishes. Plan: [issue-2187-network-time-limits.md](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2187-network-time-limits.md); its STATUS table is also in [#2187](https://github.com/u2giants/popdam3/issues/2187). It came from the [best-practices review](https://github.com/u2giants/popdam3/blob/main/docs/audit-2026-12-24-best-practices.md).

## 3. Current state

Steps 1 to 6 are merged, released and live. Nothing is unpushed or half-edited. No release turn, lock or background job is held.

| Part | Change | Live in | Version to go back to |
|---|---|---|---|
| Server functions | [#2514](https://github.com/u2giants/popdam3/pull/2514) | December 25, 2026, 12:27 PM EST | revert the pull request |
| Helper | [#2524](https://github.com/u2giants/popdam3/pull/2524) | 1.4.33, December 25, 2026 | 1.4.31 (1.4.32 was not kept) |
| Bridge | [#2521](https://github.com/u2giants/popdam3/pull/2521), closed because it went out inside [#2321](https://github.com/u2giants/popdam3/pull/2321) | 1.17.23, December 26, 2026 | see the newest posts on [#2053](https://github.com/u2giants/popdam3/issues/2053) |
| Windows agent | [#2520](https://github.com/u2giants/popdam3/pull/2520) | 0.17.7.276, December 26, 2026 | 0.17.7.275 was the last one without it |

The limits:

- Windows agent: 30 s, and 60 or 120 s for the slow actions listed in [api-client.ts](https://github.com/u2giants/popdam3/blob/main/apps/windows-agent/src/api-client.ts). Its update download stops after 120 s of silence ([download.ts](https://github.com/u2giants/popdam3/blob/main/apps/windows-agent/src/download.ts)).
- Helper: 30 s for ordinary calls. An upload stops after 2 minutes of silence, or 5 minutes without confirmation after the last byte ([guide](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md)).
- Server: 15 s for the email and storage-delete calls. Bridge: 30 s for pairing and the picture check.

**Proof so far:** [live proof, December 27, 2026](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8124009283), [real file server upload](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8071778498), [Helper self-updates](https://github.com/u2giants/popdam3/actions/runs/51822030409), [bridge](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8099519482). On December 27 at 10:34 AM EST the live versions were Windows 0.17.7.281 and bridge 1.17.26; both contain the work.

**Not proven:** the items in section 6.

## 4. What did not work

- **The first version of the timeout message could have failed good renders.** When a "render finished" report got no answer, the agent next reported the same render as failed, and the server did not recognise the new wording. Fixed in #2514 before the Windows release ([explanation](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8071985817)). If you change the text "did not answer within", change `quotesFailedCompletion` in [agent-api](https://github.com/u2giants/popdam3/blob/main/supabase/functions/agent-api/index.ts) first, and release the server first.
- **Helper 1.4.32 was not kept before 1.4.33 was published.** It cannot be recovered. Copy the current Helper release to its own release before each new one, as the [Helper guide](https://github.com/u2giants/popdam3/blob/main/docs/POPDAM_HELPER.md) says. 1.4.33 is already kept.
- **Cutting an upload did not reach our own 2-minute limit** on the real file server: the server closed the silent connection after 60 s. That is a correct failure, so do not wait for exactly 2 minutes in a live test.
- **The automatic fixer failed twice on [#2556](https://github.com/u2giants/popdam3/issues/2556)** ([#2578](https://github.com/u2giants/popdam3/pull/2578), [#2605](https://github.com/u2giants/popdam3/pull/2605)): both of its pull requests sat idle and were closed.

## 5. Root causes and key findings

- The slowest successful agent call was 14.3 s in the night after the release, so 30 s is safe for ordinary calls. The measured table behind the longer limits is [here](https://github.com/u2giants/popdam3/issues/2187#issuecomment-8071360827).
- Errors 500 between 6:19 and 6:32 PM EST, December 26, 2026 (235 calls) came from the shared database refusing lookups, not from this work. Leave them out when judging.
- The Windows agent installs an update only when no render is active ([updater.ts](https://github.com/u2giants/popdam3/blob/main/apps/windows-agent/src/updater.ts)), so a release does not cut a render off.
- Merging anything under `packages/agent-common` publishes a new Windows agent, which installs itself, **and** rebuilds the bridge image under its current version number.
- **TIFF jobs have no reservation time.** If the answer to a TIFF claim is lost, the job stays in `processing` for ever. This was so before #2187. See step 5.

## 6. Exact next steps

**1. One full working day of check-ins** (Monday, December 28, 2026, checked after 6:00 PM EST, or any later working day). Read-only, on the production Supabase project.

- Database: `select agent_type, last_heartbeat, metadata->'version_info'->>'version' from agent_registrations where last_heartbeat > now() - interval '1 day';` Expect the bridge and the Windows agent, both seen within the last 2 minutes.
- Database: `select status, count(*) from render_queue where completed_at > '2026-12-28 00:00-05' or status in ('pending','claimed') group by 1;` and the same on `style_guide_render_queue`. For any `failed` row, read `error_message`; "did not answer within" there means a limit did harm.
- Function logs (at most 24 hours per query): `select toStartOfHour(timestamp) h, toInt32(log_attributes['response.status_code']) status, count(*) n, max(toFloat64OrZero(log_attributes['execution_time_ms'])) max_ms from logs where source='function_edge_logs' and event_message like '%agent-api%' group by h, status order by h`
- You'll know it worked when: every hour of the day has calls with status 200, the slowest is well below 30,000 ms, no render failed on a time limit, and the figures are posted on #2187.

**2. Fix the two tests in [#2556](https://github.com/u2giants/popdam3/issues/2556).** Tests only; the live agents are not affected.

- In [agent-api-transport.test.ts](https://github.com/u2giants/popdam3/blob/main/packages/agent-common/src/agent-api-transport.test.ts), test "a server that goes quiet…": hold one ordinary timer open until the assertions finish, so Node cannot exit early. Edit this source, never the copies in the agents.
- In [api-client.vitest.ts](https://github.com/u2giants/popdam3/blob/main/apps/windows-agent/src/api-client.vitest.ts), test "a silent check-in…": it calls the check-in twice by hand. Add a case showing that the next *scheduled* check-in runs after one timed out.
- The merge publishes a Windows agent and rebuilds the bridge image, so take a turn on [#2053](https://github.com/u2giants/popdam3/issues/2053) (closed, but still used for this), or add it to an agent release that is planned anyway.
- You'll know it worked when: `npx vitest run --project agents` and CI pass, the change is merged, both agents check in, and #2556 is closed.

**3. Upload through an installed Helper with a network cut.** Blocked until [#2528](https://github.com/u2giants/popdam3/issues/2528) is live: the Helper's fallback upload cannot finish a check-in yet. Another chat holds it in [#2575](https://github.com/u2giants/popdam3/pull/2575); do not edit that work.

- Once a Helper with #2528 is released: on a Windows PC with the installed Helper and a test file nobody else uses, make the direct write to the folder unavailable (so the fallback is used), check in a file of several hundred MB, disconnect the network halfway for 3 minutes, then reconnect.
- You'll know it worked when: the Helper reports the interruption and tries again by itself, the file on the file server has the same SHA-256 as the local one, only one copy exists, and versions and times are on #2187.

**4. Mac Helper: not before January 15, 2027.** Then, on a Mac with Helper 1.4.33 or newer: check that it updated itself with sign-in and settings kept, and repeat step 3.

- You'll know it worked when: the version, the times and the same SHA-256 check are on #2187.

**5. TIFF jobs without a reservation time.** Search the open issues first; if none covers it, open one. It needs a database structure change, which starts in https://github.com/popcre/shared-db, never here.

- You'll know it worked when: an issue describes it, linked from #2187. The repair is not part of #2187.

**6. Close #2187** when steps 1 to 4 are proven: tick "live proof", update the STATUS table in the issue and in the plan together, and delete this file in the same pull request.

**Accepted as not proven live:** the bridge's picture check (a full run takes about 5.5 hours and overlaps scans) and its pairing limit (pairing again would replace the live key). The picture check ran on a PC with the same source, and a test covers the pairing limit. No action is needed.

## 7. Constraints and gotchas

- Every release takes a turn on [#2053](https://github.com/u2giants/popdam3/issues/2053): read the newest posts, post before merging with the version to go back to, and post again when it is live and checked. Server functions: one merge at a time.
- Never interrupt a render job. Never change the bridge agent's self-updater. Paid calls stay at one attempt; never raise the number of retries.
- Branch and pull request only; never push to `main`. Never edit `shared-db/` or add a migration here.
- The repository is public: no secrets, staff names, licensed names, SKUs or file-server paths.

## 8. Access and environment

- GitHub: the signed-in `gh`. Sign posts with `$AI_GH_SIGNATURE`.
- Database and function logs: the Supabase connector (production, read-only).
- File server test account: 1Password vault `vibe_coding`. Never print its values.
- No branch to resume; start fresh from `main`.

## 9. Open questions and risks

- A limit that is too short would fail work that succeeds today. The figures so far show no sign of it. Repair: raise the number in the file named in section 3 and release that program.
- What caused the 160-second silence on December 25, 2026, 11:19 AM EST is unknown. The limits now bound it.
- December 26, 2026: decided not to ask for the 5.5-hour live picture check, because the same source was tested on a PC with 128 library pictures.
