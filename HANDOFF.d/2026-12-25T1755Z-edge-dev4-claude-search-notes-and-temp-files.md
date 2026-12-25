---
issue: 2492
status: OPEN
owner: claude/2492-handoff (session "Search and database speed issues", 96cb4a46)
---

# PopDAM search: product words over packaging notes, and the database temporary-file check

Written December 25, 2026, 12:55 PM EST. Times are EST.

## 0. Business decisions only the owner can make

None blocks this work. One optional question, only after the fix is live:

- **Should note-only matches be hidden when real products match?** The fix ranks them last but still
  counts them, so "sticker" still says about 5,900 results. Recommendation: leave it. Hiding them
  would also hide most of the 6,456 "Prop 65" results, because 11 products have those words in their own text.

Already settled, do not re-ask: the database restart (Albert, December 25, 8:43 AM: "restart now") is
done. No further restart is authorized.

## 1. What this application is

PopDAM (https://dam.designflow.app) is where POP Creations staff find product artwork. Files are
grouped into "style groups", one per product. Code: https://github.com/u2giants/popdam3. Its search runs
in one database function, `public.search_dam_documents`, in the shared database owned by
https://github.com/popcre/shared-db. Database structure changes only through that repository.

## 2. What we set out to do, and why

1. **Issue 2492** (https://github.com/u2giants/popdam3/issues/2492): searching "sticker" returned about half
   the library, mostly wall art. A search for a product word must find products of that kind, while the
   notes' own text ("Prop 65") must stay findable.
2. **Issue 2500** (https://github.com/u2giants/popdam3/issues/2500): searches for a name plus a product take
   8 to 9 seconds. Opened by this session; nothing else done on it.
3. **Database temporary files** (https://github.com/popcre/shared-db/issues/8154): confirm the restart and
   the earlier fixes brought temporary-file writing under 30 GB a day.

## 3. Current state

**2492, merged but NOT live at 12:53 PM.**

- https://github.com/popcre/shared-db/pull/8434 merged at 11:38 AM (merge commit
  https://github.com/popcre/shared-db/commit/e9c0d19573d17a76c00ca1854cbafe1093416c7d). Its tests passed.
- The rehearsal on the preview database passed about 11:58 AM:
  https://github.com/popcre/shared-db/actions/runs/51817155833.
- Production does not have migration `20261226170400` yet. It has 20261226170012, 170013, 170016 and
  170101. Releases go one at a time and automatically; two other changes went first.
- No PR carried a `promotion-parked` or `promotion-held` label.
- The change: https://github.com/popcre/shared-db/blob/main/supabase/migrations/20261226170400_dam_search_product_words_over_notes.sql.
  Its test: https://github.com/popcre/shared-db/blob/main/supabase/tests/dam_search_product_words_over_notes_contracts.sql.
- Review finding https://github.com/popcre/shared-db/issues/8435 is answered in a comment and still open;
  the automatic fixer owns it. The 2,000-character cut it found is fixed in the merged code.

**2500, not started.** Measurements are in the issue.

**8154, measured, target not met yet.** The restart was at 9:07:55 AM on December 25.

| Time | Temporary files | Bytes |
|---|---|---|
| Dec 25, 9:09:49 AM | 48,098 | 3,775,254,496,270 |
| Dec 25, 9:41 AM | 48,211 | 3,777,617,376,310 |
| Dec 25, 12:53:02 PM | 48,831 | 3,789,179,646,926 |

That is about 90 GB a day so far, against a target under 30.

No code of this session is uncommitted or unpushed.

## 4. What we tried that did NOT work

- **Treating all production specs except packaging as product text.** Construction notes and component
  lists also mention stickers, so "sticker" stayed wrong: 0 judged-correct results.
- **Trusting tags as product text.** Tags read from a sheet's packaging line ("cardboard corners and
  stickers") put wall art back on top. Those tags carry the evidence `sheet packaging` and are left out.
- **Reusing the text prepared for the meaning search.** It is cut at 2,000 characters and adds field
  labels such as "Cover description". Only its character line is reused.
- **Testing each matching row again inside the search.** An earlier change measured that at 8.8 seconds
  when cold, so the product words have their own small indexed table.
- **Reading a green release run as proof.** Two finished runs carried other changes. Check for the version
  in the database, or for `Applying migration 20261226170400` in the run's production step.

## 5. Root causes and key findings

- 5,724 groups contain the exact word "sticker"; only about 40 have it in their own product text. The
  rest come from packaging, assembly and legal notes read off spec sheets into `rich_metadata`.
- All such matches had the same base score, so other signals decided the order.
- The fix gives note-only matches 0.01 to 0.05, below word forms (0.05 to 0.09) and exact words (0.1 up).
- Replayed on that day's live results for 118 judged searches: "sticker" (`wf-003`) goes from 0 to 10
  correct in the top ten, `mis-098` improves, and none gets worse. This is a replay, not a live result.
- "Cardboard" and "polybag" still show mostly note matches, because almost no product has those words in
  its own text. That is expected.

## 6. Exact next steps

1. **Confirm the release.** Read-only, run
   `select version from supabase_migrations.schema_migrations where version = '20261226170400';`.
   If absent, look at the latest "Shared Supabase Migrations" runs and at PR 8434's labels. Never run a
   manual production command. *You'll know it worked when* the row is there.
2. **Check it live.** Confirm `dam.search_group_product_words` has rows (about 9,400 groups carry notes).
   In PopDAM search "sticker": the first ten should have sticker in their own description. Search "Prop 65":
   the total should be about 6,456. *You'll know it worked when* both hold.
3. **Run the accuracy and speed tests twice:**
   `gh workflow run search-eval.yml -R u2giants/popdam3 -f label="2492 after"`. Compare with
   https://github.com/u2giants/popdam3/actions/runs/51801384545 and
   https://github.com/u2giants/popdam3/actions/runs/51805803918 (PopDAM 95th percentile 2,219 and 2,480 ms;
   136 of 137 passed, only `wf-003` missed). *You'll know it worked when* `wf-003` passes, nothing that
   passed now fails, and PopDAM's 95th percentile is at most 3,000 ms.
   If it is slower, look first at the `note_only_groups` step in the migration.
4. **Close 2492** with that evidence and tick "promotion delivered to production" there. Delete this file
   once steps 5 and 6 are also done or are carried on in their own issues.
5. **On December 26 at 9:14 AM or later,** read
   `select now(), temp_files, temp_bytes from pg_stat_database where datname = 'postgres';` and compare with
   the 9:09:49 AM row above. Also check the database log since the restart for a temporary file of 64 MB or
   more from the metrics exporter. *You'll know it worked when* the day's growth is under 30 GB and the
   exporter has none. Then tick the audit handoff line
   (https://github.com/popcre/shared-db/blob/main/HANDOFF.d/2026-12-24T1755Z-edge-dev-claude-full-database-audit.md)
   by PR and close 8154. If not met, record the figures on 8154 and find the largest writers.
6. **2500:** time each step of the ten "combo" cases of the search test set, then fix the slowest step.
   *You'll know it worked when* two runs in a row show that kind at or under 3,000 ms with accuracy unchanged.

## 7. Constraints and gotchas

- Never push to `main`; use a PR. Reviews are advisory. shared-db merges through its queue with a plain
  `gh pr merge`; popdam3 uses `--squash`.
- Production is read-only for sessions. Never edit a released migration; fix forward with a new one.
- No SKUs, licensed names or filenames in the public popdam3 repository. No paid re-tagging or bulk live
  data change without Albert's yes. Never reset the database statement statistics.
- https://github.com/popcre/shared-db/pull/8356 also changes PopDAM search helpers. The fix calls
  `dam.search_text_embedding_input` without changing it, so either may land first.

## 8. Access and environment

- Secrets are in the 1Password vault `vibe_coding`. The shared database password is the item
  "Supabase DB Password - shared POP database"; the PopDAM viewer test login is item
  `mbspkosvp2rf25qxhqufipxqca`.
- `gh` is signed in as `u2giants`. The database pooler host is in
  https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-545-poppim-access-sso-employees.md.

## 9. Open questions and risks

- The live query plan has only been checked by tests, not by timing on production. Step 3 covers this.
- Temporary-file writing may stay above target. The early rate includes the hours right after the restart.
- Figures marked with a time above go stale within the hour.
