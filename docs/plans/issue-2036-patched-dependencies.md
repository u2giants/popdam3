---
summary: Issue 2036 plan, medium severity security finding. Upgrade packages with published security flaws. Read its STATUS first.
kind: plan
status: done
read-when: Implementing issue 2036, or changing the code its section 5 names
---

# Plan: Upgrade packages with published security flaws (u2giants/popdam3#2036)

Issue: https://github.com/u2giants/popdam3/issues/2036

Handoff: [HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md](../../HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md)

Audit report: [docs/audit-2026-12-24-security.md](../audit-2026-12-24-security.md)

Severity: **Medium**. Several flaws are rated high by their authors. The most important sits in the image library that opens design files arriving on the file server.

Written December 24, 2026 by Claude from the December 24 security audit. Plan only; nothing has been changed. Code references are to `origin/main` at `1196c7b2`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Recheck the list | ✅ done | helper-ok | December 24, 2026: totals unchanged; new advisories listed under "Recheck" |
| 2 | Upgrade sharp in the bridge and Windows agents | ✅ done | lead-only | Windows agent: u2giants/popdam3#2319, live since December 25, 2026, 12:32 AM EST. Bridge: u2giants/popdam3#2303, live as 1.17.24 since December 26, 2026, 6:22 PM EST |
| 3 | Upgrade undici in the worker | ✅ done | helper-ok | u2giants/popdam3#2307, live December 25, 2026, 12:12 AM EST; the next PopSG run tagged files through Meta |
| 4 | Refresh ws, form-data and fast-xml-parser | ✅ done | helper-ok | Worker u2giants/popdam3#2315 and Windows agent u2giants/popdam3#2320 are live. Bridge: the commits of u2giants/popdam3#2560 shipped in u2giants/popdam3#2321, live as 1.17.23 since December 26, 2026, 12:46 PM EST |
| 5 | Move the website to React Router 7 | ✅ done | lead-only | u2giants/popdam3#2308, live December 25, 2026, 12:20 AM EST; checks in `docs/verification/issue-2036/`. Return to the right page after sign-in: covered by the walk with made-up sign-in answers, not seen with a real sign-in |
| 6 | Upgrade the build and test tools | ✅ done | helper-ok | u2giants/popdam3#2323, live on the website and Windows agent 0.17.7.272 since December 25, 2026, 2:13 AM EST |
| 7 | Prove it live | ✅ done | lead-only | All four programs run the merged versions and `npm audit` reports nothing for them. [Proof on the issue](https://github.com/u2giants/popdam3/issues/2036#issuecomment-8059477131) |

### Recheck (December 24, 2026)

`npm audit` on `origin/main` at `7c228726` gives the same totals as section 5. What section 5 does not say:

- The website already runs Vite 7, so Vite needs only a patch there.
- New high advisories: `source-map-js` (GHSA-68fv-2mgg-jv7q, Windows agent) and `parse5` (GHSA-wp8c-jm64-5g84, website). Both are reached only through build and test tools.
- `sharp` 0.35 refuses pictures with more than five colour channels unless `limitInputChannels` says otherwise. The Windows agent compresses TIFFs with spot colours, so that code must set it.
- The bridge image is built with `npm install` and no lockfile. The versions in `package.json` decide what it contains, not the lockfile.
- Release turns are agreed on #2053. Each application gets its own pull requests, because each is released separately.

### What the bridge comparison showed (December 26, 2026)

- The bridge made the same five pictures with 0.33.4 and with 0.35.6, through "Find Sibling Files". The CMYK JPEG and both PDFs are byte for byte the same. The two PNGs have the same size and no visible difference: 0.35.6 rounds a shrunken PNG less than one brightness step darker.
- The Windows agent makes all library thumbnails today. The bridge uses the picture library for sibling files, the PDF text step and as its own fallback.

### Exceptions

- None is left in the website: `unzipper` (through `exceljs`) and `postcss-selector-parser` (through `@tailwindcss/typography`) take their fixed versions from `overrides` in the root `package.json`, because the packages that use them ask for older ones. The built website is byte for byte the same with and without them.
- The desktop helper (`apps/popdam-helper`): its Electron, Vite and packaging findings are handled in their own job (u2giants/popdam3#2330), not here.

## 1. The goal

The programs that open design files, call AI providers and serve the website run versions without known security holes, and everything they do today still works.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app), Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy), a Railway worker (`apps/worker/`), an on-site bridge agent in a container on the NAS (`apps/bridge-agent/`), Windows render agents (`apps/windows-agent/`), a desktop helper (`apps/popdam-helper/`) and an embedding service (`apps/text-embed/`). Repository: `u2giants/popdam3`, default branch `main`, which deploys through GitHub Actions.

## 3. What triggered this work

