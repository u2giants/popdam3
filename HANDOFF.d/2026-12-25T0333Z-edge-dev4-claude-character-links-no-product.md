---
issue: 2175
status: OPEN
owner: Claude chat 29e3d9b7, "Investigate the 2,539 suspect character names" (has item 4 since December 24, 2026, 10:47 PM EST)
---

# Character links missing on files tagged before they belong to a product

## 0. Business decisions only the owner can make

None now. One rule if it comes up: start no paid tagging run for this without Albert's yes. The next step below needs no paid run.

Already settled, do not re-ask (all December 24, 2026): moving the character links to the table PopDAM reads (Q50, Q75), the search answer-key edit (Q78), and the cross-licensor corrections (Q83, Q86).

## 1. What this application is

PopDAM is POP Creations' internal library of design files, used by designers and sales staff to find artwork. POP makes licensed products, so files are filed by product, licensor (the brand owner), property and character. An AI "tagger" looks at each picture and saves tags, including the characters it sees.

- Code: https://github.com/u2giants/popdam3. The tagger is a Node worker on Railway; the web app is React.
- Data: one shared Supabase database, whose structure belongs to https://github.com/popcre/shared-db.

Terms: a *product* is a row in `style_groups`; a *file* is a row in `assets`; a *character link* is a row in `public.asset_characters` (file id + character id), which search and the character filter read. `public.asset_licensor_characters` is the older interim table, being retired.

## 2. What we set out to do, and why

The session closed four issues about character links: https://github.com/u2giants/popdam3/issues/680, https://github.com/u2giants/popdam3/issues/797, https://github.com/u2giants/popdam3/issues/1193 and https://github.com/u2giants/popdam3/issues/1313. The last check on 1313 looked at 25 newly tagged files, and that check turned up the leftover described here.

## 3. Current state

- All four issues are closed. Code is merged and live: https://github.com/u2giants/popdam3/pull/2072. Plan closed in https://github.com/u2giants/popdam3/pull/2226.
- The check, December 24, 2026, about 6:42 PM EST: 25 files, 0 rows in the interim table. 12 had a licensor; every one of those showing a character had its link. 13 were in no product and had no licensor; 6 of those show a character and have no link.
- The rule is recorded in https://github.com/u2giants/popdam3/blob/main/docs/SCHEMA.md, section 2.6 (added by the same pull request as this file).
- **Taken by chat 29e3d9b7, December 24, 2026, 10:47 PM EST; read its result on #2175 before doing section 6:** finding out whether such files get their links once they join a product. Nothing is half-done.
- Nine rows remain in the interim table on purpose. They go when https://github.com/popcre/shared-db/issues/8187 drops the table.
- **Not started, no owner:** https://github.com/popcre/shared-db/issues/8187 (ready: retire the interim table) and https://github.com/popcre/shared-db/issues/8188 (two licensors have no character records, so their files cannot get links). Each issue holds its full brief. Load the `shared-db-change` skill first.

## 4. What did not work

- Treating the 6 files as lost saves. It looked like the fault #1313 fixed, but the save is fine: the links are never proposed.
- Expecting the interim table to show the gap. It has no rows for these files either.
- Changing production data without the owner's exact words. The `production` gate of `ai-task-gates` refuses it, correctly. Ask first, and run from a clean worktree.

## 5. Root causes and key findings

- `addNamedCharacters` in https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/ai-tagging-shared.ts returns early when neither the file nor its property gives a licensor. Names are matched only within one licensor, so that the same name under two licensors is never confused. Keep that rule.
- Links are written in https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/ai-tagging.ts, which upserts the new links and then deletes stale ones. A search of the worker and edge functions on December 24 found no other code that adds links. So a file most likely gets links later only by being tagged again. This was read in code, not tested on data.

## 6. Exact next steps

1. Read the newest comments on https://github.com/u2giants/popdam3/issues/2175, in case another session took this. *You'll know it worked when* no comment claims item 4.
2. Read-only on production, count files whose saved AI result names a character, that now have a licensor, that have no `asset_characters` row, and that were last tagged before they joined the product. *You'll know it worked when* you have a count and have looked at the pictures of a sample.
3. If the count is zero, or tagging runs again when a file joins a product, say so on #2175 with the evidence. *You'll know it worked when* item 4 there is answered.
4. Otherwise, make the smallest fix: when a file gains a licensor, look up its already saved character names again. This needs no new AI call. Add a test for a file with, and a file without, a licensor. *You'll know it worked when* a file that joins a product gains the right link on production, and a file with no licensor still gets none.
5. Close #2175 once its other items are done too, and delete this file in that pull request.

## 7. Constraints and gotchas

- Public repository: no product numbers, licensed character names or licensed file names in issues, commits or pull requests.
- Branch and pull request only. Reviews are advice. Read https://github.com/u2giants/popdam3/blob/main/AGENTS.md first.
- Database structure changes go through shared-db. Save the old rows before any data change.
- Never ask Albert which character a picture shows; use the picture and the licensor scrapes.

## 8. Access and environment

- Supabase production is readable with the credential "Supabase CLI Personal Access Token" in the 1Password vault `vibe_coding`, passed by reference through `op_run`. Never print it.
- GitHub works through `gh`. Sign posts with `$AI_GH_SIGNATURE`.
- Private backups and evidence for the link moves are in Albert's Dropbox, folder `ai/popdam-character-links-2026-12-24`. Start with its README. Keep the folder.

## 9. Open questions and risks

- Unknown: how many files are affected, and whether they are tagged again when they join a product.
- Risk: looking names up before the product's licensor is right would link the wrong licensor's copy of a character. That is how 96 links went wrong in November (see #2175). Do the lookup only after the licensor is settled.
- Decision, December 24, 2026: matching stays within one licensor.
