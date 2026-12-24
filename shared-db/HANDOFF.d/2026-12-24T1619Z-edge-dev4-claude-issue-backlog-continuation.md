---
issue: 7835
status: OPEN
owner: claude/7835-handoff-2026-12-24
---

# Handoff: shared-db issue backlog, continuation session, December 23 to 24, 2026

All times are EST. Moving facts were read December 24 between 11:15 and 11:20 AM; re-check them.
Written by the Claude chat "Shared-db issue backlog continuation" (2de15315). It replaces [the December 23 handoff](https://github.com/popcre/shared-db/blob/d13dbee53d793c03a7a7890053e1502525515d53/HANDOFF.d/2026-12-23T1850Z-edge-dev4-claude-issue-backlog-lead.md) (removed in the same pull request; that link keeps its text, including one block per earlier helper agent).

## 0. Business decisions only the owner can make

**None. Nothing in this workstream needs Albert right now.** Three questions wait on staff (section 6, items 1 to 3).

**Already settled, do NOT re-ask**

- 2026-12-24: "For Customer" on an item holds at most 32 characters. It is chosen from the shared customer list, never free text (2026-12-23). Recorded in [the rule library](https://github.com/popcre/shared-db/blob/main/docs/business-rules/customers-contacts-and-organizations.md#the-for-customer-field-on-an-item).
- 2026-12-23: factories CNXFA and CNHFU are the same factory; merge and delete CNXFA (done).
- 2026-12-23: switch on the nightly step for items ColdLion deleted (done).
- 2026-12-23: ask Jessica about the step order (#7214), and Ilona and Laura about the Mickey and Minnie items (#6208). Both were asked.
- 2026-12-22: items ColdLion deletes are made inactive, never deleted; tests and placeholders may be deleted ([rule](https://github.com/popcre/shared-db/blob/main/docs/business-rules/product-items-and-identifiers.md)).
- The 841 Disney-site property names with no shared property stay unplaced ([ruling 6.36](https://github.com/popcre/shared-db/blob/main/docs/owner-rulings-part-4.md)).
- 2026-12-23, from Uma: DesignFlow's database move stays at 12 tables, full switch off, old copies kept, and [#4217](https://github.com/popcre/shared-db/issues/4217) stays open. He decides when to resume.

## 1. What this application is

`popcre/shared-db` holds the structure (tables, functions, permissions) of the one database shared by POP Creations' apps: DesignFlow (product development), PopDAM (artwork), PopPIM/PopSG (product information, style guides), PopCRM and Oracle (AI search). POP designs and sells licensed and generic home decor. ColdLion is POP's ERP and wins on item facts. There is no app here: a merged migration goes through the merge queue, then to the preview database, then to production, automatically. Rules: [AGENTS.md](https://github.com/popcre/shared-db/blob/main/AGENTS.md).

## 2. What we set out to do, and why

Albert asked for every open GitHub issue here to end fixed and proved live, or honestly blocked. This session continued that from the December 23 handoff.

## 3. Current state

**Nothing is held.** The closeout check returned ok at 11:16 AM: no claims, no preview, merge or production stage. No pull request of ours is open except the one carrying this file. No promotion is parked or held. `main` was [5cb83bc8](https://github.com/popcre/shared-db/commit/5cb83bc86d0de7fd295cbdfbaa4180bcfffd12dc); the newest migration on main and in production was `20261226164006`.

**Live and verified in this session**

- **"For Customer" at 32 characters.** Database: `20261226164006` ([#8141](https://github.com/popcre/shared-db/pull/8141)), after 255 earlier the same day. App: [item-master 554](https://github.com/popcre/designflow-item-master/pull/554) (main), 553 (develop), 555 (sandbox), live revision `popcre-item-prod-00161-s7s`. All 1,415 filled items fit; the longest is 19 characters. The sandbox saved 21 characters and refused 33. The DesignFlow sandbox database is also at 32. [#7993](https://github.com/popcre/shared-db/issues/7993) and [item-master 489](https://github.com/popcre/designflow-item-master/issues/489) are closed.
- **CNXFA merged into CNHFU** and item EHT8RCASU01 linked as generic: `20261226163906` ([#8138](https://github.com/popcre/shared-db/pull/8138)). A saved copy is in `app.db_data_admin_audit_event`.
- **The nightly deleted-item step is on** ([switch, line 53](https://github.com/popcre/shared-db/blob/main/tools/sync-coldlion-items.mjs#L53)). Its first run, December 24, 12:18 AM, was complete and switched nothing off. It has therefore not yet switched off a real item.
- **Landing tombstones (D1 in #7835): not needed.** Every sync that needs it already checks when ColdLion last sent the row.
- Style review #72: Carlos confirmed it works. #7129 (old 1Password fields), #8046 and #7998 are closed.

**Preview database:** nothing of ours is half-applied. Both migrations above ran there through the normal route. CNXFA's record there differed from production (it had a ColdLion vendor row).

**Not started:** the items in section 6 that wait for people, sign-ins or real use.

## 4. What we tried that did NOT work

- **`20261226163804`, the first CNXFA merge ([#8133](https://github.com/popcre/shared-db/pull/8133)), was refused on preview.** Its own check assumed CNXFA had no ColdLion vendor row, which is true in production but not on preview. It was reissued as `20261226163906` and the first version retired. Write checks that hold on both databases.
- **A refused migration at the head of the line blocks everything behind it.** It must be retired in [the production guard](https://github.com/popcre/shared-db/blob/main/scripts/production_migration_guard.py) (blocked list, retired reasons, and the two test lists) before later ones move.
- **Testing the item save on the sandbox against `dflow."itemHeader"`** proved nothing. The sandbox item app keeps items in `plm."itemHeader"`; production uses `dflow_prod`.
- **Item-master tests in a new worktree with an incomplete package folder** failed for that reason only. Use a full package install.
- **Merging item-master to `main` straight away** is refused until the `database/production-ready` status is posted, which took up to about 20 minutes. Wait for it; do not override.
- **Looking for the ColdLion sweep at its set time.** It starts hours late. Look for a finished run after a given time.
- **Background reply listeners for Teams** died when the app restarted. Read the group chat instead.
- **`gh run watch`** is denied in the settings on edge-dev4. Poll `gh run view`, or use the monitor tool.
- From the earlier session, still true: the DesignFlow sandbox gets structure from here but not test data ([#8026](https://github.com/popcre/shared-db/pull/8026), closed); never edit a merged migration, including when the automatic fixer proposes it ([#8072](https://github.com/popcre/shared-db/pull/8072), closed).

## 5. Root causes and key findings

- "For Customer" was already a pick-list. Only the stored length stopped long names, in the app and in three copies of the table (`dflow_prod`, `plm`, `dflow`).
- Six names on the shared customer list are longer than 32 characters. One appears under a short name and the other five are not offered on items, so nobody is blocked today. The longest name staff can pick is 24.
- An open `review-finding` issue holds production promotion. Check its claim against live data, then close it with reasons or fix it.
- The queue ejects a migration whose version is below main's newest. Reserve a new version right before queueing.
- The live item service still calls ColdLion over plain http, so the key travels unencrypted ([item-master 552](https://github.com/popcre/designflow-item-master/issues/552)). The https address answers with a valid certificate; nobody has tried it with the key.

## 6. Exact next steps

1. **Mickey and Minnie items ([#6208](https://github.com/popcre/shared-db/issues/6208)).** 21 SKUs wait on Ilona and Laura in "Licensing+Claude+Albert", question Q-PSGM, asked December 23, 3:42 PM: (4) do five approved Mickey-alone items stay in MMF or move to MM; (5) which property for each of 16 single items. When they answer:
   - fill the rows marked "ASK 4" and "ASK 5" in Albert's Dropbox, folder `ai`, file `mickey-minnie-property-check-2026-12-23.csv`. **The file's numbers are swapped:** its "ASK 5 approved, Mickey alone" is Teams question 4, and its "ASK 4 single items" is Teams question 5;
   - load `coldlion-mg-changes` and run its live ColdLion check on every row to be moved, including those already settled;
   - add one tab to Jamielynn's current workbook in the same folder (`For Jamielynn - ColdLion changes still to do - 2026-12-23.xlsx` when this was written; check whether Albert has sent it), after the required delivery check. Albert sends it;
   - when HSD6EDYMM01 shows MMF in DesignFlow, tell Ilona in that chat. She was promised this.

   You'll know it worked when the live ColdLion check marks every row done. Message Q-J8ZY and Ilona's "Picture check is completed" (December 24) belong to another chat, not this one.
2. **PopPIM Licensed lists ([#7214](https://github.com/popcre/shared-db/issues/7214)).** Jessica was asked in "Jess+Claude+Albert", Q-UJZJ, December 23, 3:25 PM: steps in order (A) or any order (B), and which steps may be skipped. Record the answer on the issue. If A, the October 25 rule that statuses may move in any order changes for these lists. Then rewrite the draft, because it is not safe to build as it stands. You'll know it worked when the answer is on the issue and the draft matches it.
3. **VSZ66NBNX01 ([designflow-data-syncing 371](https://github.com/popcre/designflow-data-syncing/issues/371)).** Carlos was asked in "Carlos+Claude+Albert", Q-4N57: who asks Jamielynn to enter it again, and is the licensor NBC or Disney (a new SKU if Disney)? Keep the hold in [the retirement function](https://github.com/popcre/shared-db/blob/main/supabase/migrations/20261226022556_item_retire_report_wording.sql) until the item is back in ColdLion or dropped. Then remove the hold with a small new migration. You'll know it worked when ColdLion lists the item, or it is inactive.
4. **[#7835](https://github.com/popcre/shared-db/issues/7835).** Only item 3 and the DesignFlow parts (B2, B4, B5, E3, E4) are left. Those parts go with designflow-data-syncing 371; check there what is already done. You'll know it worked when each is done or recorded on that issue; then close #7835.
5. **[#7548](https://github.com/popcre/shared-db/issues/7548).** After a real factory form is uploaded in live DesignFlow, check its row. You'll know it worked when the row shows the uploader; then close it.
6. **About December 29, [#7506](https://github.com/popcre/shared-db/issues/7506) (closed).** Check the age of the database logs. Never write the private value anywhere. You'll know it worked when they no longer reach back to December 23, 1:40 AM.
7. **[#7528](https://github.com/popcre/shared-db/issues/7528), customs search.** A first call can take up to about 10 seconds. The measurements are on the issue; the next step is to profile the search inside the owner-run function. Agree it first with the chat "HTS accuracy, issue #1027". You'll know it worked when every phrase on the issue is under 3 seconds on a first call.
8. **[item-master 552](https://github.com/popcre/designflow-item-master/issues/552), encrypt the ColdLion calls.** Not started, no owner. The steps are on the issue. You'll know it worked when live reads ColdLion over https and the startup warning is gone.
9. **Waiting on something outside this repo.** You'll know each worked by the acceptance line on its issue.
   - [#7496](https://github.com/popcre/shared-db/issues/7496): Sega and NBCU portal sign-ins.
   - [#2541](https://github.com/popcre/shared-db/issues/2541): see [the MG06 handoff](https://github.com/popcre/shared-db/blob/main/HANDOFF.d/2026-12-06T1955Z-edge-dev3-claude-mg06-6208-tail.md).
   - [#5447](https://github.com/popcre/shared-db/issues/5447): movement details for nine clocks.
   - [#3298](https://github.com/popcre/shared-db/issues/3298): the PopPIM side.
   - [#6493](https://github.com/popcre/shared-db/issues/6493): live proof; see [its handoff](https://github.com/popcre/shared-db/blob/main/HANDOFF.d/2026-12-08T1730Z-edge-dev4-claude-6493-live-proof-wait.md).
   - [poppim-web 46](https://github.com/u2giants/poppim-web/issues/46): pull requests there never run the build.
10. **Watch only:** [#8135](https://github.com/popcre/shared-db/issues/8135) (its listed version should already be applied, so it should close on the next clean run), [#8016](https://github.com/popcre/shared-db/issues/8016), [#5886](https://github.com/popcre/shared-db/issues/5886), [#5602](https://github.com/popcre/shared-db/issues/5602). Act only if one is still wrong after a day.

**Held by others, do not take:** [#4253](https://github.com/popcre/shared-db/issues/4253), [#4251](https://github.com/popcre/shared-db/issues/4251), [#4248](https://github.com/popcre/shared-db/issues/4248), [#4217](https://github.com/popcre/shared-db/issues/4217) (Uma); [#8130](https://github.com/popcre/shared-db/issues/8130) and [#8128](https://github.com/popcre/shared-db/issues/8128) (chat "add-on table to databases"); [#8104](https://github.com/popcre/shared-db/issues/8104) and [#8087](https://github.com/popcre/shared-db/issues/8087) (review findings on retiring an old customer table; find that work's chat first); [#7926](https://github.com/popcre/shared-db/issues/7926) (chat "Fix product naming on new live items"); [#8064](https://github.com/popcre/shared-db/issues/8064) (chat "Add standard terms page and one-line rule").

## 7. Constraints and gotchas in force

- Production is read-only by hand; changes go only through the merge queue and automatic promotion. The `supabase` connector points at production.
- This repo is public: no supplier names, contacts, contract terms, licensed rows or secrets.
- Deleting a record needs Albert's plain yes, with a copy saved first.
- Message staff only in the "+Claude+Albert" group chats, and only when Albert has said to send. Codes or files staff will act on also need the delivery check.
- A designflow-backend production release needs Albert's yes in the current chat for that exact release.
- Do not raise the nightly step's 50-item limit. If it stops, review its list.
- Work only in your own worktree; never a bare `git stash`.

## 8. Access and environment

- Computer: edge-dev4. GitHub login `u2giants`. Database: the read-only Supabase connector. Teams: the "Albert's Claude" account.
- Credentials: 1Password vault `vibe_coding` only. Swept December 24: nothing new to store, and no session file left behind.
- DesignFlow sandbox structure: the workflow [designflow-sandbox-migrations](https://github.com/popcre/shared-db/blob/main/.github/workflows/designflow-sandbox-migrations.yml), dry run first, then apply with that run's id, both on the exact current `main` commit.
- Private saved copies for #7835: Albert's Dropbox, folder `ai/shared-db-reversals/7835`.

## 9. Open questions and risks

- The path that switches a real item off at night has not run yet. The first time it does, check the item and its audit entry.
- The five long customer names would be refused if someone later offers them on items.
- Counts and issue states above go stale within hours.
- Docs pass: the "For Customer" rule was added to the rule library with this file; nothing else outside this file is known to be stale.

## Part (b). Helper agents

None were used in this session. The earlier session's agents are finished and hold no claim; their blocks are in the December 23 handoff linked at the top. Their worktrees are left to the repo's cleanup tool on purpose.
