---
summary: Issue 2039 plan, medium severity security finding. Separate the design-file reader from control of the file server. Read its STATUS first.
kind: plan
status: open
read-when: Implementing issue 2039, or changing the code its section 5 names
---

# Plan: Separate the design-file reader from control of the file server (u2giants/popdam3#2039)

Issue: https://github.com/u2giants/popdam3/issues/2039

Handoff: [HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md](../../HANDOFF.d/2026-12-24T1733Z-edge-dev-claude-security-audit-plans.md)

Audit report: [docs/audit-2026-12-24-security.md](../audit-2026-12-24-security.md)

Severity: **Medium**. A flaw in a file-reading library could give an attacker full control of the NAS. It needs a harmful file on the share and a working flaw, so it is a second line of defence.

Written December 24, 2026 by Claude from the December 24 security audit. Plan only; nothing has been changed. Code references are to `origin/main` at `1196c7b2`. Line numbers drift, so find the named function first.

## STATUS

A fresh session starts at the first open row.

| # | Step | State | Who | Evidence |
|---|------|-------|-----|----------|
| 1 | Write down today's update behaviour | ✅ done | lead-only | 8 tests of the unchanged code, now in `self-update.test.ts`; [PR 2638](https://github.com/u2giants/popdam3/pull/2638) |
| 2 | Build the updater | ✅ done | lead-only | [PR 2642](https://github.com/u2giants/popdam3/pull/2642); the image can be pulled without a sign-in; [real-Docker run](https://github.com/u2giants/popdam3/actions/runs/52031295378) |
| 3 | Switch the bridge to the updater | 🟨 in progress | lead-only | 1.17.26 installed December 26, 2026 ([PR 2638](https://github.com/u2giants/popdam3/pull/2638)), still updating the old way until the set-up file on the file server is changed; then 1.17.27 without a Docker client ([PR 2665](https://github.com/u2giants/popdam3/pull/2665)); then the set-up file for new installations |
| 4 | Lower the bridge's rights | 🟨 built, not checked on the design share | lead-only | Stays root, because staff files have mixed owners; keeps only CHOWN, DAC_OVERRIDE, FOWNER and FSETID. Same owner and rights in the [real-Docker run](https://github.com/u2giants/popdam3/actions/runs/52031295378) |
| 5 | Run the embedding service as an ordinary user | ✅ done | helper-ok | [PR 2644](https://github.com/u2giants/popdam3/pull/2644); [live proof](https://github.com/u2giants/popdam3/issues/2039#issuecomment-8110568382) |
| 6 | Check build downloads | ✅ done | helper-ok | Docker client and Compose come from images pinned by digest, not from downloads; [PR 2642](https://github.com/u2giants/popdam3/pull/2642). The bridge's own download goes away with 1.17.27 |
| 7 | Prove it live | ⬜ open | lead-only | none yet |

## 1. The goal

If a harmful design file ever takes over the program that makes thumbnails, it cannot take over the whole file server. Remote updates from PopDAM keep working exactly as they do now.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

## 2. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. Employees browse, search, tag, check out and check in design files; administrators manage users, imports and agents. The stack: a React/Vite web app (`src/`, https://dam.designflow.app), Supabase Deno edge functions (`supabase/functions/`) on a Postgres database shared with other POP applications (its structure is owned by `popcre/shared-db`; `shared-db/` here is a read-only copy), a Railway worker (`apps/worker/`), an on-site bridge agent in a container on the NAS (`apps/bridge-agent/`), Windows render agents (`apps/windows-agent/`), a desktop helper (`apps/popdam-helper/`) and an embedding service (`apps/text-embed/`). Repository: `u2giants/popdam3`, default branch `main`, which deploys through GitHub Actions.

## 3. What triggered this work

On December 24, 2026 the owner asked for a full security audit of this repository, with a plan filed for each finding. The audit read the container definitions and the self-update code. The NAS was not accessed. The repository records the present setup as a deliberate trade-off for a private appliance, so this plan reduces its cost without removing the feature.

## 4. Scope

**In:**

- `apps/bridge-agent/` container, its self-update path and `deploy/synology/docker-compose.yml`.
- Running the embedding service as an ordinary user.
- Checking downloads made while building the bridge image.

**NOT in this plan:**

- Rewriting the crawler or thumbnail code.
- Removing or replacing remote update.
- Changing share permissions for people.
- The shared web server configuration.

## 5. Current state of the code

- `apps/bridge-agent/Dockerfile` has no `USER`. A comment says it runs as root to reach the Docker socket for self-update.
- `deploy/synology/docker-compose.yml:37` mounts the Docker socket. The design share is read-write; style guides and the compose folder are read-only.
- The same Dockerfile downloads the Docker client 27.4.1 and compose v2.32.4 without checking a checksum.
- Self-update: `apps/bridge-agent/src/index.ts:1439-1720`. It pulls the `:stable` image, then starts a one-shot helper container that runs Compose. Quoting is safe; no command injection was found.
- The updater is delicate and took many attempts to get right: `docs/KNOWN_QUIRKS.md:303,305`, `docs/deployment.md:316`, `docs/idiosyncrasies.md:229-231`.
- `apps/text-embed/Dockerfile` has no `USER`.
- Nothing for this plan is started: no branch, commit or deployment exists.

## 6. Findings and root cause

Access to the Docker socket is equal to being root on the host. The process that holds it also opens files from the share using `sharp`, Ghostscript and others, which have had serious flaws. So a flaw in any of them reaches the whole NAS, not only this container. The two jobs, reading files and controlling containers, do not need to be in one process.

## 7. Approaches considered and rejected

- Only adding `USER`: the socket would still give root, and file ownership on the share could break.
- Removing the socket and updating by hand: it removes a working feature.
- A general socket proxy: allowing container creation, which update needs, is still enough to take the host.

## 8. Design decisions

**Locked (December 24, 2026, by this audit unless a source is named):**

- The file-reading container has no Docker socket.
- A separate small updater holds the socket, reads no design files, takes no image name or command from anyone, and does one fixed thing: update this bridge.
- The remote update button and its status messages behave as today.

**Open, for the implementer to decide:**

- How the bridge asks the updater: a request file in a shared private folder is preferred over a network port.
- Whether the bridge can run as an ordinary user; step 4 decides from evidence.

## 9. The plan

### Step 1. Write down today's update behaviour

- **Where:** `apps/bridge-agent/src/index.ts:1439-1720` and the listed guides
- **Change:** List each stage, status message, failure path and the settings Compose needs. Turn the list into tests around the existing code.
- **Behavior when done:** The new updater has a precise target.
- **Depends on:** nothing
- **You'll know it worked when:** the characterization tests pass on unchanged code
- **Who:** `lead-only` — missing one behaviour would break remote updates

### Step 2. Build the updater

- **Where:** new `apps/bridge-updater/`, its publish workflow, reusing the existing update functions
- **Change:** A small container that watches for a request, checks it against a fixed form, pulls the fixed image name, runs the same one-shot Compose step and writes status back. It mounts only the socket, the compose folder read-only and the request folder.
- **Behavior when done:** It performs the same update with no access to design files.
- **Depends on:** step 1
- **You'll know it worked when:** the step 1 tests pass against the updater on a local Docker machine, including a failed pull and a failed start
- **Who:** `lead-only` — it holds full control of the host

### Step 3. Switch the bridge to the updater

- **Where:** `apps/bridge-agent/src/index.ts`, `deploy/synology/docker-compose.yml`
- **Change:** The bridge writes a request and reports the updater's status. Remove the socket mount and the Docker client from the bridge image. During one release, the bridge uses the updater if present and otherwise the old path.
- **Behavior when done:** The button works on old and new installations.
- **Depends on:** step 2
- **You'll know it worked when:** a local end-to-end update from the old version to the new succeeds and then repeats
- **Who:** `lead-only` — it changes the only remote update path

### Step 4. Lower the bridge's rights

- **Where:** `apps/bridge-agent/Dockerfile`, compose file
- **Change:** Test as an ordinary user with the owner id the share expects. If reading, writing and moving files keep the same owner and rights, add `USER`. Either way, drop unneeded capabilities and set `no-new-privileges`.
- **Behavior when done:** Files made by the bridge look the same to staff.
- **Depends on:** step 3
- **You'll know it worked when:** a comparison of owner and rights for created and moved test files shows no difference
- **Who:** `lead-only` — wrong ownership could lock staff out of files

### Step 5. Run the embedding service as an ordinary user

- **Where:** `apps/text-embed/Dockerfile`
- **Change:** Create a user, give it read access to the model folder, and set `USER` in the final stage.
- **Behavior when done:** Search embeddings work as before.
- **Depends on:** nothing
- **You'll know it worked when:** the image test stage passes, `/health` answers, and `id -u` in the container is not 0
- **Who:** `helper-ok` — one file with an exact check
- **Stop and ask the lead if:** the model cannot be loaded without write access

### Step 6. Check build downloads

- **Where:** `apps/bridge-agent/Dockerfile`, `apps/bridge-updater/Dockerfile`
- **Change:** Download the Docker client and compose files with their published SHA-256 values and fail the build on a mismatch.
- **Behavior when done:** A changed download cannot enter the image.
- **Depends on:** step 2
- **You'll know it worked when:** the build passes, and fails when one character of the checksum is changed
- **Who:** `helper-ok` — standard edit with a clear negative test
- **Stop and ask the lead if:** the maker publishes no checksum for that version

### Step 7. Prove it live

- **Where:** the NAS, through the normal update path
- **Change:** With the previous compose file saved, install the updater and new compose file, then run one update from the PopDAM screen. Confirm the version, one crawl, one thumbnail, one check-in and that the bridge has no socket.
- **Behavior when done:** Production has the separation and the update button works.
- **Depends on:** steps 3 to 6 published
- **You'll know it worked when:** the results are on this issue with no private paths
- **Who:** `lead-only` — it is a live-proof judgment

### Adversarial cases

| External input | Hostile or awkward case | Required result | Test |
|---|---|---|---|
| Update request | names another image or extra options | ignored; only the fixed image is used | `updater ignores an image name in the request` |
| Update request | damaged or half-written | refused with a status message | `updater rejects a malformed request` |
| Update request | repeated many times | one update at a time | `updater runs one update at a time` |
| Image registry | pull fails | old bridge keeps running, failure shown | `updater keeps the old bridge when the pull fails` |
| New image | does not start | the outcome matches today's recovery | `updater handles a failed start as before` |
| Design file | takes over the bridge process | no socket and no Docker client present | `bridge image has no docker client or socket mount` |

## 10. Tests required

- The step 1 characterization tests.
- The tests in the table, in `apps/bridge-updater`, plus a check of the compose file for the last row.
- These must stay green: `npm run lint`, `npm run typecheck`, `npm test`, and the suites CI runs for any app touched.

## 11. Constraints, standing rules and gotchas

- Use a feature branch and a pull request; never push to `main`. Required checks and the normal merge path control deployment (`AGENTS.md`, Deployment). AI review is advice only and is never waited on.
- Database structure changes go through `popcre/shared-db` (load the `shared-db-change` skill, claim the exact objects on its issue first), never a migration in this repository and never an edit under `shared-db/`.
- Production is read-only except through the normal deployment. No silent failures, no hard-coded values, no workaround that removes a working feature.
- No step may add a hold, delay or timeout longer than 30 minutes.
- This repository is public. Issues, commits, tests and logs carry no secret values, staff names, licensed names, SKUs, private addresses or NAS paths, and no working attack input beyond what a named test needs.
- Read the listed updater notes before touching any update code.
- Compose must keep the original project name and settings, or it creates a second bridge.
- A one-time change to the compose file on the NAS cannot be delivered by the image alone. Use the documented NAS route.
- NAS commands over 25 seconds need the `synology-long-running-operations` skill.

## 12. Access and environment

- GitHub: `gh` (or `ai-gh`) is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Run from a fresh worktree of `origin/main`: `npm ci`, then `npm run dev` for the web app. Edge-function tests run under Vitest with the root suite (`npm test`).
- Secrets live in the 1Password vault `vibe_coding`; look items up by title when a step needs one and never print a value. Edge-function secrets are Supabase project secrets.
- The NAS: load the `synology-nas` skill. Its monitoring connector did not connect on December 24, 2026.

## 13. Definition of done, risks and open questions

**Done when:**

- [ ] The container that opens design files has no route to control Docker.
- [ ] A remote update has succeeded twice with the new arrangement.
- [ ] Tests in section 10 are added and CI is green on the pull request, which is committed, pushed and merged through the normal path.
- [ ] The deployed revision is confirmed to be the merged one, and the live proof is recorded on this issue.
- [ ] This STATUS table and any guide the change makes stale are updated.

**Risks:** A broken updater would leave the bridge without remote update. The old path stays for one release and the old compose file is saved.

**Rollback:** Restore the saved compose file and start the previous image version.

**Open questions:** Whether the bridge can leave root without changing file ownership (step 4).

## Lead launch prompt

```text
You are the lead session for https://github.com/u2giants/popdam3/issues/2039 (Separate the design-file reader from control of the file server).
Read the whole plan first, then AGENTS.md and only what it routes for this work. Recheck section 5 against current origin/main before editing.
Do these steps yourself: 1, 2, 3, 4, 7. Hand these to your helper, in this order, once their dependencies are met: 5, 6.
Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model.
Rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
The helper returns finished work or an evidenced blocker. It makes no design decisions, merges nothing and posts nothing. It asks you when a step's stop-and-ask trigger fires. Take a step back after 30 minutes without progress.
You run every verification gate yourself, plus the live proof in section 13. If a step conflicts with the goal in section 1, the goal wins: stop and flag it.
```

## Self-audit

1. *Could a new session with no context execute this without asking anything?* Yes. Sections 2, 3 and 5 give the background, section 9 names files and a gate for every step, and section 12 covers access. The delicate part has a characterization step before any change.
2. *Does it carry all the background, including what was ruled out?* Yes. Section 6 has the evidence and what was not verified, section 7 the rejected routes, section 8 what is locked, section 11 the traps.
3. *Is the goal clear enough to steer by if a step is wrong?* Yes. Section 1 states the outcome in business terms and section 4 bounds it.
