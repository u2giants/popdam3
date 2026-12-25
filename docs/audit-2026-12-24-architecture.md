---
summary: PopDAM architecture review, December 24, 2026. Structure, strengths, eight ranked design risks, each linked to its plan
kind: proof
status: current
read-when: Prioritizing structural work, or checking whether a design weakness is already known
---

# PopDAM architecture review, December 24, 2026

**Verdict: the overall design is sound and fits the business. The weak points are the places where programs hand work or rules to each other.** No rewrite is needed. One problem is serious: a long background job can block all others, and a waiting job can be abandoned.

Each finding has its own GitHub issue holding a complete fix plan, with a copy in `docs/plans/`. Nothing has been fixed yet.

The review covers `main` at `39dda186c`. Two other reviews were made the same day: [security](audit-2026-12-24-security.md) and [maintainability](audit-2026-12-24-maintainability.md). Their findings are not repeated here.

## 1. The architecture in brief

| Part | Job | Size of code |
|---|---|---|
| Website (`src/`) | One React site shown as PopDAM or PopSG, depending on the address | 82,000 lines |
| Server functions (`supabase/functions/`) | Sign-in checks, short requests, and everything the agents ask for | 34,000 |
| Worker (`apps/worker/`) | All long jobs: AI tagging, Style Group rebuilds, order-data matching | 34,000 |
| Agents (`apps/bridge-agent/`, `apps/windows-agent/`) | Read files on the office file server, make thumbnails, and send results out | 21,000 |
| Desktop helper (`apps/popdam-helper/`) | Check files out and in on staff computers | 7,000 |
| Embedding services | Picture and text search data | small |
| Shared database | Files, Style Groups, tags, settings, job lists; its structure belongs to `popcre/shared-db` | separate |

Everything meets in the database. The website and worker read and write it, the server functions guard it, and the agents reach it only through the server functions. Agents make outgoing calls only.

## 2. Assessment by area

