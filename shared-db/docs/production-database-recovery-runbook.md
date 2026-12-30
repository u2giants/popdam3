---
summary: "Production database damaged, rows lost or project gone: forward fix or restored copy, and what cannot be recovered today (#8185)."
kind: living
status: current
read-when: "a bad migration, wrongly deleted production rows, a lost or unreachable production project, or the alarm 'Production database backup needs attention'"
---

# Production database recovery

The temporary database copy first showed healthy after 22 minutes 13 seconds
in the December 30, 2026 drill. The sampled counts matched and deletion was
verified. Startup isolation and application reconnection still lack proof.

## Pick the event

| Event | Do this | Never do this |
|---|---|---|
| A migration did something wrong | [Forward repair](#1-bad-migration-forward-repair) | Restore the whole database |
| Rows were wrongly deleted or changed | [Restore a copy and copy the rows back](#2-wrongly-deleted-or-changed-rows) | Restore over production |
| Production is unreachable but the project exists | [Provider outage or damage](#3-project-exists-but-is-damaged) | Create a second live database in a hurry |
| The Supabase project itself is gone | [Lost project](#4-the-project-is-gone) | Assume the backup survives: it does not |

Restoring over production throws away every change all applications made after
the chosen moment. It is only for damage so wide that losing those changes is
the smaller loss, and that is Albert's decision.

## What exists today

Read December 24, 2026, 8:03 PM EST with `supabase backups list` (management API,
read-only) and read-only SQL:

| Fact | Value |
|---|---|
| Continuous backup (point-in-time recovery) | On; storage archiving has 0 failures |
| Restorable window | December 18, 12:56 AM EST to December 24, 8:01 PM EST (about 7 days) |
| Possible loss | About 2 minutes, by the provider's documentation and the reading above |
| Size, version, region | 43 GB, Postgres 17, `us-east-1` |
| Backup outside the Supabase project | None. Tracked in #8290 |
| Restore methods | Over the same project, or into a new project ([provider guide](https://supabase.com/docs/guides/platform/clone-project)) |

The backup holds the database only. These are **not** in it: 14 edge functions
(source: `popcre/popdam3`, `supabase/functions`), stored files (5 objects), sign-in
settings, API keys and project settings.

Each production apply saves `production-restore-point.json` with its evidence: the
time just before the change, the last applied migration, the newest restorable time
and the gap in minutes. It is backup age, not a guaranteed restore point.

## Recovery targets

- **Recovery point (RPO):** Proposed target of at most five minutes of database
  changes lost while point-in-time backup is healthy and the project survives.
  The December 30 drill selected a point 2 minutes 25 seconds before launch.
  That selection measures the age of the chosen point. Use the actual backup
  position and the time of damage to calculate the loss in an incident.
- **Recovery time (RTO):** Proposed target of 30 minutes from launch to a
  database copy ready for read-only verification, based on 22 minutes 13 seconds
  in the December 30 drill. Application reconnection, sign-in, and file recovery
  still need end-to-end evidence before setting an application recovery target.

Albert decides what loss and downtime the business can accept. The figures here
apply to a recoverable database. See [lost project](#4-the-project-is-gone)
for the independent backup gap.

## Before any restore

1. Write the exact time of the damage in EST on a new issue, with object names
   and counts only. This repository is public.
2. Stop promotion, in this order:
   - `gh workflow disable automatic-production-trigger.yml -R popcre/shared-db`
   - `gh workflow disable shared-supabase-migrations.yml -R popcre/shared-db`
   - List what had already started, for both workflows, with
     `gh run list -R popcre/shared-db --workflow <file> --status <status>` for
     `queued`, `pending`, `waiting` and `in_progress`. Disabling does not stop these.
   - Cancel a run that has not started its production step. Let a run that is
     already applying finish: cancelling it midway leaves the result unknown.
   - Go on only when all of those lists are empty, and read the migration ledger then.
3. Read the restorable window: `node scripts/check-backup-freshness.mjs`. Seven
   days pass quickly; do not leave a deletion waiting.

## 1. Bad migration: forward repair

1. Confirm what applied, by object existence and the migration ledger.
2. Write the correcting migration through the normal route (`shared-db-change`).
   Never edit an applied migration and never edit the ledger by hand.
3. If the migration also destroyed rows, do section 2 for those rows first.
4. Follow [`production-promotion-procedure.md`](production-promotion-procedure.md)
   for a batch that stopped halfway.

## 2. Wrongly deleted or changed rows

A Supabase physical restore into a new project can run copied jobs and extensions
at startup. The timed restore drill requires evidence of isolation before startup.
Disabling copied jobs after readiness does not establish startup isolation.

1. Prove that the copy cannot start jobs or call live systems from startup. If
   isolation cannot be proved, stop the drill. For a logical backup, use the provider's
   [logical restore procedure](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
   to inspect or remove jobs and outgoing calls before they can run. For a
   point-in-time restore, ask Supabase support for an isolated route if needed.
2. The Supabase dashboard route is **Database → Backups → Restore to a new
   project**. Choose a moment just before the damage. Read the price first. A new
   paid project needs Albert's yes.
3. After startup, verify the temporary project reference and name against the
   planned target before changing anything. Confirm zero active timed jobs and
   retain only counts in the public record.
4. Compare the damaged rows in the copy with production. Rows that changed
   correctly after the chosen moment must not be overwritten.
5. Copy back only the missing or damaged rows. That is a production data change:
   it goes through the normal route, with a rehearsal and a before/after count.
6. Delete the copy the same day and record the deletion on the issue. Immediately
   before deletion, verify the name and reference twice and confirm the target is
   neither production nor preview. Then confirm the copy is absent from the
   project list and production is healthy.

Evidence: docs/production-database-recovery-runbook.md#2-wrongly-deleted-or-changed-rows

<!-- kb-decision {"id":"shared-db.recovery-drill-startup-isolation-restore-drill-startup-isolation","kind":"incident","scope":"recovery-drill-startup-isolation","authority":"application","date":"2026-12-30","status":"settled","source":"docs/production-database-recovery-runbook.md#2-wrongly-deleted-or-changed-rows","terms":["restore drill","startup isolation","copied scheduled jobs"],"bindings":[],"includes":["Prove job and outbound isolation before starting a timed drill."],"excludes":["Treating a shutdown after readiness as proof of startup isolation."],"exception_to":[],"supersedes":[]} -->

## 3. Project exists but is damaged

1. Read the provider's status page and the project's health first. An outage is
   the provider's to repair; restoring makes it longer.
2. If the data itself is broken beyond row repair, restore into a new project
   as in section 2 and prove the copy is good.
3. Only then choose: bring the applications to the new project (section 5), or
   restore over production. Put the choice to Albert with the measured loss.
   A change saved in the old database after the restored moment is not in the
   new one, so section 5 starts by stopping every writer.

## 4. The project is gone

**It cannot be recovered today.** Supabase deletes a project's backups together
with the project, and no copy exists anywhere else. Contact Supabase support at
once. The independent backup that closes this gap is tracked in
#8290.

## 5. Reconnect the applications to a new project

A new project has a new address, new keys and a new reference. Each item below
has to be changed in the repository or service that owns it.

**First stop all writing to the old database,** or changes made during the move are
lost:

- Stop the DesignFlow services and customs workers, PopDAM's agents and edge
  functions, the web apps, and this repository's scheduled ColdLion workflows.
- Switch the old database's timed jobs off after saving the list of active ones.
- Prove it: the newest change time of each busy table stays the same for five
  minutes, and only Supabase's own logins are connected.
- Note that time. Restore to it, or copy across the rows changed after the
  restored moment, before any application starts on the new project.

Then change the connections:

1. **Logins:** 17 database logins exist beside Supabase's own. Read
   `pg_roles` on the copy, and test each one before moving its application;
   reset from 1Password (`vibe_coding`) where it fails.
2. **DesignFlow services** (backend, item master, tracking, data syncing, customs
   workers): the database address of each Cloud Run service.
3. **PopDAM, PopPIM, PopCRM and Oracle:** project address and public key of each web
   app; PopDAM's edge functions must be deployed again, with their secrets.
4. **Sign-in:** the Microsoft 365 provider settings and allowed return addresses.
5. **This repository:** the production secrets, and the reference
   `qsllyeztdwjgirsysgai`, which many guards deliberately pin.
6. **Timed jobs:** switch on, in the new project, exactly the jobs on the saved
   list, and compare the count. A copy keeps them off until this is done, so
   nightly syncs, reminders and clean-ups would silently stop.
7. Start the applications one at a time. Open one real screen of each and compare
   it with a known record.
8. Keep the old project, with nothing writing to it, until Albert agrees to
   remove it.

## 6. Restart promotion

1. Compare the migration ledger with `supabase/migrations` on `main`.
2. Enable both workflows again with `gh workflow enable`:
   `shared-supabase-migrations.yml`, then `automatic-production-trigger.yml`.
3. Watch one promotion finish before calling the incident closed.

## Backup alarm

The job "Backup freshness" in `repo-automation.yml` reads the position every
day. It opens the issue "Production database backup needs attention" when
continuous backup is off, the newest restorable time is over 60 minutes old, fewer
than 5.5 days can be restored, or the answer cannot be read. It closes the issue
when the position is healthy.

1. Run `node scripts/check-backup-freshness.mjs` again. If it reads well now, run
   the job once and the issue closes.
2. If the answer is unreadable, check the access token first (title in
   [`configuration.md`](configuration.md)).
3. If continuous backup is off or stale, open Database, Backups in the dashboard
   and contact Supabase support. Hold destructive migrations until it is healthy.

The December 30, 2026 scheduled check [passed in GitHub Actions](https://github.com/popcre/shared-db/actions/runs/52808079992/job/163462502966).
The same day's [alarm drill](https://github.com/popcre/shared-db/issues/8703)
fed the check a 61-minute-old restore point. The reporter opened a test issue,
updated that same issue on a second failure, then closed it after a read-only
check found the live backup was one minute old. The scheduled alarm was untouched.

## Drills

Counts, times and object names only. Never row data.

The December 25, 2026 decision on Q101 authorized one drill up to $10 with
same-day deletion. The daily backup check continues. No recurring restore drill
was authorized. [Decision record](https://github.com/popcre/shared-db/issues/8185#issuecomment-8076457284)

| Date | Restored moment | Start and end (EST) | Compared | Copy deleted | Corrections made here |
|---|---|---|---|---|---|
| December 30, 2026 | 1:25:58 PM EST | 1:28:23 PM to first observed healthy at 1:50:36 PM (22m 13s) | Ledger, login roles, extensions, app schema table counts, and eight row counts matched concurrent read-only production checks. | Deletion accepted 1:50:41 PM EST. At 1:50:46 PM EST the project was absent from the list, its detail returned HTTP 404, and production was healthy. | Require proof of isolation from startup. Verify deletion in both the project list and by direct lookup. |

- Both databases had 1,376 migration ledger entries (head `20261230173445`),
  18 custom login roles and 15 extensions. Table counts matched in `api` (0),
  `core` (73), `crm` (16), `dam` (40), `pim` (26), `plm` (437) and `public` (72).
  The `dflow` schema was absent from both.
- Row counts matched in `core.licensor` (39), `core.property` (856),
  `core.character` (17,043), `core.customer` (839), `core.factory` (177),
  `public.assets` (193,313), `crm.opportunity` (1), and `pim.product` (18,053).
  The production comparison was read during the drill. A restore-time baseline
  was unavailable.
- All 22 copied timed jobs were active when first read. The copy-only shutdown
  request returned HTTP 400. The sampled job history showed zero starts since
  launch. The copy was deleted before a second shutdown attempt. Job history
  alone cannot prove outbound isolation. The drill did not run an application
  against the copy, so the full acceptance check in #8185 remains open.
