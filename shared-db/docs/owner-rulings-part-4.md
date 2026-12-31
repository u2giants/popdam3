---
summary: Owner rulings verbatim, part 4 of 4: §6.28–§6.35 (8 sections); section list is in owner-rulings.md.
kind: living
status: current
read-when: a citation of AGENTS.md §6.28–§6.35 or the owner ruling text in that range
---

# Owner rulings and standing decisions (AGENTS.md section 6) — part 4 of 4

> Moved **verbatim** from [`owner-rulings.md`](owner-rulings.md) on 2026-11-11 so no single document exceeds the size budget (documentation upkeep, popcre/designflow-backend issue 391). Nothing was reworded; headings and section numbers are unchanged, and a citation of the original file resolves through the table there.

### 6.28 OWNER RULING — no external reviewer for popcre/shared-db; skip merge-gate assignment when none are working (Albert Hazan, 2026-10-15 and 2026-10-16)

Verbatim from Albert's chat:

> "the new rules say this repo does not get reveiwers anymore" (2026-10-15)

> "if there are no reviewers currently working then skip the merge-gate assignment" (2026-10-16)

> "i allow one assignment to bootstrap that policy onto main" (2026-10-16)

**Effect.** For `popcre/shared-db` only: this repository has no working reviewers (standing premise from the 2026-10-15 quote), so the exact-head approval gate (`scripts/check-exact-head-approval.mjs`) skips the external reviewer APPROVE requirement. This is not a per-run liveness probe. This ruling does not by itself change `--assign-reviewer` (retired by #5409) drawing rules. The exemption is from the reviewer POOL only. Every other required check, the guarded merge lane, the merge lock, and a durable refusal already recorded at the head still bind. One assignment is authorized to bootstrap this policy onto main. The policy is the committed file `config/owner-no-reviewer-policy.json` (schema-1) so the decision is auditable and cannot be toggled by a pull-request author or environment variable. This retires the one-review minimum from §6.27 for this repository only; §6.27 remains the rule for every other repository.

Posted by MiMo chat 0ffe5ebedd0b70ffe on edge-dev

### 6.29 OWNER RULING — a stalled protected-source pull request loses its queue place after one hour (Albert Hazan, 2026-10-21)

Verbatim from Albert's chat (2026-10-21), answering whether the 24-hour stale-place window could be 30 minutes:

> "make it 1hr."

**Effect.** `STALE_PLACE_AFTER_MS` in `scripts/check-pr-source-collisions.mjs` is one hour. An earlier open pull request that edits a protected coordination source forfeits its place to a newer one only when all three conditions still hold: no activity for one hour, failing checks or a main conflict, and a dated `stale-place-nudge:` comment naming the newer pull request. Unreadable signals still mean no skip, and the earlier pull request reclaims its place automatically once refreshed and green. Nudges written with the old `inactive-24h` state still parse; new ones say `inactive-1h`.

Posted by Claude chat 745ea991-2041-4729-8860-ca595c6faf46 on edge-dev

### 6.30 OWNER RULING — the typed OWNER-OVERRIDE production confirmation is standing policy when reviewer tooling fails (Albert Hazan, 2026-10-22 and 2026-10-23)

Verbatim from Albert's chat:

> "don't do a second review for #4430" (2026-10-22, recorded in `plan_ci-speedup.md` §3 from the RLS InitPlan sessions)

> "yes, skip should exist because reviewer tooling keep failing over and over again and prevent us from doing anything." (2026-10-23, to ZCode)

**Effect.** The `OWNER-OVERRIDE <sha>` typed confirmation in `.github/workflows/shared-supabase-migrations.yml` (added 2026-10-22) is standing owner policy, not a one-day exception. When reviewer tooling is failing, skipped or undrawable, an AI dispatcher may confirm a production apply with exactly `OWNER-OVERRIDE <sha>`; the run skips only the automated business-risk gate and records `owner_override` evidence naming the owner, date, exact SHA and ordered allowlist. Every other production gate still binds: exact target pin, exclusive production lock, ordered allowlist, hard blocks, and post-apply live verification. Under §6.23 this is the owner accepting a business risk during a tooling outage, never the owner performing technical review; the automated gate returns the moment a reviewer is drawable. `docs/production-promotion-procedure.md` documents the dispatch procedure.

Posted by ZCode chat unknown on edge-dev

### 6.31 OWNER RULING — scraped submission Properties are 100% canonical (Albert Hazan, 2026-10-26)

Verbatim from Albert's chat (2026-10-26):

> "properties scraped from the submissions sites are 100% canonical. that should also have been well-documented. If these are not in a place you can easily find them, then the place you looked should link to them."

Also restated the same day: "it should be very very well-documented that Paramount=Viacom=Nickelodeon."

**Effect.** Every Property scraped from a Licensor's submission system is a canonical `core.property` under that Licensor, by its exact submission name. It is created if missing and never renamed to a Creative spelling. ColdLion MG06 codes map many-to-one onto submission Properties. Unmatched codes stay unmapped and preserved. Paramount, Viacom and Nickelodeon are the one `VM` Licensor (2026-09-06). Business statement and source locations: [licensing-master-data.md](business-rules/licensing-master-data.md#scraped-submission-properties-are-canonical).

Posted by Claude chat badbd459-aa8b-470f-8959-f31c4cf48e62 on edge-dev

### 6.32 OWNER RULING — on another reviewer error, merge and apply to production without a review (Albert Hazan, 2026-10-26)

Verbatim from Albert's chat (2026-10-26, to ZCode on hetz):

> "if you get another reviewer error, proceed to merge and apply to production without a review"

**Effect.** When governed reviewer machinery errors again (draw refusal, engine failure, or API outage blocking the draw — as on #4772/#4797), the dispatcher stops bounded retries and proceeds: merge the pull request on green CI with the owner override recorded, and confirm the production apply via the standing §6.30 `OWNER-OVERRIDE <sha>` typed confirmation with its evidence trail. This is the owner accepting business risk during a reviewer-tooling outage, never a substitute technical review; every other gate still binds (exact target pin, exclusive production lock, ordered allowlist, hard blocks, post-apply live verification), and the automated reviewer gate returns the moment a reviewer is drawable. A substantive reviewer VERDICT (e.g. REJECT findings) is not a reviewer error and still must be fixed and re-reviewed.

Posted by ZCode chat unknown on hetz

### 6.33 OWNER RULING — user administration lives in DesignFlow PLM (Albert Hazan, 2026-10-28)

Verbatim from Albert's chat (2026-10-28):

> "this should be pulled from the roles set in designflow plm. there should be one place that holds all the user data/permissions/roles. transfer over user settings in all apps (crm, Poppim, DAM) to designflow's. Keep user info in the settings of each app, but it's just a frontend to the true user permissions/roles functionality in dflow"

**Effect.** DesignFlow PLM is the single source of truth for user data, permissions, and roles across all POP applications (CRM, PopPIM, PopDAM/PopSG). Each app's Settings keeps its user card, but that card is only a frontend to DesignFlow's user administration — no application owns a separate role or permission authority. Login does not move: Microsoft SSO through Supabase Auth stays; this ruling is about who owns authorization data, not how anyone authenticates. Whatever DesignFlow's canonical model turns out to be, its authority must land in the shared rows row-level security already evaluates (`app.profile`, `app.user_role`, `app.app_access`) or every app's RLS breaks; *how* it lands there is the Phase-1 ownership contract recorded on the master issue. Master tracking issue: popcre/designflow-backend#250. Cutover plan (read its STATUS table first): u2giants/popdam3 `plan_user_permissions_designflow_cutover.md`. Business-map row: [application-map.md](business-rules/application-map.md).

Posted by MiMo chat unknown on edge-dev

### 6.34 OWNER RULING — DC and WB/HP are properties under Warner Bros (Albert Hazan, 2026-11-01)

Verbatim from Albert, relayed from the PopDAM session (2026-11-01):

> "DC and WB/HP were not left out. they used to (Wrongly) be listed as their own licensors. that was wrong, they are properties under Warner Bros, which is how it is now. document that everywhere it needs to be documented"

**Effect.** DC and WB/HP are not licensors. Their Properties belong to `WB` WARNER BROS, and their Characters resolve through the Warner scrape. Migration `20261101153043` moves their `core.property` rows to `WB`.

Albert confirmed the move of existing rows, verbatim (2026-11-01): "Yes, move them".

**SKU codes stay.** `DC` and `HP` remain valid ColdLion codes and SKU characters 6-7. They resolve to `WB`; the two `core.licensor` rows stay `inactive` so those codes and old history still have a referent. Every prior row is archived in `archive.dc_hp_wb_repoint_20261101`.

Posted by Claude chat 8b15975b-42fa-4ebc-acab-6338808d482a on hetz

### 6.35 OWNER RULING — A claim idle for 10 days may be taken over (Albert Hazan, 2026-11-02)

Verbatim from Albert, relayed to the takeover session (2026-11-02):

> "If a session is idle for 10 days it obviously is not coming back. spin up a nested session to take it over"

**Effect.** A claim with no activity for 10 days does not need its old owner. A successor session first checks for unpublished work, then records the takeover on the claim, quoting this ruling, and releases it. Applied to claim #4723, which held up #5436 and #5079.

**Case notes (#5436).** Items absent from the ColdLion feed are not reached by the import, so a licensor move needs a live count of items left on the old licensor, and a direct fix for the remainder. A data-only migration can end its production run red at post-apply catalog verification although the rows changed: judge it by a live read of the rows and the ledger.

### 6.36 OWNER RULING — the signed contract places OPA Properties under Disney, Marvel or Star Wars; do not re-ask (Albert Hazan, 2026-08-31, reaffirmed 2026-11-12)

**Do not ask Albert this again.** On 2026-11-12, 4:07 PM EST, asked whether the signed Disney contract may decide which studio an OPA Property belongs to, Albert answered:

> "No, we decided this already. read the documentation to find out where and then record it in a more conspicuous place"

The decision is the 2026-08-31 ruling in [licensing-master-data.md, "OPA cannot separate Marvel from Disney"](business-rules/licensing-master-data.md#opa-cannot-separate-marvel-from-disney): the signed contract schedule (K2557) decides Disney versus Marvel, because OPA files Marvel under its `disney` branch. The 2026-09-05 ruling in the same file adds that OPA presence alone proves rights, but not studio.

**Effect.**
- An OPA Property named by an exact franchise-title clause of the contract is placed under that clause's studio. Character mentions inside another clause do not count.
- An OPA Property no clause names stays unplaced (no studio guess from OPA branch, names or source labels) until a clause, direct OPA Star Wars scope, or a separate owner ruling places it.
- Names stay exactly as the submissions site writes them (§6.31).
- Applied by issue #2541 (13 Properties, including DY/MMF (OPA 361)).

### 6.37 OWNER RULING — core.property is ColdLion's Property list, filled daily from the landing (Albert Hazan, 2026-11-12)

Verbatim Albert, 2026-11-12 4:07 PM EST:

> "yes. all 3 should be filled from coldlion via the established path: coldlion to landing table, landing table to the table used by the apps."

Verbatim Albert, 2026-11-12 4:16 PM EST:

> "the long-term property list is settled and it's what's in coldlion right now + a few changes i will ask Jamielynn to make tomorrow"

**Effect.** `core.property` takes ColdLion MG06 codes, names and active/inactive status from `coldlion.merch_group_detail` every day (`plm.sync_core_property_from_coldlion`, migration `20261112232209`, issue #6194). Rows not in ColdLion are untouched and nothing is deleted. Where it conflicts with 6.31 on a ColdLion-coded row's name, ColdLion's name wins; the earlier name stays in the row's metadata.

### 6.38 OWNER RULING — DY/MM, DY/ME and DY/MMF (OPA 361) are separate properties; property 6e40f49b-f363-430e-989d-425dddafafdd is MV/XM (Albert Hazan, 2026-11-13)

Verbatim Albert, 2026-11-13 2:19 PM EST, answering whether Disney OPA "DY/MM" (372) and "DY/MMF (OPA 361)" (361), and "property 6e40f49b-f363-430e-989d-425dddafafdd" (640) and "MV/XM" (1107), are the same properties:

> "1) property 6e40f49b-f363-430e-989d-425dddafafdd is the same property as MV/XM.
> 2) we went over this extensively, document it conspicuously: if a design has only DY/MM in it, it goes under 'DY/MM' which sits under 'DY/MM family (OPA 372)'. if a design has only DY/ME in it, it goes under 'DY/ME' which sits under 'DY/MM family (OPA 372)'. If a design has DY/MM + anyone else in it, it goes under 'DY/MMF (OPA 361)'"

**Effect.**
- **DY/MM only → "DY/MM" (under "DY/MM family (OPA 372)"); DY/MM plus anyone else → "DY/MMF (OPA 361)".** These are separate properties; never merge them or link one to another's OPA property. **DY/ME half superseded by 6.44 (2026-11-25): solo DY/ME is "property d0cffef7-0ad9-4c86-9773-29472b5a393d" > "DY/ME", not under "DY/MM family (OPA 372)".**
- POP's `core.property` MM "DY/MMF (OPA 361)" (nickname "DY/MMF") links to OPA 361, not OPA 372 (corrected in migration `20261113183820`, shared-db#6269).
- property 6e40f49b-f363-430e-989d-425dddafafdd (OPA 640) and MV/XM are one property: POP's XM row keeps its OPA link. **Superseded for property 6e40f49b-f363-430e-989d-425dddafafdd by 6.40 (2026-11-14) — see there; the submissions site scrape wins.**
- Do not re-ask. Applies to the #2541 placement repair on shared-db#6209.

### 6.39 OWNER RULING — No ColdLion Property values are inactivated now; Ilona and Laura decide later (Albert Hazan, 2026-11-13)

Verbatim Albert, 2026-11-13 4:01 PM EST, after a draft sheet for Jamielynn proposed turning off ColdLion MG06 (Property) values:

> "we're not going to inactivate any properties right now. we'll leave that to Ilona and Laura, and maybe revisit in 3 months. document that."

**Effect.**
- No AI session proposes, lists or performs inactivation of ColdLion Property (MG06) values. Do not put a "turn off" / "Inactivate" list for properties in any sheet for Jamielynn or anyone else.
- Whether a property should be turned off is Ilona's and Laura's (Licensing) call. Revisit no earlier than about 2027-02-13, and only if Albert or Licensing raises it.
- A property's use is judged by its items in ColdLion, never by licensor-submission counts (a new license such as STEAL A BRAINROT can have items but no submissions yet).
- Style moves between existing properties are unaffected.

Albert later retired the individual DY/SA property in [§6.47](#647-owner-ruling--retire-misfiled-legacy-mg06-property-dysa-albert-hazan-2026-11-29). [§6.48](#648-owner-ruling--move-sa-under-nasa-coldlion-is-authoritative-fix-mistakes-at-the-source-albert-hazan-2026-11-30) supersedes that retirement.

### 6.40 OWNER RULING — the one-property property 6e40f49b-f363-430e-989d-425dddafafdd half of 6.38 is dropped; the submissions site scrape wins (Albert Hazan, 2026-11-14)

Verbatim Albert, 2026-11-14, after being shown that the OPA submissions site scrape lists OPA 640 "property 6e40f49b-f363-430e-989d-425dddafafdd" and OPA 1107 "MV/XM" as separate entries (separate licensedPropertyIDs and brandPropertyIDs), and being asked whether to treat OPA 640 as an alias of OPA 1107:

> "if it contradicts the submission site scrape drop my one-property property 6e40f49b-f363-430e-989d-425dddafafdd ruling"
> "ask GitHub Support to delete the 15 dead runs"

**Effect.**
- The submissions site scrape is the identity source of truth. It lists OPA 640 and OPA 1107 as separate properties, so they ARE separate shared properties — the one-property property 6e40f49b-f363-430e-989d-425dddafafdd half of 6.38 is dropped. The DY/MM half of 6.38 (DY/MM, DY/ME and DY/MMF (OPA 361) are three separate properties) stands unchanged; the scrape agrees with it.
- Each OPA entry keeps its exact site spelling as its licensor-submission name. Never rename a shared `core.property` row to a different OPA entry's name (that is the error 20261113041225 made).
- The #2541 placement repair on shared-db#6209 creates the missing records and re-points the links accordingly (migration `20261115041745`).
- Also authorized 2026-11-14: file the GitHub Support request to purge the 15 GitHub-locked ghost workflow runs from the 2026-11-11 wedge (issue #6215).

### 6.41 OWNER RULING — core.licensor is the ColdLion MG05 list only; no hand-maintained licensor list (Albert Hazan, 2026-11-15)

Verbatim Albert, 2026-11-15 8:49 PM EST:

> "delete "our own system's licensor list" so no future session can use it. the only thing to be using is the canonical MG05 list we build from what comes in on the API"

**Effect** (issue #6440, migration `20261116124500`).
- The licensor list is ColdLion's MG05 (Licensor) list as it arrives from the API (`coldlion.merch_group_detail`, plus `dflow_prod."merchGroup"` divisions CW001/SP001). Nothing else is a licensor source.
- `core.licensor` stays only as the stable id table every app's foreign keys use. Its single writer is `plm.sync_core_licensor_from_coldlion` (nightly, before the property sync): one row per MG05 code; rows outside MG05 are set inactive, recoverably (`metadata.mg05_retired` keeps the old status), never deleted.
- A trigger refuses every other insert, rename, re-code, status change, delete or truncate. Never bypass it, never set `app.core_licensor_writer` by hand, and never load licensors from a spreadsheet, scrape, chat or memory. A missing or wrong licensor is fixed in ColdLion.
- An MG06 Property's licensor is its MG05 parent's code. Never create MG06 values.

### 6.42 OWNER RULING — ColdLion MG groups are division-specific; licensors come only from CW001/SP001 MG05 (Albert Hazan, 2026-11-16)

Verbatim Albert, 2026-11-16 7:44 AM EST:

> "art themes like Abstract and Animal are the MG05 values for division EH001. MG groups are specific to divisions."

**Effect** (issue #6463, migration `20261117020100`). Refines 6.41: the canonical licensor list is MG05 from the licensed divisions CW001 and SP001 only. Every merchandise-group read filters by division; an MG06 value's MG05 parent is resolved within its own division. EH001 art themes made licensors on 2026-11-16 (DF, RB) are retired as inactive, recoverably.

### 6.43 OWNER RULING — DY/MM and DY/ME: MM is DY/MM alone, new code ME is DY/ME alone, MMF is DY/MMF → DY/MMF (OPA 361) (Albert Hazan, 2026-11-16)

Verbatim Albert ruling, 2026-11-16, as recorded by the coordinator handoff (issue #6208):

> "2026-11-16 (DY/MM and DY/ME): MM = DY/MM alone ("DY/MM"); new code ME = DY/ME alone ("DY/ME"; avoid letters I/L; MN is NB/MN); MMF renamed "DY/MMF" in ColdLion and its licensor-site value is OPA "DY/MMF (OPA 361)"."

**Effect.** Refines 6.38 with ColdLion codes. MG06 `MM` ("DY/MM") is DY/MM alone. New MG06 code `ME` ("DY/ME") is DY/ME alone; codes avoid the letters I and L, and `MN` is already NB/MN. MG06 `MMF` is renamed "DY/MMF" in ColdLion (a ColdLion change, not a shared-db write) and maps to licensor-site value OPA "DY/MMF (OPA 361)".

### 6.44 OWNER RULING — solo DY/ME goes under "property d0cffef7-0ad9-4c86-9773-29472b5a393d" > "DY/ME"; the "DY/MM family (OPA 372) > DY/ME" placement is deleted (Albert Hazan, 2026-11-25)

Verbatim Albert, 2026-11-25 3:59 PM EST, asked whether solo DY/ME art goes under "DY/MM family (OPA 372) > DY/ME" (6.38) or "property d0cffef7-0ad9-4c86-9773-29472b5a393d > DY/ME":

> "'property d0cffef7-0ad9-4c86-9773-29472b5a393d > DY/ME'. delete the 'DY/MM family (OPA 372) > DY/ME' decision."

**Effect.** Solo DY/ME art (ColdLion MG06 `ME`) is submitted under the Disney OPA root property **"property d0cffef7-0ad9-4c86-9773-29472b5a393d"**, character **"DY/ME"** — never under "DY/MM family (OPA 372)". This replaces the DY/ME half of 6.38 and the "under DY/MM family (OPA 372)" wording of 6.43. DY/MM alone ("DY/MM family (OPA 372)" > "DY/MM") and DY/MM plus anyone ("DY/MMF (OPA 361)") are unchanged. The database already carries this path (migration `20261204000500`); no data change.

### 6.45 OWNER RULING — every licensor's approval / submission number is the BA#, under its own name (Albert Hazan, 2026-11-27)

Verbatim Albert, 2026-11-27 1:33 PM EST: "not every licensor calls their approval numbers Brand Assurance # (BA#). disney, marvel, and star wars/lucas call it "Disney Ref", WB's approval sheet doesn't even name the field, it just puts the number in a box on the pdf (one example is S1459335 ). NBCUniversal, peanuts, sesame street, wildbrain/strawberry shortcake call it 'project number'. Paramount (Viacom, Nickelodeon) calls it "component #". Sega calls it "submission #". Coca Cola calls it just 'item;'. Aardman doesn't call it anything, just puts a 5-digit number before our SKU# on the sheet. Paul Frank calls it "Article SKU". WWE used to call it "Submission Number" now they call it "Submission Reference"." 1:41 PM EST: "One Piece uses our SKU#." 1:55 PM EST: "Zag is a defunct license. disregard it."

**Effect.** Business topic: [product-development-workflow.md § Licensor approval / submission number (BA#)](business-rules/product-development-workflow.md).

### 6.46 OWNER RULING — DesignFlow is authoritative for the BA#; it pushes to ColdLion and never pulls from it (Albert Hazan, 2026-11-27)

Verbatim Albert, 2026-11-27 2:04 PM EST: "WE (designflow) are the authoritative source for submission/approval/BA numbers. and we should not be pulling from coldlion, we push to them." and "change the code so that we don't push blank BA#s".

**Effect.** DesignFlow's BA# is the record; ColdLion's `brand_assurance_no` is a downstream copy. Inbound ColdLion syncs must not overwrite DesignFlow's BA#, and a blank DesignFlow BA# is not sent to ColdLion. Same business topic as 6.45.

### 6.47 OWNER RULING — retire misfiled legacy MG06 property DY/SA (Albert Hazan, 2026-11-29)

Verbatim Albert, 2026-11-29 10:24 PM EST, after being shown that ColdLion MG06 code `SA` under `DY` (`core.property` `99bbe795-2528-4260-9ec2-ceaa31ce0c80`) cannot match any Disney submissions property and holds misfiled non-Disney items with zero Disney style-guide files, and asked whether to move it or retire it:

> "retire it"

**Effect** (popcre/shared-db#2541, migration `20261225152503`, PR #7271; **superseded 2026-11-30 by 6.48**).
- `core.property` row `99bbe795-2528-4260-9ec2-ceaa31ce0c80` (`DY` / `SA`) is set `inactive`, with `metadata.owner_ruling.status = 'inactive'` and an immutable row recorded in `core.taxonomy_owner_ruling`.
- `plm.sync_core_property_from_coldlion` does not reactivate any `inactive` property while its `metadata->'owner_ruling'->>'status' = 'inactive'`, even if ColdLion still carries the MG06 code active (refining 6.37 and adding an owner-retired exception to 6.39).
- **Limit:** Only the nightly ColdLion sync is guarded; manual changes via `api.db_data_admin_set_property_status` are not blocked and do not re-apply the ruling.
- **Reversal:** Clear `metadata.owner_ruling.status` (or set it away from `'inactive'`) so the next ColdLion sync resumes controlling status.

### 6.48 OWNER RULING — move SA under NASA; ColdLion is authoritative, fix mistakes at the source (Albert Hazan, 2026-11-30)

Verbatim Albert, 2026-11-30 9:35 AM EST, after being shown that ColdLion carries `SA` active under `NA` (NASA) on all 38 items and only DesignFlow's old hierarchy had placed `SA` under `DY`:

> "move it under NASA. coldlion is authoritative. If there's a mistake in coldlion i want to correct it at the source"

**Effect** (popcre/shared-db#2541, migration `20261225152908` re-issuing retired `20261225152808`; supersedes 6.47).
- `core.property` row `99bbe795-2528-4260-9ec2-ceaa31ce0c80` (`SA`) and its misfiled `DY` child rows (`plm.item`, `public.style_groups`, `public.assets`, `plm.property_import`, and `dflow_prod."merchGroup"`) are moved to licensor `NA` (`d8e7cc3b-42ea-40c6-a0c6-911b51a6ae13`) and `SA` is restored to `active` matching ColdLion, with `metadata.owner_ruling` cleared.
- `plm.sync_core_property_from_coldlion` is restored to pure ColdLion active/inactive status authority (reverting the `owner_ruling.status = 'inactive'` override from 6.47). Mistakes in ColdLion are corrected inside ColdLion itself, not overridden in Supabase.


### 6.49 OWNER RULING — ignore ColdLion production milestones; DesignFlow tracks production (Albert Hazan, 2026-12-02)

Albert's exact words, 2026-12-02 8:26 PM EST, after hearing that the production-milestone table was empty in production:

> "i don't know what milestone data is, but if it has to do with tracking the production process, that is defunct. we now do that natively in designflow"

He confirmed at 8:29 PM EST: "document somewhere that milestones from coldlion should be ignored going forward".

**Effect** (popcre/shared-db#7378):
- Production milestone data from ColdLion is no longer used. That includes `plm.prod_order_milestone_schedule` and anything fed into it from ColdLion. Do not import it, do not fill it, and do not treat an empty table as a bug.
- To track production progress, use DesignFlow PLM's own production tracking.
- Oracle's read rule on the table stays harmless. Do not build reports, checks, or Oracle answers on it.

### 6.50 OWNER RULING — live licensor submissions site outranks ColdLion MG06 and old approval PDFs (Albert Hazan, 2026-12-04)

Albert initially said at `2026-12-04 6:25 AM EST` (`#6208`) to *"update all 112 in ColdLion to match the approval PDFs. document this"*, then corrected that ruling at `2026-12-04 7:50 AM EST` verbatim:

> "i made a mistake. our canonical rule is that the MG06 (property) values should match what the licensor submissions site says."

**Effect** (`popcre/shared-db#6208`; reaffirms October 11 `#2541`, `6.31`, `6.40`, `#2703`, and `6.48`):
- The live scraped licensor submissions site (including current compliance and selectability) is always the canonical authority for MG06 Property values — never an old approval PDF by itself, and never the retired November 12 specificity heuristic.
- Any ColdLion MG06 value that is non-compliant or not selectable on the live submissions site (41 Disney/Marvel styles on `#6208`) must move to the compliant submissions-site Property using the division's active MG06 code.
- When both ColdLion's current Property and an item's approval PDF name valid, compliant live submissions-site Properties (the remaining 66 styles on `#6208`), an old PDF does not automatically override ColdLion; choosing between valid compliant options requires an owner or licensing decision.

### 6.51 OWNER RULING — Property names stay out of public projects; use ID numbers (Albert Hazan, 2026-12-29)

Albert's exact words, 2026-12-29, about Property names in public GitHub projects:

> "Github takes it down for IP infringement. what's the other way to do this?"

He was then asked (question 188): "Shall we keep Property names only in our private GitHub project, and use ID numbers for them in the public ones?" His answer:

> "Q188: A"

Answer A, as he was shown it: "Yes. New notes use ID numbers from now on, and names in the present public files are moved out step by step."

**Effect:**
- **New text** in any public POP repository (files, issues, pull requests, comments, commit messages) names a Property by its `core.property` id, or by its ColdLion code together with the licensor's code. The name itself goes only in a private repository; licensor data belongs in the private `u2giants/licensor-source-data`.
- **Existing files** are cleaned step by step. Until a file is cleaned, do not copy names out of it into new public text.
- **Reading a cleaned file:** `XX/YY` is the licensor's ColdLion code and the Property's ColdLion code; `property <uuid>` is a `core.property` id, used where the Property has no code. Look the name up in the database. Inside a quotation the code stands for the name the speaker used. `DY/MM family (OPA 372)` and `DY/MMF (OPA 361)` add the Disney submission site's own id where two of its options share a code. The original files are in the private `u2giants/licensor-source-data`, folder `public-repo-originals/`.
- **Unchanged:** this repository stays public (6.7). Licensor names may be used. Names still belong in the applications and the database; this ruling is about public repositories only.
- **Old text stays (Albert Hazan, 2026-12-30, question 207: "Q207: A").** Answer A, as he was shown it: "Keep only the present files clean. Leave old discussions and old versions." Do not edit old issues, pull requests or comments, or rewrite git history, to remove single names.
- **One exception (Albert Hazan, 2026-12-30, question 212: "Q212: A").** He approved a separate, one-time clean-up. Its scope and steps are recorded only in the private `u2giants/licensor-source-data`. For that clean-up only, it replaces the instruction in [6.7](owner-rulings-part-2.md) not to rewrite this repository's history. Only the session assigned to it may carry it out.
- **Supersedes** the part of [6.7](owner-rulings-part-2.md) that let the Disney property and character list stay here, and Albert's 2026-08-29 statement that names of properties are not private data. It extends to every licensor the Paramount limit in 6.13-A.
