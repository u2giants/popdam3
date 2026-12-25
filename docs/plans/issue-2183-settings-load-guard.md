---
summary: "Issue 2183 plan, best-practices review rank 1 of 11. Stop Settings from overwriting saved values when they fail to load. Read its STATUS first."
kind: plan
status: done
read-when: Implementing issue 2183, or changing the code its section 5 names
---

# Plan: Stop Settings from overwriting saved values when they fail to load (issue 2183)

Issue: https://github.com/u2giants/popdam3/issues/2183

Handoff: [HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md](../../HANDOFF.d/2026-12-24T2324Z-al8960ofc-claude-best-practices-plans.md) · Review report: [audit-2026-12-24-best-practices.md](../audit-2026-12-24-best-practices.md)

Impact rank: **1 of 11** in the best-practices review. Severity: **High**. When a Settings screen cannot load its saved values it shows blanks or defaults with no warning, and the next Save writes those over the real settings.

Written December 24, 2026 by Claude from the December 24, 2026 best-practices review. Plan only; nothing has been changed. Code references are to `main` at `4af2d58d9`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Write one shared way to load settings | ✅ done | lead-only | [#2249](https://github.com/u2giants/popdam3/pull/2249): `useAdminConfig` returns loading, failed or ready; values exist only when ready. `useAdminConfig.test.tsx` |
| 2 | Use it on every screen that can overwrite | ✅ done | helper-ok | [#2249](https://github.com/u2giants/popdam3/pull/2249), [#2279](https://github.com/u2giants/popdam3/pull/2279): every section 5 screen, plus the PopSG style-guide NAS form, which this plan had missed. `settings-load-failure.test.tsx`, `SgNasForm.test.tsx` |
| 3 | Refuse to save over someone else's change | ✅ done | lead-only | [#2260](https://github.com/u2giants/popdam3/pull/2260) (service), [#2276](https://github.com/u2giants/popdam3/pull/2276) (website): `config-save-guard.test.ts` and the form tests |
| 4 | Stop treating a failed administrator check as "no" | ✅ done | lead-only | [#2243](https://github.com/u2giants/popdam3/pull/2243): `useIsAdmin.test.tsx` |
| 5 | Give every other screen a default notice | ✅ done | helper-ok | [#2277](https://github.com/u2giants/popdam3/pull/2277): one shared notice instead of one per query, so an outage does not stack them. `query-client.test.tsx` |
| 6 | Prove it live | ✅ done | lead-only | [Live proof](https://github.com/u2giants/popdam3/issues/2183#issuecomment-8055462690), December 24, 2026, 11:05 PM EST |

- [x] live proof

## 1. The goal

An administrator can never wipe out a real setting because a screen failed to load it. When something cannot be loaded, the screen says so, offers Retry, and does not allow saving.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app); Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy); a Railway worker (`apps/worker/`) for long jobs; a bridge agent in a container on the office file server (`apps/bridge-agent/`); a Windows render agent (`apps/windows-agent/`); a desktop helper (`apps/popdam-helper/`); and two Python embedding services (`apps/image-embed-worker/`, `apps/text-embed/`). Repository: `u2giants/popdam3`, branch `main`.

## 3. What triggered this work

On December 24, 2026 the owner asked for a review of this repository against current best practices, with a plan filed for each finding. The review rendered three real Settings components in a test, made only the load fail, and then pressed the button. All three sent the wrong values and showed no error. No production loss was looked for.

## 4. Scope

**In:**

- Settings screens that load with `get-config` and save with `set-config`.
- An optional "has this changed since I loaded it?" check in `set-config`.
- The administrator check `src/hooks/useIsAdmin.ts`.
- One default notice for any other screen whose first load fails.

**NOT in this plan:**

- Database reads that drop their `error` inside the request itself: [issue 2054](https://github.com/u2giants/popdam3/issues/2054). That issue makes a failed read fail. This one makes screens react to the failure.
- Shared job-start logic on the Settings job screens: [issue 2062](https://github.com/u2giants/popdam3/issues/2062).
- The Style Guide Crawl card's wording while loading: [issue 2165](https://github.com/u2giants/popdam3/issues/2165).
- Redesigning Settings, or keeping a history of old settings.

## 5. Current state of the code

- `src/components/settings/worker-management/SpacesAndFolders.tsx`, `FolderManager` (near line 295): takes only `data` and `isLoading` from `useQuery`. After a failed load `roots` is `[]`, the screen says "No folders configured", and `addFolder` saves `[...roots, containerPath]` as the whole of `SCAN_ROOTS`. `SCAN_ALLOWED_SUBFOLDERS` has the same pattern.
- Same file, the storage settings form (near line 20): falls back to built-in values and saves the whole object.
- `src/components/settings/windows-agent/AgentSetup.tsx`, `WindowsAgentSetup` (query near 96, save near 139, button near 355): the text fields start blank, and "Save NAS Settings" is always enabled.
- `src/components/settings/worker-management/ScanAndOutputSettings.tsx`: `ImageOutputSettings` and `AutoScanSettings` fall back to defaults. The Auto-scan switch saves as soon as it is touched. `DateCutoffSettings` saves only edited fields, so it is less exposed.
- `src/components/settings/worker-management/ResourceAndPolling.tsx`: `ResourceGuardSettings` and `PollingConfig` save whole objects built from defaults.
- `src/components/settings/windows-agent/RenderPolicyEditor.tsx`: saves a whole policy built from `DEFAULT_POLICY`.
- `src/components/settings/SemanticFloorCard.tsx` already does it right: it disables editing on `isError` and says why. Copy its behavior.
- `AiTaggingInstructionsSection` (`ApisTab.tsx`) and `AiSettingsGeneralTab.tsx` already refuse to save before loading, but do not explain a failure. `src/lib/ai-model-config-save.ts` has five more saves whose calling screens were not checked.
- `supabase/functions/admin-api/index.ts:202` `handleGetConfig` correctly answers 500 when the read fails. `:255` `handleSetConfig` replaces rows without checking whether they changed.
- `src/hooks/useIsAdmin.ts` turns a failed lookup into "not an administrator" and keeps that answer for 5 minutes.
- `src/App.tsx` sets `retry: 1` and has no shared handler for failed loads.
- Nothing for this plan is started.

## 6. Findings and root cause

**Reproduced in a test with the real components (load failing with a 502, saves succeeding):**

| Screen | Action | What was sent |
|---|---|---|
| Scan folders | typed one folder, pressed Add Folder | `SCAN_ROOTS` with only that folder |
| Windows Agent | pressed Save NAS Settings, nothing typed | host, share, both mount paths and user all `""`, concurrency `6` |
| Auto-scan | touched the switch | on, every 6 hours, whatever was saved before |

No error text was on screen in any of the three.

**Root cause:** `data` is `undefined` both when a value was never set and when the load failed, and the screens treat both as "use the default".

**Also found:** a text-based count shows 95 of 142 `useQuery` calls in `src/` never read `error`, `isError` or `status`. All 99 `useMutation` calls handle errors. Most of the 95 only display data, so the harm there is a misleading blank, not an overwrite.

**Partial protection:** the bridge agent ignores an empty folder list (`apps/bridge-agent/src/index.ts:670`, `:729`). It cannot tell that a list was wrongly shortened. The Windows agent ignores a blank host or share, but accepts a blank mount path (`apps/windows-agent/src/index.ts`, `applyCloudConfig`).

**How often it could happen:** in one day of production logs `admin-api` answered 500 six times and 502 three times. Which action failed was not recorded, so this shows only that calls can fail.

## 7. Approaches considered and rejected

- More retries: makes a failure rarer and leaves the overwrite in place.
- Editing all 95 loads by hand: a large change for little gain. One default notice covers them.
- Refusing in the server any save that makes a list shorter: removing a folder is a normal action.
- Throwing to an error page for every failed load: one failed card should not blank a whole Settings page.

## 8. Design decisions

**Locked (December 24, 2026, by this review unless a source is named):**

- "Failed to load" and "never set" are different states. Defaults may be shown only after a successful load that found nothing.
- Saving is impossible until the load has succeeded.
- A failed administrator check never grants access. It is retried and reported, not remembered as "no".
- The new check in `set-config` is optional, so older open tabs and scripts keep working.

**Open, for the implementer to decide:**

- The name and exact shape of the shared hook.
- Wording of the messages, in plain language.

## 9. The plan

### Step 1. Write one shared way to load settings

- **Where:** new `src/hooks/useAdminConfig.ts` and `src/components/settings/ConfigLoadError.tsx`, each with a test
- **Change:** `useAdminConfig(keys)` wraps the existing `useQuery` plus `get-config` and returns one of three states: loading, failed (with a retry function) or ready (with a `value(key)` reader and each key's `updated_at`). `ConfigLoadError` is a small card: what could not be loaded, and a Retry button. Keep the existing `["admin-config", ...]` query keys so current refreshes still work.
- **Behavior when done:** A screen cannot reach a value, or a default, without first being in the ready state.
- **Depends on:** nothing
- **You'll know it worked when:** hook tests cover loading, failed, failed then retried, ready with a value, and ready with the key never set
- **Who:** `lead-only` — it sets the rule all the screens follow

### Step 2. Use it on every screen that can overwrite

- **Where:** the components named in section 5, one file per commit
- **Change:** Replace the local query with the hook. Show `ConfigLoadError` in the failed state in place of the form. For `AgentSetup.tsx`, guard only the NAS section, not pairing. Then trace the callers of the five saves in `src/lib/ai-model-config-save.ts` and guard any that can save before loading.
- **Behavior when done:** After a failed load there is no Save button, switch or Add button to press. After a good load everything looks and works as today.
- **Depends on:** step 1
- **You'll know it worked when:** a new `settings-load-failure.test.tsx` renders each component with a failing load and proves that `set-config` is never called and the message is shown; a second case per component proves a normal save sends the same values as before
- **Who:** `helper-ok` — the files, the pattern and the test are fixed
- **Stop and ask the lead if:** a component mixes the setting with other data, or a caller of `ai-model-config-save.ts` has no clear loaded state

### Step 3. Refuse to save over someone else's change

- **Where:** `supabase/functions/admin-api/index.ts` `handleSetConfig`; `useAdminConfig`
- **Change:** Accept an optional `expected_updated_at` object, key to the time seen at load, or `null` for "was not set". Before writing, read those rows and answer 409 with a plain message if any differ. The screen passes the times it loaded and, on 409, reloads and asks the person to check and save again. Follow `saveIngestionRules` in `_shared/admin-handlers/ingestion-rules-handlers.ts`.
- **Behavior when done:** A tab left open since yesterday cannot undo today's change. Two saves in the same instant can still race; closing that needs a database function and is not worth it here.
- **Depends on:** step 1. Take your turn on `admin-api/index.ts`: the order there is issues 2033, 2032, 2035, 2041, 2040, and issue 2057 splits the file
- **You'll know it worked when:** server tests cover a match, a mismatch, a key never set, a failed read (500, nothing written) and a call without the new field
- **Who:** `lead-only` — it decides whether a production setting is written

### Step 4. Stop treating a failed administrator check as "no"

- **Where:** `src/hooks/useIsAdmin.ts` and `src/pages/SettingsPage.tsx`
- **Change:** Throw on `error` so the result is retried and never remembered. Keep `isAdmin` false meanwhile, and return an extra `isError`. On Settings, show "Could not check your access" with Retry.
- **Behavior when done:** One failed lookup no longer hides administrator screens for 5 minutes. Nobody gains access.
- **Depends on:** nothing
- **You'll know it worked when:** tests show that an error gives `isAdmin: false` and `isError: true`, and that a retry which succeeds gives `isAdmin: true`
- **Who:** `lead-only` — it touches access

### Step 5. Give every other screen a default notice

- **Where:** `src/App.tsx`, the `QueryClient`
- **Change:** Add a `QueryCache` with `onError`. Show one toast when a load fails and that query has no data yet. Use a fixed toast id per query so repeated polling does not pile up. Let a query opt out with `meta: { showsOwnError: true }`, and mark the screens that already show their own message.
- **Behavior when done:** No screen can fail to load in complete silence. A failed background refresh stays quiet, because good data is still on screen.
- **Depends on:** nothing, but merge after step 2 so Settings does not show two messages
- **You'll know it worked when:** tests cover a first-load failure (one toast), five polling failures (still one), a failed refresh with data (none) and the opt-out
- **Who:** `helper-ok` — the rule is fully described
- **Stop and ask the lead if:** a page shows several notices at once during normal use

### Step 6. Prove it live

- **Where:** https://dam.designflow.app, Settings
- **Change:** After deployment, block the `admin-api` address in the browser's developer tools, open each changed screen, and confirm the message and the missing Save button. Unblock and press Retry. Do not save anything while blocked. Then change one harmless setting, confirm it, and change it back.
- **Behavior when done:** As described in section 1.
- **Depends on:** steps 2 to 5 deployed
- **You'll know it worked when:** screenshots and the deployed commit are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| Outside input | Hostile case | Test |
|---|---|---|
| `get-config` answer | 500, 502, or an HTML page | `settings-load-failure.test.tsx`, one case per component |
| `get-config` answer | `ok: true` but the key is missing | `useAdminConfig.test.tsx`: ready, key never set, default allowed |
| `get-config` answer | value has the wrong type | `useAdminConfig.test.tsx`: treated as failed, not as the default |
| `expected_updated_at` | older than the stored time | server test: 409, nothing written |
| `expected_updated_at` | not an object, or an unknown key | server test: 400, nothing written |
| `user_roles` lookup | fails | `useIsAdmin.test.tsx`: not an administrator, and reported |

## 10. Tests required

- `useAdminConfig.test.tsx`, `settings-load-failure.test.tsx`, `useIsAdmin.test.tsx`, a `QueryCache` test, and the server cases in step 3.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- A background refresh can fail while good data is still shown. TanStack Query keeps `data` and sets `isError`. Do not hide a filled form in that case.
- `ResourceGuardSettings` copies loaded values into local state in an effect with a deliberate lint exception. Do not "fix" that exception; it would discard unsaved edits.
- `get-config` hides secret values and returns `configured: true`. Never send a masked value back.
- `get-config` answers some AI keys from the POP Admin Portal. `set-config` already refuses those keys.
- To render `AutoScanSettings` or `WindowsAgentSetup` in a test, stub `ResizeObserver`.
- Use a fresh worktree, a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Declare the task class with `ai-task-gates` before editing. Load the `shared-db-change` skill before any database structure work; structure changes go through `popcre/shared-db`, never a migration in this repository and never an edit under `shared-db/`.
- Merging deploys: `supabase/functions/**` deploys the edge functions, `apps/worker/**` the worker, `apps/windows-agent/**` and `apps/popdam-helper/**` publish new versions, and web changes publish the web app. The bridge agent ships only with a version bump. Merge one step at a time so a problem has one cause.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- Only checks that stop production-data damage or secret leaks may block a merge (owner ruling, October 30, 2026). Any other new check is advisory.
- No step may add a hold, delay or timeout longer than 30 minutes.
- Check visible changes in a browser, on desktop and mobile widths.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or file-server paths.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test`. The root suite also needs `npm ci --prefix apps/windows-agent`, the `packages/path-filters` build, and `npm ci` plus `npm run pretest` in `apps/bridge-agent`; copy the exact order from `.github/workflows/ci.yml`. Run the web app with `npm run dev` (port 8080).
- Supabase and Railway connections are available to AI sessions. Use them to read logs and settings only.
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] Every screen in section 5 refuses to save after a failed load, proved by a test per component.
- [x] A stale tab gets a clear refusal.
- [x] A failed administrator check is reported and retried.
- [x] Tests in section 10 are added and CI is green on each pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** A guard that is too strict could stop a real save. The second test case per component protects against that.

**Rollback:** Revert the pull request for that step. Steps are independent, except that steps 2 and 3 need step 1.

**Open questions:** None. No screen calls the five saves in `ai-model-config-save.ts`, so none needs a guard.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2183 (Stop Settings from overwriting saved values when they fail to load).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 3, 4, 6. Hand these to your helper, in this order, once their dependencies are met: 2, 5.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. "Depends on" lines and section 4 name the other issues involved.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps. Section 6 separates what was reproduced from what was only read.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
