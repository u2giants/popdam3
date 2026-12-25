---
summary: "Production database damaged, rows lost or project gone: forward fix or restored copy, and what cannot be recovered today (#8185)."
kind: living
status: open
read-when: "a bad migration, wrongly deleted production rows, a lost or unreachable production project, or the alarm 'Production database backup needs attention'"
---

# Production database recovery

**Not yet rehearsed.** Nobody has restored this database. Times and the
reconnection steps are unproven until the first drill is recorded below.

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

1. In the Supabase dashboard of production, open Database, Backups, Restore to a
   new project. Choose a moment just before the damage. Read the price first; a
   new paid project needs Albert's yes.
2. **The copy's timed jobs start by themselves and cannot be stopped beforehand.**
   As soon as it opens, on the copy and never on production:
   prove the project reference is not `qsllyeztdwjgirsysgai`, save the names of the
   active jobs, then switch every job off and check that no row is active.
   On December 24, 2026 all 21 active jobs worked only inside the database and no
   trigger made outgoing calls. Check again before relying on that.
3. Compare the damaged rows in the copy with production. Rows that changed
   correctly after the chosen moment must not be overwritten.
4. Copy back only the missing or damaged rows. That is a production data change:
   it goes through the normal route, with a rehearsal and a before/after count.
5. Delete the copy the same day and record the deletion on the issue. Deleting
   the wrong project destroys it and its backups: read the reference twice.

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

## Drills

Counts, times and object names only. Never row data.

| Date | Restored moment | Start and end (EST) | Compared | Copy deleted | Corrections made here |
|---|---|---|---|---|---|
| none yet | | | | | |
