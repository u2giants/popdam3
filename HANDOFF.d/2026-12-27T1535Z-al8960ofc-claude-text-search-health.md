---
issue: 2190
status: OPEN
owner: claude/issue-2190-handoff
---

# Text search health: outage email change, log count and overnight proof still open

Plan: [issue-2190-text-search-health.md](https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2190-text-search-health.md). All times are EST (New York).

## 0. Business decisions only the owner can make

**One, asked and not answered. It blocks steps 1 and 2 below.**

- **May the two server-setup changes be released?** One takes five add-ons from their makers' GitHub, because the usual download site has been down since at least 5:33 AM on December 27, 2026, and that stops every check and release of the server setup. The other makes the outage email notice searches that are too slow. Recommendation: yes to both. While this waits, a search outage like the one on December 27 sends no email.

Why the owner is asked: the safety check of the server-setup repository refuses the add-on change without his own authorization, and says so. A request from another AI session does not count. The email change passed that check on December 27 with his earlier "Q90: A" plus the coordinator session's words; his answer covers the outage email, not clearly this extension, so he was asked about both.

**Already settled, do not ask again:** check every 5 minutes, one email per outage, only after two failed checks in a row, to Albert (December 24, 2026, "Q90: A").

## 1. What this application is

PopDAM (https://dam.designflow.app) is POP Creations' internal library of product artwork; employees search it by typing words. A small service, [apps/text-embed](https://github.com/u2giants/popdam3/tree/main/apps/text-embed), turns the words into numbers with two models: SigLIP2 for pictures and Qwen3 for meaning. It runs as two processes in one container on a Hetzner server that Coolify manages, at https://text-embed.designflow.app. The server function [dam-search-ai](https://github.com/u2giants/popdam3/blob/main/supabase/functions/dam-search-ai/index.ts) calls it, waits up to 3 seconds for the meaning numbers, and otherwise answers 503 "Search unavailable".

The server's settings, including the outage email, live in [u2giants/ansible](https://github.com/u2giants/ansible), a public repository. Merging there changes nothing on the server; a person or AI starts the "apply" workflow.

## 2. What we set out to do, and why

Issue 2190: the service must not look healthy while searches fail. On December 27, 2026, typed search failed while every health check stayed green ([issue 2670](https://github.com/u2giants/popdam3/issues/2670)), because the checks only looked whether the models were loaded. The job became: get search answering, make the checks notice slow searches, and stop it from recurring.

## 3. Current state

| Piece | State |
|---|---|
| Steps 1 to 4 and 6 of the plan | done and live since December 24, 2026 |
| Outage email, first version | live since December 25, 2026, 12:11 PM. It notices no answer or a missing model, **not** slow searches |
| Self-check in the service | [pull request 2672](https://github.com/u2giants/popdam3/pull/2672), merged and live since December 27, 5:32 AM (commit [75f985ef](https://github.com/u2giants/popdam3/commit/75f985ef324c188f22bcb87c7714c78036a89c37)). Each process runs one real search on itself every minute; `/health/search` reports the last result and answers 503 when it failed, took over 3 seconds, or stopped |
| Outage email reads `/health/search` | [ansible pull request 53](https://github.com/u2giants/ansible/pull/53), branch `claude/search-health-real-search`: open, **not merged, not released**. Its 27 tests pass locally. Its "lint" check failed only because galaxy.ansible.com answered 503, so the rest of that check has not run |
| Add-ons from GitHub | **not committed, not pushed, no pull request.** Exact text in step 1 |
| Log count (plan step 5) | not done, due December 31, 2026, by 7:50 PM |
| Overnight proof | not done |

Measured on December 27:

- 4:25 and 5:07 AM: every search failed. 5:19 AM: 12 of 12 real batches took about 0.25 s, nothing having been restarted or changed.
- 5:28 AM: about 1.1 GB of each process was swapped out. The Oracle's brain used 14.2 of the server's 31 GB.
- 6:10 AM, after 38 minutes without searches on the new version: 6 of 6 batches took about 0.25 s, with nothing swapped out.
- 10:34 AM, after 5 hours on the new version: no failed or slow self-check in the log, under 2 MB per process swapped out. The search function's log shows no search between 5:33 and 10:34 AM. No real search was tried at the end of that spell.

One sentence on main is ahead of reality: the [text-embed README](https://github.com/u2giants/popdam3/blob/main/apps/text-embed/README.md) says the outage email uses `/health/search`. That becomes true with step 2. It was not corrected because any change in that folder releases the service again.

## 4. What did not work

- **Reading the plain health address.** It answers from memory without running a model, so it was green throughout the outage.
- **Waiting for galaxy.ansible.com.** Watched for 30 minutes from 5:42 AM and still 503 at 10:34 AM. Do not wait again.
- **Running Ansible on the Windows computers.** It does not run there, and the computer used has no WSL or Docker. The install was tried in a temporary folder on hetz, since removed.
- **Shipping the add-on change on the coordinator's request.** `ai-task-gates check --before ship` refused it (exit code 3). Do not reword the acknowledgement to get past it; it needs Albert's words.

## 5. Findings

- **Seen:** the service was partly swapped out, the server was short of memory, and the same running copy went from failing to fast by itself.
- **Inferred, not proven:** idle processes are swapped out, and the first searches after that miss the 3-second limit. No slow search was traced while it happened.
- The same pattern happened on December 26 at 12:41 PM, before The Oracle's brain restarted at 1:10 AM on December 27, so that restart is not the whole cause.
- Coolify and the proxy read `/health`. **Do not make `/health` fail on slowness and do not point Coolify at `/health/search`:** a slow minute could take the only copy out of service.
- The December 25 runs installed five add-ons, not the four listed: community.general also needs community.library_inventory_filtering_v1. If it is not listed, it is fetched from galaxy.ansible.com.
- The new list installed in 6 seconds with ansible-core 2.21.7 while the galaxy address was set to a dead one, so it does not need that site. All five versions equal those of December 25.

## 6. Exact next steps

**Step 1. Add-ons from GitHub. Needs Albert's yes from section 0.**

1. Fresh worktree of `u2giants/ansible` main, new branch `claude/collections-from-github`. Declare the class `infrastructure` with `ai-task-gates`.
2. Replace [requirements.yml](https://github.com/u2giants/ansible/blob/main/requirements.yml) with exactly this:

```yaml
---
# The plan (§4) mandates ansible.builtin modules only, so any AI session can run
# this with a stock Ansible install and few extra dependencies.
#
# Every collection comes from its maker's own GitHub repository at a fixed version.
# From galaxy.ansible.com, a fault on that site stopped every check and release here
# (2026-12-27). To update one, change its tag. List the collections it depends on here
# too, with a version it accepts: anything missing is fetched from galaxy.ansible.com.
collections:
  # Idempotent sysctl / authorized_key helpers for the firewall and users roles.
  - name: https://github.com/ansible-collections/ansible.posix.git
    type: git
    version: 2.2.2
  # For the idempotent global-npm install in the dev_tools role (recovery R2).
  - name: https://github.com/ansible-collections/community.general.git
    type: git
    version: 14.1.0
  # community.library_inventory_filtering_v1, needed by community.general.
  - name: https://github.com/ansible-collections/community.library_inventory_filtering.git
    type: git
    version: 1.1.5
  # Windows developer workstations are managed over OpenSSH.
  - name: https://github.com/ansible-collections/ansible.windows.git
    type: git
    version: 3.10.0
  - name: https://github.com/ansible-collections/community.windows.git
    type: git
    version: 3.3.0
```

3. In [docs/configuration.md](https://github.com/u2giants/ansible/blob/main/docs/configuration.md), the `requirements.yml` row becomes: `collections: fixed versions from their makers' GitHub repositories`. In [docs/development.md](https://github.com/u2giants/ansible/blob/main/docs/development.md), the comment after the install command becomes `# pinned, from GitHub`.
4. Pass Albert's exact words to `ai-task-gates check --before ship --acknowledge`. Open it as its own pull request and say why.

You'll know it worked when every check passes unchanged, and the dry run posted on the pull request shows only the differences listed in [ansible issue 52](https://github.com/u2giants/ansible/issues/52). Then merge.

**Step 2. Release the outage email change. Needs step 1 and the same yes.**

1. Bring pull request 53 up to date with main, let its checks pass, merge.
2. Run `ai-task-gates check --before production` **on Linux (hetz)**; on Windows it always refuses because it cannot find git. Then start the "apply" workflow with the merged commit as `sha` and only the tag `search_health_alert`. The session "Release the search outage email from hetz" did this on December 25.

You'll know it worked when the apply run changes only the check script, and the next runs of the 5-minute check on the server pass and read `/health/search`. Then correct the first bullet under "Search outage email" in [SEARCH_PERFORMANCE.md](https://github.com/u2giants/popdam3/blob/main/docs/SEARCH_PERFORMANCE.md): a check also fails when the service's own test search fails or takes over 3 seconds.

**Step 3. Overnight proof.** On any morning before people search, send a few real searches first thing: "wall clock" and "desk lamp" in PopDAM (222 and 35 groups on December 27). Read the service log for "Search self-check" errors and "too slow" lines since the evening before.

You'll know it worked when the first searches return results and the log has no such lines. Record it on issue 2190. If a first search does fail, the self-check does not keep the service in memory: record it with the memory figures, and do not raise the 3-second limit.

**Step 4. Log count, December 31, 2026, by 7:50 PM.** Later than 7:51 PM, the oldest logged reasons start to disappear. Queries and the seven windows: [comment on issue 2190](https://github.com/u2giants/popdam3/issues/2190#issuecomment-8054052155). Count failures by reason, compare timeouts with server load, and separate those before from those after December 27, 5:32 AM, when the self-check went live. The failures of December 26, 12:41 PM, and December 27, 4:25 and 5:07 AM, belong in it.

You'll know it worked when the counts by reason are on issue 2190.

**Step 5. Close.** Tick "live proof" and the open item in section 13, set the open rows in both STATUS tables (issue and plan file, always the same text), and close issue 2190. Delete this file in the same commit.

## 7. Constraints and gotchas

- [Pull request 2649](https://github.com/u2giants/popdam3/pull/2649) (package upgrade) and Dependabot 2220 touch the same service. Never release a package upgrade together with a change of this work.
- Do not change or limit The Oracle's brain here. Its memory limit is [theoracle issue 2901](https://github.com/u2giants/theoracle/issues/2901).
- Loading a new copy left 4.8 GB available on December 27, so releases of the service are tight on memory.
- Never edit the server by hand; its settings change only through the apply workflow.
- Both repositories are public: no secrets, staff names, licensed names or server paths.
- `gh workflow run production-canary.yml` was refused by a permission setting on December 24. Do not work around it.
- `TZ=America/New_York date` prints GMT in Git Bash on Windows; use `TZ=EST5EDT date`.

## 8. Access and environment

- `gh` is signed in as `u2giants`. `ssh vps` reaches the server and was used read-only, except for the temporary install test.
- Supabase project `qsllyeztdwjgirsysgai`: read logs through the Supabase connector, 24 hours at most per call, kept 7 days.
- 1Password vault `vibe_coding`: item `eul73i6uitfbpavrbhxgmeyvom`, field `TEXT_EMBED_KEY`, for direct test batches. Use references only.
- To put the service back: redeploy the image of commit [3f27b8bb](https://github.com/u2giants/popdam3/commit/3f27b8bb372b5129eaec55c94ae86312636b799f) through Coolify. That removes `/health/search`, so after step 2 the outage check would fail until it is put back too.

## 9. Open questions and risks

- Until step 2 is released, an outage from slow searches sends no email.
- Whether the self-check is enough overnight is unknown until step 3. A hard memory limit on our service would not protect it, and Docker's reservation is only a soft request; neither was added (December 27, 2026).
- Not tested: a real outage email (test emails only), and the POP CRM failure alerts with the mail key that was replaced on December 25. The CRM chat had to be told about that key; Albert has the text, and whether it was sent is not known here.
- The daily server comparison fails over three old differences: [ansible issue 52](https://github.com/u2giants/ansible/issues/52).
