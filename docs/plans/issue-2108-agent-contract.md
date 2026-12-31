---
summary: "Issue 2108 plan, architecture review rank 5 of 8. Write the messages between server and agents once, and check both sides. Read its STATUS first."
kind: plan
status: open
read-when: Implementing issue 2108, or changing the code its section 5 names
---

# Plan: Write the messages between server and agents once, and check both sides (issue 2108)

Issue: https://github.com/u2giants/popdam3/issues/2108

Handoff: [HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md](../../HANDOFF.d/2026-12-24T2002Z-916-alien-claude-architecture-plans.md) · Review report: [audit-2026-12-24-architecture.md](../audit-2026-12-24-architecture.md)

Impact rank: **5 of 8** in the architecture review. Severity: **Medium**. The guide that calls itself the only source for these messages covers about 14 of 64. Each program keeps its own hand-written version, so a change can break an agent with no warning.

Written December 24, 2026 by Claude from the December 24, 2026 architecture review. The STATUS table says what is done. Code references are to `main` at `39dda186c`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | List every message as it is | ✅ done | helper-ok | [#2465](https://github.com/u2giants/popdam3/pull/2465): `_shared/agent-contract.ts` holds all 69 messages; its test asks the real router and was seen to fail for a missing one |
| 2 | Correct the guide | ✅ done | lead-only | [#2465](https://github.com/u2giants/popdam3/pull/2465): the table in `docs/API_CONTRACTS.md` is made from that file; the same test was seen to fail for a missing row |
<<<<<<< HEAD
| 3 | Use the types on the server | 🔄 in progress | lead-only | One pull request per feature: TIFF first, then #2815 and #2818 to #2822. Each feature has good and bad messages in `agent-feature-messages.test.ts`. Left: the reply of `claim-hygiene-scan`, in `agent-api/index.ts` until issue 2057 closes |
| 4 | Use the types in the agents | 🔄 in progress | helper-ok | [#2823](https://github.com/u2giants/popdam3/pull/2823): both agents are built from a generated copy of the description, and every call is checked against it. Open until both released versions check in |
=======
| 3 | Use the types on the server | 🔄 in progress | lead-only | One pull request per feature: TIFF first, then #2815 and #2818 to #2822. Each feature has good and bad messages in `agent-feature-messages.test.ts`. Open until the last of them is live |
| 4 | Use the types in the agents | ⬜ open | helper-ok | none yet |
>>>>>>> claude/2108-heartbeat
| 5 | Test old agents against the new server | ✅ done | lead-only | `_shared/installed-agents.test.ts` sends the messages of the installed agents (now bridge 1.17.26 and Windows 0.17.7.282) to the real router; breaking the server in 30 ways, one at a time and `config` first, each made a named test fail |
| 6 | Remove messages nobody sends | ✅ done | lead-only | All 13 removed: nine in [#2533](https://github.com/u2giants/popdam3/pull/2533) after the [first search](https://github.com/u2giants/popdam3/issues/2108#issuecomment-8070414851), the last four after the [log and source search of December 31, 2026](https://github.com/u2giants/popdam3/issues/2108#issuecomment-8257715016) |
| 7 | Prove it live | ⬜ open | lead-only | none yet |

- [ ] live proof

## 1. The goal

When someone changes a message between the server and the agents, a test says at once which program would break. Agents already installed keep working after every server change.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); Windows render agents (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for an architecture review of this repository, with a plan filed for each finding. The review compared the contract guide with the messages the server handles and the messages each agent sends. It was done by reading and text search. No live message failure was looked for.

## 4. Scope

**In:**

- The messages in `supabase/functions/agent-api/` and the two agents' `api-client.ts`.
- `docs/API_CONTRACTS.md` and the two validation statements in `docs/PROJECT_BIBLE.md`.

**NOT in this plan:**

- Messages between the browser and `admin-api`, and those of the desktop helper.
- Moving server code between files: [issue 2057](https://github.com/u2giants/popdam3/issues/2057).
- How requests are stored: [issue 2107](https://github.com/u2giants/popdam3/issues/2107).
- Changing what any message means.

## 5. Current state of the code

- `agent-api/index.ts` handles 64 actions in one `switch` (from about `:5085`), and `register` before it (`:5077`).
- `docs/API_CONTRACTS.md:9` says: "This file is the single source of truth for request/response shapes. All endpoints must have Zod validation that matches this." `docs/PROJECT_BIBLE.md:96` and `:102` say the same. No program in the repository imports Zod.
- The guide has sections for 14 agent messages. 53 of the 64 handled actions are not named in it. Three it describes (`bootstrap`, `pairing-codes`, `register`) are not in that `switch`.
- The server checks fields with small helpers in `_shared/validators.ts` (`requireString`, `requireNumber`, `requireCanonicalRelativePath` and others).
- The bridge agent (`apps/bridge-agent/src/api-client.ts`, 642 lines) and the Windows agent (`apps/windows-agent/src/api-client.ts`, 549 lines) each write the reply types by hand. `BackfillAsset`, `BackfillResult`, `DirEntry`, `CompatAuditAsset` and `CompatAuditPreviewFlagged` are in both and are the same today. The check-in reply is described separately in each (`HeartbeatResponse:113`, `WindowsHeartbeatResponse:49`) and forced into shape without a check.
- The server's check-in reply has fields the agents' types lack, for example `allowed_subfolders`, `model_pool` and `nas_file_activity`.
- A text search found no agent that sends `claim`, `complete`, `get-config`, `get-scan-roots`, `ingestion-progress`, `move-asset`, `reset-stale`, `set-scan-roots` or `trigger-scan` to the agent service.
- Shared agent code lives in `packages/agent-common/src` and is copied into each agent by `sync.mjs`. Server functions can only use files under `supabase/functions/`.
- This section describes the code before step 1.

## 6. Findings and root cause

The guide asks for a tool nobody adopted, so it could not be followed and stopped being updated. New messages were then described only where they were used.

The agents update on their own schedule. A new server therefore always meets older agents. Today nothing tests that, except where one message was given its own test.

An AI session that builds from this guide would work from a wrong list. That makes the wrong guide worse than a missing one.

## 7. Approaches considered and rejected

- Adding Zod to every program, as the guide says: it adds a package to both agents and the installers, for checks the server can do with the helpers it already has.
- Writing the contract as OpenAPI and generating code: a new tool chain for two callers that we own.
- Only updating the guide by hand: it is how the guide became wrong.
- Checking replies strictly inside the agents: an agent that rejects an unknown new field would stop working after a server update.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- One TypeScript file describes each message: its name, who may send it, its request and its reply. Suggested: `supabase/functions/_shared/agent-contract.ts`.
- The agents get an exact generated copy through `packages/agent-common`, in the way [issue 2061](https://github.com/u2giants/popdam3/issues/2061) sets for shared rules.
- The server checks requests with the helpers in `validators.ts`. No new package goes into an agent.
- Agents ignore fields they do not know. A server change may add fields. It may not remove or rename one while an installed agent uses it.
- `docs/API_CONTRACTS.md` lists what the file contains and is compared with it by a test.
- New checks are advisory (owner ruling, October 30, 2026).

**Open, for the implementer to decide:**

- Whether the list in the guide is generated from the file, or written by hand and compared. Suggested: generated table, hand-written notes around it.

## 9. The plan

Start after issue 2057, or take turns with it on `agent-api/index.ts`. Steps 1 and 2 touch no running code and can go first. Re-read the later steps before starting each one.

### Step 1. List every message as it is

- **Where:** new `supabase/functions/_shared/agent-contract.ts`
- **Change:** For each of the 64 actions and `register`, write the request and reply types from the handler's code and from both agents. Mark who sends it: bridge, Windows, both, or no known caller. Where the server and an agent differ, write what the server really does and list the difference in the pull request.
- **Behavior when done:** One file answers "what does this message look like".
- **Depends on:** nothing
- **You'll know it worked when:** a test finds every `case` of the `switch` in the file and nothing extra
- **Who:** `helper-ok` — each action and source is named, and no running code changes
- **Stop and ask the lead if:** a field's type cannot be told from the code

### Step 2. Correct the guide

- **Where:** `docs/API_CONTRACTS.md`, `docs/PROJECT_BIBLE.md:96` and `:102`
- **Change:** Replace the 14 sections with a table made from the file. Keep the sign-in and file-date rules. Replace the Zod sentences with what is true: the contract file, the server's checks and the tests. Remove `verify_jwt = true` for `admin-api` in `PROJECT_BIBLE.md` only if it still disagrees with `API_CONTRACTS.md` and the deployed setting.
- **Behavior when done:** The guide and the code say the same.
- **Depends on:** step 1
- **You'll know it worked when:** a test compares the table with the file
- **Who:** `lead-only` — it rewrites a rule other sessions follow

### Step 3. Use the types on the server

- **Where:** `agent-api/index.ts` and `_shared/agent-handlers/`
- **Change:** Give each handler its request and reply types. Where a handler reads a field without checking it and then uses it in a file path, a database write or a loop, add the matching helper check. Do one feature per pull request, in the order issue 2057 moves them.
- **Behavior when done:** A handler that returns a different shape fails the type check.
- **Depends on:** step 1, and issue 2055 for the type check
- **You'll know it worked when:** `deno check` passes, and tests send one good and one bad message per feature
- **Who:** `lead-only` — a check that is too strict would stop an installed agent

### Step 4. Use the types in the agents

- **Where:** both `api-client.ts` files; `packages/agent-common`
- **Change:** Replace the hand-written types with the shared copy. Keep the code that fills in missing values. Remove the forced casts.
- **Behavior when done:** Both agents build from one description.
- **Depends on:** step 3 for that feature
- **You'll know it worked when:** both agents' builds and tests pass, and no message type is declared twice
- **Who:** `helper-ok` — each type to replace is named in section 5
- **Stop and ask the lead if:** a shared type does not fit the agent's code

### Step 5. Test old agents against the new server

Done before the rest of step 3 (December 25, 2026): nothing in these tests needs the new types, and they protect the installed agents while issue 2057 moves the handlers.

- **Where:** `supabase/functions/_shared/installed-agents.test.ts`, with the saved examples in `installed-agent-examples.ts`. Add each released agent version there. Commands that wait for an agent are covered by `agent-requests.contract.test.ts`
- **Change:** For check-in, thumbnail claim and completion, file intake, crawl and update messages, save one example as sent by the oldest agent version still installed and one by the current version. Check that the server accepts both and that the reply still has every field that version reads.
- **Behavior when done:** Removing a field an installed agent needs fails a named test.
- **Depends on:** step 1
- **You'll know it worked when:** the tests pass, and removing `config` from the check-in reply makes one fail
- **Who:** `lead-only` — it needs judgment about which versions are still in use

### Step 6. Remove messages nobody sends

- **Where:** the 13 messages without a known sender. Nine left no trace and are removed: `claim`, `complete`, `reset-stale`, `move-asset`, `get-config`, `ingestion-progress`, `set-scan-roots`, `save-checkpoint` and `get-checkpoint`
- **Change:** For each, search all programs and scripts again and check the server's logs for use. The logs go back 7 days, not the 30 this plan first asked for, so the search of all programs counts for more. If there is none, remove the handler and its entry. If there is any, record the caller in the file.
- **If a caller was missed:** the server logs `refused unknown action` with the name and the agent id, never the message. Going back is one revert.
- **The other four** (`get-scan-roots`, `trigger-scan`, `bootstrap`, `notify-build`) are removed too: no log line in almost 6 days and no sender in any program, installed agent or database job. The `trigger-scan` of `admin-api` is a separate message and stays. Without a key, a removed name is refused as `missing_agent_key`; search for that as well.
- **Behavior when done:** The server has no unused doors.
- **Depends on:** step 5
- **You'll know it worked when:** the search and log result for each action is on this issue
- **Who:** `lead-only` — a caller outside this repository would break

### Step 7. Prove it live

- **Where:** Agent status page and logs
- **Change:** After each server deployment, check that both agents check in, a thumbnail finishes and a file is taken in. After an agent release, check the same.
- **Behavior when done:** Agents behave as before.
- **Depends on:** steps 3 and 4
- **You'll know it worked when:** times, agent versions and results are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

Agents call in from outside the server, so their messages are treated as untrusted.

| Input | Hostile case | Test that proves it is handled |
|---|---|---|
| Any action | a name that does not exist | `unknown action is refused` |
| Any request | a required field is missing or the wrong type | `each feature refuses a bad message with a clear reason` |
| File path fields | leaves the allowed folders, or has a leading slash | `paths are checked before use`, using `requireCanonicalRelativePath` |
| Lists | far longer than the agent ever sends | `oversized list is refused` |
| Numbers | negative, not a number, or text | `counters refuse invalid numbers` |
| Extra fields | a field the server does not know | `unknown field is ignored and not stored` |
| Old agent | sends the oldest installed format | `oldest installed agent is still accepted` |
| Wrong agent type | a bridge agent sends a Windows-only action | `action is refused for the wrong agent type`, only where the server refuses it today |

## 10. Tests required

- The tests named in steps 1, 2 and 5 and in the table above.
- `apps/bridge-agent` and `apps/windows-agent` build and test suites, and the existing `agent-api` tests.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- The bridge agent ships only with a version bump. A merge alone does not update it.
- Only one session at a time edits `agent-api/index.ts`. Issues 2053, 2054, 2055 and 2057 and four security issues use it too.
- Server files run in Deno and agents in Node, one as ES modules and one as CommonJS. The contract file must hold types and plain data only.
- File names are kept exactly as on disk, including leading spaces. Use `requireExactString` for them.
- Do not put real file names, SKUs or addresses in the saved examples.
- Use a fresh worktree, a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Declare the task class with `ai-task-gates` before editing. Load the `shared-db-change` skill before any database structure work; structure changes go through `popcre/shared-db`, never a migration in this repository and never an edit under `shared-db/`.
- Merging deploys: `supabase/functions/**` deploys the edge functions, `apps/worker/**` deploys the worker, and web changes publish the web app. The bridge agent ships only with a version bump. Merge one step at a time so a problem has one cause.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- Only checks that stop production-data damage or secret leaks may block a merge (owner ruling, October 30, 2026). Any other new check is advisory.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or file-server paths.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. The root suite also needs `npm ci --prefix apps/windows-agent`, the `packages/path-filters` build, and `npm ci` plus `npm run pretest` in `apps/bridge-agent`; copy the exact order from `.github/workflows/ci.yml`.
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value.

## 13. Definition of done, risks and open questions

**Done when:**

- [ ] Every message is described once, and both agents and the server use that description.
- [ ] A test fails when a server change would break an installed agent.
- [ ] The guide no longer asks for something the code does not do.
- [ ] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** A new check that is too strict would stop an installed agent. Step 5's examples and one-feature pull requests limit that.

**Rollback:** Revert the server pull request; it deploys at once. Agents keep their previous version until a new release is published.

**Open questions:** none. On December 25, 2026 the installed agents were bridge 1.17.21 and Windows 0.17.7.275; on December 26, bridge 1.17.25 and Windows 0.17.7.279; on December 31, bridge 1.17.26 and Windows 0.17.7.282. The list in `installed-agent-examples.ts` is kept up to date.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2108 (Write the messages between server and agents once, and check both sides).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 3, 5, 6, 7. Hand these to your helper, in this order, once their dependencies are met: 1, 4.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Section 9 also says which other issues must land first.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