On December 24, 2026 the owner asked for a full security audit of this repository, with a plan filed for each finding. `npm audit` was run against each lockfile and the affected code was located. No exploit was attempted and no upgrade was tested. Related: https://github.com/u2giants/popdam3/issues/861.

## 4. Scope

**In:**

- The packages in the table in section 5, in the root project and the apps under `apps/`.

**NOT in this plan:**

- Upgrades with no security reason.
- The desktop helper's missing lockfile, which has its own audit issue.
- Python packages, which were not audited.

## 5. Current state of the code

- Findings by package, with the first version that has every listed fix (each confirmed to exist on npm on December 24, 2026):

  | Package | Now | Move to | Where it matters |
  |---|---|---|---|
  | `sharp` | bridge `0.33.4`, windows `^0.33.0` | 0.35.5 or later | opens design files (GHSA-f88m-g3jw-g9cj, GHSA-rgj7-g3m4-5g8c, GHSA-wq5f-xc86-pv6w) |
  | `undici` | worker `6.29.0` | 6.29.1 | outgoing calls, certificate checks (GHSA-2m5v-pch6-74hx, GHSA-xjj6-f33q-929c, GHSA-qrxm-fqhp-jwvm, GHSA-4qv8-2p9j-2685, GHSA-9fm3-97px-rjf6) |
  | `react-router-dom` | root `^6.30.1` | 7.18.3 (major) | website navigation (GHSA-wrjc-x8rr-h8h6, GHSA-337j-9hxr-rhxg, GHSA-7m2v-44vx-v55w, GHSA-x8j4-g9rr-8j87) |
  | `ws` | bridge `^8.18.0` | 8.23.0 | live connection (GHSA-37g9-w4hg-h9qr) |
  | `form-data` | through `@anthropic-ai/sdk` `^0.30.0` in bridge and windows | 4.0.6 | uploads (GHSA-hmw2-7cc7-3qxx) |
  | `fast-xml-parser` | transitive | 5.12.1 | XML replies (GHSA-474x-hrwr-fgx4, GHSA-7cfw-w2rf-f3jc) |
  | `vite` | root and helper `^5.4.6` | 7.3.8 | development server only (GHSA-p4f5-76q4-ffq7) |
  | `vitest`, `tinypool`, `cross-spawn` | root and apps | 4.1.11, 2.1.2, 7.1.1 | tests and builds only (GHSA-82fw-gwwq-j7x9, GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr, GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f) |
- Audit totals, counting repeats through dependencies: root 33, bridge 30, windows 33, worker 23.
- `undici` is used at `apps/worker/src/meta-connection.ts:2,7` and in `meta-model-api.ts`. Root `package.json:87` already has an `overrides` block.
- The website uses `BrowserRouter` in `src/App.tsx:51` with two v7 flags already on.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Versions are pinned or locked and nothing in the repository raises an update when a flaw is published: `.github/dependabot.yml` covers workflow actions only. `sharp` matters most, because its input is any file placed on the share and the bridge container has wide powers (see the container audit issue). Development-only packages carry frightening ratings but do not ship to users.

Whether each flaw can be triggered here was judged from where the package is used, not by testing.

## 7. Approaches considered and rejected

- `npm audit fix --force`: it changes major versions without review.
- One pull request for everything: a failure could not be traced to a package.
- Ignoring development-only packages: they run on build machines that hold deployment credentials.

## 8. Design decisions

**Locked (December 24, 2026, by this audit unless a source is named):**

- One pull request per group, in the order of the steps.
- Fix a dependency-of-a-dependency by updating its parent first, and use `overrides` only when the parent has no fixed release.

**Open, for the implementer to decide:**

- Whether `@anthropic-ai/sdk` should move to the `^1` line the worker already uses, or only refresh `form-data` in the lockfile. Prefer the lockfile refresh.

## 9. The plan

### Step 1. Recheck the list

- **Where:** each lockfile
- **Change:** Run `npm audit --json` in the root and each app, compare with section 5, and note newer advisories or fixed versions.
- **Behavior when done:** The work uses today's facts.
- **Depends on:** nothing
- **You'll know it worked when:** an updated table is on this issue
- **Who:** `helper-ok` — it is a fixed command and comparison
- **Stop and ask the lead if:** an advisory rated high or critical appears that section 5 does not list

### Step 2. Upgrade sharp in the bridge and Windows agents

- **Where:** `apps/bridge-agent/package.json`, `apps/windows-agent/package.json` and lockfiles
- **Change:** Move both to the same fixed version, checking its `engines` field and that the Windows package still bundles its native files. Compare output before and after on a fixed set of non-licensed sample files: size, transparency, colour and first-page choice.
- **Behavior when done:** Thumbnails look the same.
- **Depends on:** step 1
- **You'll know it worked when:** both test suites pass, and the sample comparison shows no visible difference
- **Who:** `lead-only` — a wrong picture would pass the automated tests

