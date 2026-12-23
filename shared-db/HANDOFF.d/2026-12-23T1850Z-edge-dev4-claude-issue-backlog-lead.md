---
issue: 7835
status: OPEN
owner: claude/handoff-issues-lead-2026-12-23
---

# Handoff: shared-db issue backlog, lead session, December 22 to 23, 2026

All times are EST. Moving facts were read December 23 between 1:38 and 1:55 PM; re-check them.
"Lead" means this Claude chat ("shared-db resolve github issues", 2dca280f), which directed one helper agent per group of issues.

## 0. Business decisions only the owner can make

Nothing here blocks steps 1 to 3 of section 6. Put the questions still worth asking on Albert's
[Questions for Albert](https://claude.ai/artifact/HPPhzjVmFJRi5qUxeakGkW) page in one go; check first that they are not already there.

**A wrong guess is recoverable**

1. **Are factories CNXFA and CNHFU the same factory?** If yes, may CNXFA's record be folded into CNHFU and removed, with a full copy saved first? Recommendation: gather the evidence before asking (names, quotes and samples under each), as was done for DF174. Blocks only that merge ([#7835](https://github.com/popcre/shared-db/issues/7835)).
2. **Licensed list workflows ([#7214](https://github.com/popcre/shared-db/issues/7214)):** should steps be forced in order? The draft forces it; his October 2026 rulings let licensing statuses move in any order. Recommendation: keep any order. Blocks building that draft.
3. **841 Disney-site property names with no shared property ([#2541](https://github.com/popcre/shared-db/issues/2541)):** place them now, or only when a designer needs one? Recommendation: leave them; ruling 6.36 already leaves a property that no contract clause names unplaced.
4. **199 Mickey/Minnie rows on the November 16 clean-up sheet ([#6208](https://github.com/popcre/shared-db/issues/6208)):** still wanted? Recommendation: first subtract the rows later moves already covered, then ask about the rest.

**Already settled, do NOT re-ask**

- 2026-12-22: items ColdLion deletes are made inactive, never deleted; tests and placeholders may be deleted. See [the rule](https://github.com/popcre/shared-db/blob/main/docs/business-rules/product-items-and-identifiers.md).
- 2026-12-23, 9:23 AM: merge both leftover Dollar Tree customers; release designflow-backend 1102 and poppim-web 44; DF174 and CNJDK are the same factory.
- 2026-12-23, 12:19 PM: merge DF174 into CNJDK and delete DF174's record.
- 2026-12-23, 1:40 PM: send Carlos the VSZ66NBNX01 reminder (sent).
- 2026-12-23, 6:55 AM, from Uma: DesignFlow's database move stays at 12 tables, full switch off, old copies kept, two tables stay put, and [#4217](https://github.com/popcre/shared-db/issues/4217) stays open. Uma decides when to resume.

## 1. What this application is

`popcre/shared-db` holds the structure (tables, functions, permissions) of the one database shared by POP Creations' apps: DesignFlow (product development), PopDAM (artwork), PopPIM/PopSG (product information, style guides), PopCRM and Oracle (AI search). POP designs and sells licensed and generic home decor. ColdLion is POP's ERP and wins on item facts. There is no app here: a merged migration goes through the merge queue, is applied to the preview database, then to production, automatically. Rules: [AGENTS.md](https://github.com/popcre/shared-db/blob/main/AGENTS.md).

## 2. What we set out to do, and why

Albert asked on December 22 to resolve every open GitHub issue here, with helper agents doing the work and the lead directing, deciding and checking. An issue ends fixed and proved, already fixed and proved, or honestly blocked; it is never closed just to empty the list. 63 were open at the start; 27 were at 1:43 PM on December 23, several of them opened since by other chats.

## 3. Current state

**This session owns nothing now.** The closeout check returned ok at 1:43 PM: no claims, no preview, merge or production stage held. No pull request of ours is open except the one carrying this file. No release is parked or held. `main` was `da2fd37e8e31`; the newest migration on main and in production was `20261226155918`.

**Live and verified read-only on [#7835](https://github.com/popcre/shared-db/issues/7835) (old ColdLion data)**

- 33 test items deleted and 4 made inactive (version 20261226020922).
- 200 old duplicate items repointed ([#8051](https://github.com/popcre/shared-db/pull/8051)); 229 items ColdLion no longer lists made inactive ([#8058](https://github.com/popcre/shared-db/pull/8058)). Saved copies exist.
- Two leftover Dollar Tree customers merged ([#8066](https://github.com/popcre/shared-db/pull/8066)). Factory DF174 merged into CNJDK ([#8068](https://github.com/popcre/shared-db/pull/8068)). That file's header wrongly says aliases are in the saved copy; they are not, and neither factory had any.
- The current-items picker is live in PopDAM and PopPIM. Checked by query, not on screen.

**Built, live and switched OFF: the nightly step** that makes items inactive after ColdLion deletes them.

- It runs inside the item sweep ([coldlion-item-sweep.yml](https://github.com/popcre/shared-db/blob/main/.github/workflows/coldlion-item-sweep.yml); 8 AM, 1 PM and 7 PM, often hours late). The switch is `RETIRE_ABSENT_ITEMS = false` in [sync-coldlion-items.mjs, line 53](https://github.com/popcre/shared-db/blob/main/tools/sync-coldlion-items.mjs#L53).
- One complete read is recorded (December 23, 7:20 AM, as reported by the helper): 255 items marked missing, only one still active, VSZ66NBNX01, which the function holds on purpose. The day's 8 AM sweep had not started by 1:43 PM.

**DesignFlow:** [designflow-backend 1102](https://github.com/popcre/designflow-backend/pull/1102) (factory approval reminders and uploader names) has been live since 9:32 AM. There was no server error in its first half hour, but nobody signed in used those screens, so [#7548](https://github.com/popcre/shared-db/issues/7548) stays open. Its undo, [PR 1133](https://github.com/popcre/designflow-backend/pull/1133), is closed; branch `revert/7548-approval-profile-main` is kept.

## 4. What we tried that did NOT work

- **Test data for the DesignFlow sandbox through shared-db ([PR 8026](https://github.com/popcre/shared-db/pull/8026)).** Wrong route: this repo changes structure; app data belongs to the app (AGENTS.md section 0.0-B). Closed, nothing applied. We found no documented way to add sandbox test data in designflow-backend.
- **PR 8008 (the 33 deletions) as first written** had two real faults (#8028). It was pulled from the queue, fixed, reread and released. Read every data migration line by line.
- **A production apply that refused:** 8034's own check stopped it; its owner reissued it as #8045. Never edit a merged migration; write a new one.
- **The automatic fixer's [PR 8072](https://github.com/popcre/shared-db/pull/8072)** edited an already merged migration. Closed; close any like it.
- **Checking for the ColdLion sweep at a set time.** The 11:10 AM check found nothing, because the sweep starts hours late. Look for a finished run after a given time instead.
- **Background waiters** started from a chat die when the app restarts; one did on December 23.
- **poppim-web 44 broke main's build for about 8 minutes**, fixed by 45, because pull request checks there never run the build ([issue 46](https://github.com/u2giants/poppim-web/issues/46)).
- **Listing "waiting on Carlos" without checking the chat.** The last question was 17 hours old, from another chat, with no reminder. Check the chat first.

## 5. Root causes and key findings

- The queue ejects a migration whose version is below main's newest. Renumber right before queueing.
- An open `review-finding` issue holds production promotion. The lead checks the claim against live data, then closes it with reasons or has it fixed.
- The promotion selector reads only the last 1,000 workflow runs, so older proof disappears. Dependency proof now also trusts the production ledger ([#8047](https://github.com/popcre/shared-db/pull/8047)); other proofs are still affected ([#8046](https://github.com/popcre/shared-db/issues/8046)).
- DesignFlow factory id 174 resolves to CNJDK in the shared list, but DesignFlow's own list still shows 174 and 179 ([designflow-backend 1132](https://github.com/popcre/designflow-backend/issues/1132), not started).
- Six refused picture uploads on December 23 (9:59 to 10:03 AM) fit an old DesignFlow page left open: since the December 20 release the screen must send the file size. Reloading should fix it. This is inferred from logs, not confirmed. Staff were not told. The Chinese message does not mention reloading; no issue was filed.
- Not a fault: PDD46PNUT02, PDD46SSSS02 and PDD4FMVSP01 show two identical category suggestions in PopDAM's ERP review queue.
- The completion hook in ai-devops blocked an ordinary chat answer on December 23. The likely trigger is a tool result that mentioned ColdLion requests beside a spreadsheet or data file name. The only approved destination on edge-dev4 is an expired smoke test, so no receipt can be produced there. The chats on [ai-devops 3625](https://github.com/popcre/ai-devops/issues/3625) are working on that system.

## 6. Exact next steps

1. **Turn on the nightly step (#7835).** Find a successful item sweep that started after 11:20 AM on December 23, and a second `ingest.sync_run` row (source_name `item_taxonomy_resolver`) whose metadata has `absence_judged` = true. The only active row in `plm.item` with `coldlion_missing_since` set should be VSZ66NBNX01; if others are active, list and check them first. Then set the switch to true by pull request, with its tests. You'll know it worked when the next complete sweep reports the step enabled and retires only items ColdLion deleted.
2. **VSZ66NBNX01.** Carlos was reminded at about 1:40 PM on December 23 in the "Carlos+Claude+Albert" chat: who asks Jamielynn to re-enter it, and is the licensor NBC or Disney (a new SKU if Disney)? The open question is Q-4N57, asked December 22, 8:57 PM, by the chat "neon codebase audit designflow". Record the answer on [designflow-data-syncing 371](https://github.com/popcre/designflow-data-syncing/issues/371). Keep the hold in the function until the item is back in ColdLion or is dropped; removing the hold needs a small migration. You'll know it worked when ColdLion lists the item, or it is inactive.
3. **[#7129](https://github.com/popcre/shared-db/issues/7129), on or after December 24:** delete the STALE_* fields from the 1Password item named there, following the issue exactly. Never print a value. You'll know it worked when only the STALE_* fields are gone.
4. **#7835 leftovers.** Gather the CNXFA/CNHFU evidence (section 0, item 1). Build the landing tombstones (D1 in the issue), which need their own reviewed change. Move the EHT8RCASU01 Style Tracker row to Generic in the Master Data Styles grid. The DesignFlow parts (B2, B4, B5, E3, E4) go with designflow-data-syncing 371. The 398 EP001 rows need nothing: ColdLion still lists them as active. You'll know it worked when each line in #7835 is done or moved to its owner.
5. **[#7548](https://github.com/popcre/shared-db/issues/7548):** after a real factory form is uploaded in live DesignFlow, check that the uploader is recorded, then close it. If no fault has appeared by December 24, delete the kept undo branch. You'll know it worked when the new form row shows its uploader.
6. **About December 29, [#7506](https://github.com/popcre/shared-db/issues/7506) (closed):** confirm the old database log entry has expired. Never write the private value anywhere. You'll know it worked when the logs no longer reach back to December 23, 1:40 AM.
7. **[#7528](https://github.com/popcre/shared-db/issues/7528) customs search:** the first call for some phrases takes up to about 10 seconds. It needs a new approach for that first call. Agree it with whoever holds customs work then. You'll know it worked when every phrase on the issue is under 3 seconds on a first call.
8. **[#7993](https://github.com/popcre/shared-db/issues/7993) longer customer names:** built on branch `claude/489-widen-for-customer`, parked. It changes a DesignFlow production table, so the issue asks for a recorded approval; take it to Uma, the DesignFlow database approver, in the "Uma+Claude+Albert" chat once Albert has said to send. Then claim again with a new version number. You'll know it worked when a 21-character customer name can be saved.
9. **Smaller open work, each described on its issue:**
   - [#8046](https://github.com/popcre/shared-db/issues/8046): the remaining proofs hidden by the 1,000-run limit.
   - [#7998](https://github.com/popcre/shared-db/issues/7998): the DesignFlow sandbox lacks the AI model routes.
   - [#7496](https://github.com/popcre/shared-db/issues/7496): needs Sega and NBCU portal sign-ins.
   - [#6493](https://github.com/popcre/shared-db/issues/6493): live proof; see [its handoff](https://github.com/popcre/shared-db/blob/main/HANDOFF.d/2026-12-08T1730Z-edge-dev4-claude-6493-live-proof-wait.md).
   - [#6208](https://github.com/popcre/shared-db/issues/6208) and [#2541](https://github.com/popcre/shared-db/issues/2541): see [the MG06 handoff](https://github.com/popcre/shared-db/blob/main/HANDOFF.d/2026-12-06T1955Z-edge-dev3-claude-mg06-6208-tail.md).
   - [#5447](https://github.com/popcre/shared-db/issues/5447): one evidence item left. [#3298](https://github.com/popcre/shared-db/issues/3298): waits for the PopPIM side. [#7214](https://github.com/popcre/shared-db/issues/7214): not safe to build as drafted.
   - You'll know each worked by the acceptance line on its issue.
10. **Watch only:** [#8074](https://github.com/popcre/shared-db/issues/8074) lists one unapplied version, DF174, which is live now, so it should close on the next clean run. [#8016](https://github.com/popcre/shared-db/issues/8016) is an automatic repack claim that closes itself. [#5886](https://github.com/popcre/shared-db/issues/5886) and [#5602](https://github.com/popcre/shared-db/issues/5602) are standing reports; the 12:52 PM alarm came while DF174 was held, which is cleared. Act only if one is still wrong after a day.

**Held by others, do not take:** [#4253](https://github.com/popcre/shared-db/issues/4253), [#4251](https://github.com/popcre/shared-db/issues/4251), [#4248](https://github.com/popcre/shared-db/issues/4248) and [#4217](https://github.com/popcre/shared-db/issues/4217) (Uma); [#7926](https://github.com/popcre/shared-db/issues/7926) (chat "Fix product naming on new live items"); [#8073](https://github.com/popcre/shared-db/issues/8073) with PR 8075 (chat "Ci improvements Slow SQL tests in shared-db"); [#8076](https://github.com/popcre/shared-db/issues/8076) and [#8077](https://github.com/popcre/shared-db/issues/8077) with PR 8078 (chat "Speed up the live Scraped Properties page"). [#8064](https://github.com/popcre/shared-db/issues/8064) (standard terms) was opened by another chat; check its owner first.

## 7. Constraints and gotchas in force

- Production is read-only by hand; changes go only through the automatic promotion. Query it through the read-only database connector. A refusal is the answer; do not try another login.
- This repo is public: no supplier names, contact details, contract terms, licensed rows or secrets in anything posted.
- Permanent deletion of a record needs Albert's plain yes naming what goes, with a full copy saved first.
- Never push to main, bypass the queue, or weaken a check. A designflow-backend production release needs Albert's yes in the current chat for that exact release; poppim-web's own rules ask for owner approval before merge.
- Message staff only in the shared "+Claude+Albert" group chats, and only when Albert has said to send.
- Linux review runners: never copy the desktop Codex sign-in to them, and never run a Codex sign-out or sign-in on old copied files.
- Work only in your own worktree; never a bare `git stash`.

## 8. Access and environment

- Computer: edge-dev4. GitHub login `u2giants`. Database: the read-only Supabase connector. Teams: the "Albert's Claude" account.
- Credentials: 1Password vault `vibe_coding` only. Swept December 23: no new credential to store.
- Private saved copies for #7835: Albert's Dropbox, folder `ai/shared-db-reversals/7835`. Reversal rows are also in `app.db_data_admin_audit_event`.
- Preview does not hold the same factory records as production, so the DF174 change skipped there, as expected.

## 9. Open questions and risks

- Once the nightly step is on, more than 50 newly missing items at once makes it stop and raise an alert instead of switching them off. Do not raise that limit; review the list.
- PopPIM, PopDAM and a search for DF174's old name were not checked on screen.
- Counts and issue states above go stale within hours.
- Docs pass: the lasting rules from this session are in the business-rules file linked in section 0; nothing else outside this file is known to be stale.

## Part (b). Helper agents, one block each

All are finished and none holds a claim. "Last PR" is the last one from that agent's workspace; earlier ones are linked on each issue.

### CI (agent-ae596925537ca09e2)
- **Asked to do:** #7951, #7947, #7946, #7530, #7566, #7637, #6790, #7965; later #8043.
- **Did:** last PR [#8044](https://github.com/popcre/shared-db/pull/8044) (c47eb72db), proven in a live promotion.
- **Found:** the 1,000-run limit behind #8046.
- **Workspace:** finished, clean, merged; the repo's cleanup tool still holds it as recently used, so let that tool remove it later.
- **Did not do:** the other hidden proofs in #8046, which came up at the end.

### PROMOTION (agent-a308aabb83874142d)
- **Asked to do:** #6797, #7622, #7477, #7081, #6493, #5602.
- **Did:** last PR [#7988](https://github.com/popcre/shared-db/pull/7988).
- **Workspace:** finished, clean, merged; the repo's cleanup tool still holds it as recently used, so let that tool remove it later.
- **Did not do:** #6493 (waits for live proof); #5602 stays open by design.

### DAM (agent-a251ed81e355ef7c1)
- **Asked to do:** #7208, #7169, #7165, #7163, #7065, #7007, #7003, #6815, #6809.
- **Did:** last PR [#7973](https://github.com/popcre/shared-db/pull/7973). None of its issues is open.
- **Workspace:** finished, clean, merged; the repo's cleanup tool still holds it as recently used, so let that tool remove it later.

### HTS (agent-a8ad808b08173d871)
- **Asked to do:** #7914, #7569, #7567, #7571, #7528, #5447.
- **Did:** last PR [#7995](https://github.com/popcre/shared-db/pull/7995).
- **Found:** measurements on #7528; only a first call is slow.
- **Workspace:** finished, clean, merged; the repo's cleanup tool still holds it as recently used, so let that tool remove it later.
- **Did not do:** #7528 (needs a new approach) and #5447 (one evidence item).

### FACTORY (agent-a665effc5207c8315)
- **Asked to do:** #7749, #7576, #7560, #7548, #7618.
- **Did:** [#7979](https://github.com/popcre/shared-db/pull/7979), [#7997](https://github.com/popcre/shared-db/pull/7997), [#7986](https://github.com/popcre/shared-db/pull/7986), all live; four issues closed.
- **Workspace:** finished, clean, merged; the repo's cleanup tool still holds it as recently used, so let that tool remove it later.
- **Did not do:** note 4 of #7560, because applied migrations are never edited; #7548 needed DesignFlow work.

### DFLOW-DB (agent-ab30ef9d9ce735465)
- **Asked to do:** #7091, #7085, #7162, #7552, #7728, #7503, #7760, #7611, #6851, #7926, #4217, #4251, #4253, #4248.
- **Did:** last PR [#7990](https://github.com/popcre/shared-db/pull/7990).
- **Workspace:** finished, clean, merged; the repo's cleanup tool still holds it as recently used, so let that tool remove it later.
- **Did not do:** Uma's four issues, and #7926, which another chat holds.

### LICENSING (agent-a5a57992052f36293)
- **Asked to do:** #7878, #6854, #7835, #3881, #7506, #7496, #2541, #6208, #3298, #7214.
- **Did:** assessments on the issues still open; handed #7835, #6854, #3881 and #7506 to LICENSING-2.
- **Workspace:** finished, clean, no branch, nothing unpushed; the repo's cleanup tool still holds it as recently used, so let that tool remove it later.
- **Did not do:** #7496, #2541, #6208, #3298, #7214, for the reasons on each.

### LICENSING-2 (agent-ad8177fa559a2ea1d)
- **Asked to do:** finish #7835, #6854, #3881, #7506.
- **Did:** the live list in section 3; last PR #8068. The other three issues are closed.
- **Workspace:** finished, clean, merged; the repo's cleanup tool still holds it as recently used, so let that tool remove it later.
- **Did not do:** the CNXFA merge and landing tombstones (Albert's words did not cover them); switching on the nightly step (needs the second read).

### DOCS (agent-a217aed5bf5c53a79)
- **Asked to do:** #6221, #5993, #6999, #5886, #7129 and PR 7614.
- **Did:** retired replaced handoffs; last PR [#7999](https://github.com/popcre/shared-db/pull/7999).
- **Workspace:** finished, clean, merged; the repo's cleanup tool still holds it as recently used, so let that tool remove it later.
- **Did not do:** #7129 (not due before December 24); #5886 is a standing report.

### Review runners (agent-a6e2dc7e43fbfae94)
- **Asked to do:** [ai-devops 3873](https://github.com/popcre/ai-devops/issues/3873), the rejected Codex sign-in on the Linux runners.
- **Did:** repaired after Albert signed the runners in; the issue is closed.

### Factory reminders (agent-a0e34c7352faea2e8)
- **Asked to do:** the DesignFlow half of #7548.
- **Did:** designflow-backend 1102, live; diagnosed the refused uploads.
- **Workspace:** separate copies in temporary storage, clean; everything is pushed, including the abandoned branch of PR 8026.
- **Did not do:** an issue or fix for the Chinese upload message; it was only suggested.
