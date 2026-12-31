---
summary: "What release means in shared-db: merge to main, consumer tree sync, preview-then-production migration apply, trigger table; no containers or SSH."
kind: ops
status: current
read-when: asking how shared-db changes ship to consumers and production
---

# Deployment

This repository does not deploy an application. It **ships rules, migrations,
and a mirrored tree** to every consumer.

## What “release” means here

1. **Merge to `main`** through the branch + PR + guarded merge lane
   ([`docs/agents/merge-protocol.md`](agents/merge-protocol.md)).
2. **Tree sync** — on each push to `main`, `.github/workflows/sync.yml` copies
   this repository into the `shared-db/` folder of every consumer repo (CRM,
   DAM, PM/PIM, `popcre/designflow-*`), minus the paths in
   `scripts/consumer-mirror/exclude.txt`. That copy is read-only; edits in
   consumers are overwritten on the next sync.
   [Change what consumers receive](#change-what-consumers-receive) has the steps.
3. **Schema apply** — migrations are applied to preview first, then to
   production through the bounded production apply workflow
   (`shared-supabase-migrations.yml`, production apply evidence, promotion
   procedure). Never run `supabase db push` by hand against production.
4. **No containers, no SSH.** There is no image tag and no host deploy from this
   repo. Coolify / Cloud Build / app deploys belong to each application.

## Deploy trigger methods

| Mechanism | Trigger | Owner workflow |
|---|---|---|
| Consumer tree mirror | push to `main` | `.github/workflows/sync.yml` |
| Guarded migration merge | PR merge to `main` | `guarded-migration-merge.yml` + merge queue |
| Preview apply | claim / rehearsal lane | `shared-supabase-migrations.yml` (preview mode) |
| Production apply | authorized promotion | production apply workflows + `config/production-risk-policy-activation.json` |
| Automatic promotion (narrow) | merged-main preview qualification | owner-authorized lane (AGENTS.md safety rules) |
| Types regeneration | generate workflow | `generate-database-types.yml` |

*Superseded 2026-11-05: the "Guarded migration merge" row above is historical.
`guarded-migration-merge.yml` was removed from `main` on 2026-10-31 (PR #5234,
Stage C2c, popcre/ai-devops#2172). Pull requests merge through the merge queue
(`merge-queue-gate.yml` + the active `main merge queue` ruleset), and the only
required checks on `main` are `SQL migration guards`,
`supabase/tests against an ephemeral database`, and `Destructive SQL outside
migrations` (lean required checks, owner ruling 2026-10-30).*

## Production apply safety (summary)

Full text: [`docs/production-promotion-procedure.md`](production-promotion-procedure.md)
and AGENTS.md / runbook chapters.

- Pin the apply to an exact `origin/main` SHA.
- **Freeze merges** for the whole apply window (`--acquire-promotion-freeze` /
  release / TTL). The pin has refused approved runs when merges landed mid-window.
- Prove the target database immediately before every write.
- Serial exclusive lanes: preview, merge, production.
- Post-apply verification against production objects is mandatory; preview
  green does not prove production green.
- Live proof is a checklist item on the same issue.

### Large and busy tables (#8186)

- **A change never waits long for a busy table.** After 5 seconds of waiting it gives
  way, PostgreSQL rolls the whole migration back, and it is retried up to five times
  within about four minutes. A migration may state a larger `lock_timeout`, with its
  reason in a comment; the ordinary route caps it at 60 seconds.
- The ordinary route is `scripts/lock_guarded_push.py`, which watches
  `supabase db push` from a second connection. A session setting cannot do this: the
  CLI runs `RESET ALL` before each migration, and the session pooler ignores
  connection options (tested 2026-12-24). The atomic route sets the limit itself.
- It never replays work that may be partly committed; it stops and says so.
- **The apply reads table sizes first and stops if it cannot.** Building an ordinary
  index, rewriting a column or checking a constraint on a table of 128 MB or 200,000
  rows needs `set local statement_timeout` (30 minutes at most) or an online form.
  `scripts/check-sql.sh` warns about this while the change is being written.

The lock watcher protects a statement it saw alongside other matching statements for the rest of that push attempt, even if the other sessions finish. A sole match without that history can still be cancelled.

Evidence: scripts/lock_guarded_push.py

<!-- kb-decision {"id":"shared-db.migration-lock-guard-migration-lock-guard","kind":"incident","scope":"migration-lock-guard","authority":"application","date":"2026-12-27","status":"settled","source":"docs/deployment.md#large-and-busy-tables-8186","terms":["lock guard","duplicate statements"],"bindings":[],"includes":["The lock watcher protects a statement it saw alongside other matching statements for the rest of that push attempt, even if the other sessions finish. A sole match without that history can still be cancelled."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## Rollback

| Failure | Recovery |
|---|---|
| Bad documentation / rulebook | Revert the merge commit on `main`; sync mirrors the fix |
| Bad migration already applied | **Fix forward** with a new migration (applied files are immutable) |
| Bad migration not yet applied | Remove it from the promotion batch before apply; update the claim |
| Consumer saw a bad mirror | Consumers pick up the next `sync.yml` run after `main` is corrected |
| Production apply refused | Nothing was written; re-run under a freeze once `main` is stable |
| Workflow stuck behind GitHub ghost run | Follow [`docs/ghost-run-escape.md`](ghost-run-escape.md) (#6426) |

There is no rollback of production schema via down-migration. Treat every
migration as forward-only.

**DesignFlow attachment categories (#7700, PR #7729).** Reissue
[`20261225182100`](../supabase/migrations/20261225182100_dflow_prod_item_attachment_category_reissue.sql)
requires **no production rollback**. Ignore the rollback comment in that file.
Migration `20261225181101` already added `dflow_prod."itemAttachment".attachment_category`
in production. Dropping the column would erase saved categories.

## Change what consumers receive

- **Leaving out:** first search all nine consumers for readers, including
  scripts, image builds and documents. Then add the path to
  `scripts/consumer-mirror/exclude.txt` and set its `removal-limit` to the number
  of files that will go. `python3 scripts/consumer_mirror.py --dry-run
  SOURCE DESTINATION` counts them by folder (needs `rsync`, so run it on Linux). Set the limit back
  to 0 once every consumer has taken the change.
- **A consumer starts reading a path:** add the path to
  `scripts/consumer-mirror/must-arrive.txt`. If a line in the exclusion list
  covers it, add a `+ ` line above that one.
- **What stops a copy, with nothing changed:** a list that is absent or empty,
  a path that leaves the source or a required path that follows a link, a
  must-arrive path that would not be sent in full, or more removals than the
  limit. The failed `sync` job says which.
- **New top-level names** are sent by default and named in the job summary.
- **Undo:** revert the list. The next copy puts every file back.

### Mirror publishing credential

Two private GitHub Apps do the copying, one owned by `popcre` and one by
`u2giants`. Each has repository Contents read/write only, no webhook, and only its
own repositories from the sync matrix. Their keys are in 1Password and in the
secrets `MIRROR_APP_PRIVATE_KEY_POPCRE` and `MIRROR_APP_PRIVATE_KEY_U2GIANTS`; their
numbers are in the variables `MIRROR_APP_ID_POPCRE` and `MIRROR_APP_ID_U2GIANTS`.

Each repository gets a token for itself alone, and the job fails if that token
cannot be made. A new consumer must be added to its owner's App installation
before it joins the matrix.

**The App needs an exemption where the branch has rules.** The six DesignFlow
`develop` branches require the secret-scan check, and `poppim-web` requires a pull
request. Only the App is added, and only to those seven rulesets. In `poppim-web` a
second ruleset holds the ban on deletion and force pushes, so the App keeps to it.

**The key's other jobs have their own logins.** Each token names one job's
repositories and permissions, and lasts one hour.

| Job | Login | Reach |
|---|---|---|
| Release checker, contract sync, weekly repack (writes) | `popcre-shared-db-automation` | this repository; key only in the `production` environment |
| The same jobs' reads of the applications, the generated types proof, the licensor catalogue packet | `pop-ai-watchers` | read-only token for the repositories named in the step |
| Author lane audit | `popcre-shared-db-settings-read` | this repository's settings, read only |

The release checker opens its alarms as its App, so it knows its own alarms by
that login. A record that must come from the operator account still does.

The owner's all-access key (`SYNC_TOKEN`) did all of this until December 30, 2026.
No workflow uses it, and a test fails if one does.

Replaced on December 30, 2026 by the rule below it:

The sync job uses the legacy token only for a target missing from MIRROR_APP_TARGETS. For a listed target it mints a Contents write installation token for exactly one matrix repository and fails if minting fails.

Evidence: scripts/test_publish_mirror.py

<!-- kb-decision {"id":"shared-db.consumer-mirror-credential-activation-mirror-publishing-credential","kind":"incident","scope":"consumer-mirror-credential-activation","authority":"application","date":"2026-12-30","status":"superseded","source":"docs/deployment.md#mirror-publishing-credential","terms":["consumer mirror","mirror credential","MIRROR_APP_TARGETS","SYNC_TOKEN"],"bindings":[],"includes":["The sync job uses the legacy token only for a target missing from MIRROR_APP_TARGETS. For a listed target it mints a Contents write installation token for exactly one matrix repository and fails if minting fails."],"excludes":[],"exception_to":[],"supersedes":[]} -->

The sync job mints a Contents write installation token for exactly one matrix repository from its owner's private App and fails if minting fails. There is no fallback key.

Evidence: scripts/test_publish_mirror.py

<!-- kb-decision {"id":"shared-db.consumer-mirror-credential-activation-mirror-publishing-credential-app-only","kind":"incident","scope":"consumer-mirror-credential-activation","authority":"application","date":"2026-12-30","status":"settled","source":"docs/deployment.md#mirror-publishing-credential","terms":["consumer mirror","mirror credential","SYNC_TOKEN"],"bindings":[],"includes":["The sync job mints a Contents write installation token for exactly one matrix repository from its owner's private App and fails if minting fails. There is no fallback key."],"excludes":[],"exception_to":[],"supersedes":["shared-db.consumer-mirror-credential-activation-mirror-publishing-credential"]} -->

## Environment layout

| Environment | Role | How addressed |
|---|---|---|
| Developer worktree | author migrations, run offline tests | local |
| Preview (`PREVIEW_PROJECT_REF`) | shared mutable rehearsal (full clone of production data at creation) | Supabase branch |
| Production (`qsllyeztdwjgirsysgai`) | live shared DB for all apps | Supabase |
| Consumer repos | apps + mirrored `shared-db/` folder | GitHub |

## What is *not* deployed from here

- DB Data Admin UI (`u2giants/popdam3` `apps/db-data-admin/`, host
  `https://data.designflow.app`) — ownership contract:
  [`docs/db-data-admin-domain-ownership.md`](db-data-admin-domain-ownership.md).
- Application CI/CD in other repos.
- Host systemd units / PLM importer (retired — see README).

## Verify a release

1. PR checks + merge-queue result on `main`.
2. `sync.yml` success on the consumer tree.
3. For schema: preview apply evidence, then production apply result + live proof
   on the issue.
4. Do not treat a green workflow as live proof without the issue checklist.

## DesignFlow application follow-ups

Read [DesignFlow database release readiness](designflow-db-release.md), including
its consolidated-notification delivery record and complete consumer PR list.
A successful central mirror batch or database stamp does not merge an app PR,
install its dependency lock in production, or prove a new runtime image is live.
Uma retains application merge/promotion ownership; each new head keeps all
existing production checks and subsequent runtime verification. The recorded
sandbox images and dated readiness snapshots must not be reused as proof of a
later source head.