### Step 3. Upgrade undici in the worker

- **Where:** `apps/worker/package.json` and lockfile
- **Change:** Move `undici` to 6.29.1.
- **Behavior when done:** AI provider calls work and certificate checks apply.
- **Depends on:** step 1
- **You'll know it worked when:** `npm test --prefix apps/worker` passes and one real Meta catalog call succeeds after deployment
- **Who:** `helper-ok` — one patch version with a clear test
- **Stop and ask the lead if:** any code change is needed

### Step 4. Refresh ws, form-data and fast-xml-parser

- **Where:** the lockfiles that contain them
- **Change:** Update within the current ranges, using `overrides` only if a parent blocks it.
- **Behavior when done:** No visible change.
- **Depends on:** step 1
- **You'll know it worked when:** `npm ls` shows only fixed versions, and all app suites pass
- **Who:** `helper-ok` — lockfile-only with an exact check
- **Stop and ask the lead if:** a parent needs a major upgrade

### Step 5. Move the website to React Router 7

- **Where:** root `package.json`, `src/App.tsx`, `src/components/ProtectedRoute.tsx`
- **Change:** Follow the official v6 to v7 guide. Remove the two `future` flags, which become the default. Check sign-in return, deep links, back and forward, and both PopDAM and PopSG.
- **Behavior when done:** Every page and link behaves as before.
- **Depends on:** step 1
- **You'll know it worked when:** lint, typecheck, tests and build pass, and a browser check of the listed flows is recorded with screenshots
- **Who:** `lead-only` — navigation faults are easy to miss in tests

### Step 6. Upgrade the build and test tools

- **Where:** root and app `package.json` files
- **Change:** Move `vite`, `vitest`, `tinypool` and `cross-spawn` to the fixed versions. Leave the helper until its lockfile exists.
- **Behavior when done:** Builds and tests run as before.
- **Depends on:** steps 2 to 5
- **You'll know it worked when:** every CI job passes and the production build loads
- **Who:** `helper-ok` — the tools check themselves in CI
- **Stop and ask the lead if:** a configuration rewrite is needed

### Step 7. Prove it live

- **Where:** the website, worker, bridge and one Windows agent
- **Change:** Confirm each deployed revision, then process one new test file through the bridge and one through a Windows agent, and open the website.
- **Behavior when done:** Production runs the fixed versions.
- **Depends on:** steps 2 to 6 deployed
- **You'll know it worked when:** revisions and results are on this issue
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| External input | Hostile or awkward case | Required result | Test |
|---|---|---|---|
| Design file | damaged image | a recorded failure; the agent keeps running | `bridge reports a corrupt image and continues` |
| Design file | very large dimensions | the existing size limit applies | `bridge enforces the pixel limit after the upgrade` |
| Provider connection | server with an invalid certificate | the connection is refused | `meta dispatcher rejects an invalid certificate` |
| Return address after sign-in | points to another website | stays inside the app | `login return path stays on this site` |

## 10. Tests required

- The four tests in the table. If one already exists under another name, cite it instead of adding a copy.
- A before-and-after image comparison recorded in the pull request.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Use a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Database structure changes go through `popcre/shared-db` (load the `shared-db-change` skill, claim the exact objects on its issue first), never a migration in this repository and never an edit under `shared-db/`.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or NAS paths, and no working attack input beyond what a named test needs.
- `npm view` can fail on this machine with a cache error; read versions from the registry address instead.
- The bridge tests need `npm ci` and `npm run pretest` first.
- `sharp` ships different native files for Linux and Windows; test each on its own system.
- A new bridge image is picked up by its self-updater. Watch that it restarts on the new version.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run dev` for the web app. Edge-function tests run under Vitest with the root suite (`npm test`).
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value. Edge-function secrets are Supabase project secrets.

## 13. Definition of done, risks and open questions

**Done when:**

- [x] `npm audit` shows no high or critical flaw in shipped packages, and any exception is written here with its reason.
- [x] Tests in section 10 are added and CI is green on the pull request, which is committed, pushed and merged through the normal path.
- [x] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [x] This STATUS table and any guide the change makes stale are updated.

**Risks:** The `sharp` upgrade may change colours or fonts slightly, and the router upgrade may change navigation. Both have a manual comparison.

**Rollback:** Revert the group's pull request. For the bridge, publish the previous version again through the normal workflow.

**Open questions:** Which upgrades need code changes; none was tried.

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2036 (Upgrade packages with published security flaws).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 2, 5, 7. Hand these to your helper, in this order, once their dependencies are met: 1, 3, 4, 6.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. Versions, advisories, files and order are listed.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