| Area | Judgment |
|---|---|
| Structure and layering | Good. Each program has a clear job. Long work is kept out of the short-lived server functions. |
| Separation of concerns | Mixed. Good between programs, weak inside a few very large files ([2057](https://github.com/u2giants/popdam3/issues/2057), [2058](https://github.com/u2giants/popdam3/issues/2058), [2060](https://github.com/u2giants/popdam3/issues/2060)). |
| Coupling and cohesion | Mixed. The settings table is also used as a job list and as a mailbox for the agents. |
| Dependency direction | Mostly right. In the website, only two shared files import from a screen. The website also uses rule files that live in the server folder. |
| Scalability | One real limit: the worker runs one job at a time, in one process. |
| Missing abstractions | Three: a job definition, a request list for agents, and a written message contract. |
| Over-engineering | Little. One unused start-up mode in both agents. |
| Fit with the business | Strong. Files, Style Groups, Licensors, Properties and orders mean in code what they mean in the company. |

## 3. Strengths

- Agents only call out, so the office file server is not opened to the internet by them.
- Paid work sent to AI providers is well protected against being sent twice.
- Thumbnail work is handed out safely: each job is locked, leased and retried a limited number of times. It is the pattern to copy.
- One Style Group per SKU matches how the company thinks, and groups keep their identity between rebuilds.
- One code base serves two libraries with few special cases: 14 checks in 5 files.
- Licensor, Property, character and order facts are read from shared records and not kept as private copies.
- Decisions and incidents are written down, with reasons.

## 4. Risks, highest priority first

### 1. Only one background job runs at a time, and a waiting job can be given up

**High.** [Issue 2104](https://github.com/u2giants/popdam3/issues/2104), [plan](plans/issue-2104-parallel-jobs.md)

**Where:** `apps/worker/src/operation-loop.ts:397`, `:449`, `:900`, `:1074-1086`

**Problem:** The guide says unrelated jobs may run together. They never do. A job keeps the worker for up to 50 batches, and a job not saved for 10 minutes is called dead even if it was only waiting. In a simulation of the real code with 20-second batches, the waiting job never ran in 8.3 simulated hours and was then given up for good.

**Improvement:** First, take turns by time and stop counting waiting as failure. Then run two unrelated jobs side by side in the one worker.

### 2. Each background job is described in about nine places, and one button leads nowhere

**Medium.** [Issue 2105](https://github.com/u2giants/popdam3/issues/2105), [plan](plans/issue-2105-job-definitions.md)

**Where:** `operation-policy.js`, `operation-constants.ts`, `diagnostics/types.ts`, and `dispatch` in `operation-loop.ts:626`

**Problem:** "Backfill SKU Names" in Settings starts a job the worker does not know. Running the worker's own code gives "Unknown operation". No test looks for this.

**Improvement:** Repair the button, then keep one definition per job, with a test that every job has a handler.

### 3. The website is not republished when most shared rules change

**Medium.** [Issue 2106](https://github.com/u2giants/popdam3/issues/2106), [plan](plans/issue-2106-site-republish.md)

**Where:** `.github/workflows/publish-frontend.yml`

**Problem:** The website contains 12 rule files from the server folder. For 11 of them, a change updates the server and not the website. It happened six times since October 1, 2026. No wrong screen was found.

**Improvement:** Add the missing files to the publishing list, with a test that keeps the list right. This is the quickest fix here.

### 4. Agents get their work through one-place mailboxes in the settings table

**Medium.** [Issue 2107](https://github.com/u2giants/popdam3/issues/2107), [plan](plans/issue-2107-agent-requests.md)

**Where:** `supabase/functions/agent-api/index.ts:546-845`, `:3126`, `:3274`; `admin-api/index.ts:1355-1430`

**Problem:** Fifteen kinds of request each have their own hand-written slot. A second request can replace a waiting one, and at least three kinds are not recovered if the agent stops.

**Improvement:** One request list in the shared database, using the thumbnail queue's pattern, moved one kind at a time.

### 5. The messages between server and agents have no reliable description

**Medium.** [Issue 2108](https://github.com/u2giants/popdam3/issues/2108), [plan](plans/issue-2108-agent-contract.md)

**Where:** `docs/API_CONTRACTS.md`; both agents' `api-client.ts`

**Problem:** The guide calls itself the only source and requires a checking tool that is not used anywhere. 53 of the 64 messages are missing from it. Each agent keeps its own copy of the formats.

**Improvement:** One contract file used by the server and both agents, with tests that old agents still work.

### 6. The description of the database is generated and never used

**Medium.** [Issue 2109](https://github.com/u2giants/popdam3/issues/2109), [plan](plans/issue-2109-typed-database.md)

**Where:** `src/integrations/supabase/types.ts`; every `createClient` call

**Problem:** About 960 database calls are not checked against the real database. A renamed column is found only when something fails.

**Improvement:** Switch it on for the website first, where a trial gave only 2 errors, then the worker (125), then the server functions.

### 7. Several guides describe an older system

**Low.** [Issue 2110](https://github.com/u2giants/popdam3/issues/2110), [plan](plans/issue-2110-stale-design-docs.md)

**Where:** `docs/STYLE_GROUPS.md`, `docs/idiosyncrasies.md`, `docs/architecture.md`, `docs/ONBOARDING.md`; `StyleGroupsSection.tsx`

**Problem:** One guide says Style Groups are deleted and rebuilt every night. They have been kept since October 2, 2026. Three server functions that no longer exist in the code are still listed. The rebuild screen shows its steps in the old order.

**Improvement:** Correct each statement against the code.

### 8. Unused start-up mode in both agents, and a dead screen

**Low.** [Issue 2111](https://github.com/u2giants/popdam3/issues/2111), [plan](plans/issue-2111-retire-unused-agent-mode.md)

**Where:** both `tenant-supervisor.ts` files; `src/components/settings/PopSGAgentTab.tsx`

**Problem:** PopSG stopped having its own database in April 2026. The agent mode and the "PopSG Connection" screen made for it remain, and the screen's button always fails.

**Improvement:** Remove the screen now. Remove the mode after checking that no machine uses it.

## 5. Recommended order

1. **First:** 2104 steps 1 to 3 (fair turns), 2106 (publishing list), and 2105 step 1 (the button).
2. **Next:** 2104 steps 4 and 5, and the rest of 2105, once [2058](https://github.com/u2giants/popdam3/issues/2058) has divided the worker's loop. Also the website part of 2109.
3. **Then:** 2107 after [2053](https://github.com/u2giants/popdam3/issues/2053), and 2108 after [2057](https://github.com/u2giants/popdam3/issues/2057).
4. **When convenient:** 2110 and 2111.

## 6. Looked at and not filed

- Very large files, copied rules, dropped database errors and the agents' status record are real, and already have issues 2053 to 2062.
- Database slowness is [issue 804](https://github.com/u2giants/popdam3/issues/804). Running more jobs at once adds load, so plan 2104 measures it.
- All background jobs share one saved record. Look at it again after 2104; no fault was found.
- The worker's health check always answers "healthy". A separate heartbeat already watches it.
- More copies of the worker were rejected: receipts for paid work are kept in its memory.

## 7. How it was checked

- The turn-taking fault: the real scheduling function was run with a simulated clock and two jobs.
- The dead button: the worker's own job switch was run with that job's name.
- The website's shared files: the website's file list was built from its starting file.
- The database description: switched on in a private copy for the website and worker, then removed.
- The unused agent mode: running processes were read on the main file server.
- Everything else was found by reading and text search, so counts of calls and messages are close and not exact.

## 8. Not checked

- No production data or logs were read. How often jobs were wrongly given up is unknown.
- The Windows agent's machine and the second file server were not checked for the unused mode.
- The full test suites were not run.
- Whether the three removed server functions are still deployed.
- `shared-db/` was left out: it is a copy owned by another repository.
