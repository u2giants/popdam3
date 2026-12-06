---
issue: 6208
status: OPEN
repo: popcre/shared-db
---

# MG06 / Jamielynn sheets (#6208): remaining tail

Written 2026-12-06 on edge-dev3 by Claude (consolidation before the machine is reinstalled as Windows 11).

## Goal
Finish the ColdLion MG06 (licensed Property) clean-up that Jamielynn (who edits ColdLion) applies from sheets Albert sends her, and prove it live. MG06 values must match what the licensor submissions sites say (owner ruling 6.50 as amended 2026-12-04).

## Done when
The 41-style Marvel sheet is applied in live ColdLion and verified, the remaining owner questions below are answered or explicitly parked, and #6208 is closed with live proof.

## Current verified state (2026-12-06; latest #6208 comment 2:47 PM EST)
- #6208 is OPEN. Most of the 2026-11-17/19 handoffs' work is done: Mickey/Minnie clean-up (ME "Minnie & Me" created; MMF = "Mickey Group"; MM = "Mickey Mouse") applied by Jamielynn and verified live 2026-11-17/18 (242 of 244 style moves done by 11-18; the last two done since); the whole Harry Potter sheet applied; MM/ME/MMF site paths live in production `core.property` (PRs 6570, 6577); nightly production item refresh runs as Cloud Run job `popcre-item-header-sync-prod` at 2:00 AM EST (designflow-data-syncing PRs 145, 149); production comparison with live ColdLion matched after the paging fix (data-syncing #167).
- Live check 2026-12-06 2:40 PM EST: all 27 CW001 item moves, 5 of 7 step-1 fixes (2 faux books dropped by decision), all 7 MG06 moves, NASA off and 7 of 8 duplicate switch-offs are done in ColdLion and `dflow_prod` matches.
- Revert bug fixed and live: saving an item in DesignFlow used to push stale MG codes back to ColdLion; fixed by designflow-item-master PRs 296/297/298 (production revision popcre-item-prod-00066-krb).
- 2026-12-04 rulings (Albert): first "update all 112 in ColdLion to match the approval PDFs" (rule 6.50), then corrected: "our canonical rule is that the MG06 (property) values should match what the licensor submissions site says", then "they're supposed to match a scrape value. if they do, then nothing needs to be done". Result: 71 of 112 styles need nothing; 41 Marvel styles must move: 37 CW001 Venom VN to Spider-Man SP, 2 SP001 VN to SP, 1 CW001 VN to Marvel Games GM, 1 CW001 Wolverine WR to X-Men Classic XM. Sheet `For Jamielynn - ColdLion MG06 changes (41 required styles) - 2026-12-04.xlsx` is in Albert's Dropbox `ai/`. It is not confirmed that Albert has sent it or Jamielynn applied it. Rulebook PRs: shared-db #7487, #7488 (check merged).
- Separate, owned elsewhere: CW001 N-W re-coding and designflow-item-master #375. See item-master handoff `HANDOFF.d/2026-12-06T1941Z-edge-dev3-claude-close-nested-cw001-recode.md` (sandbox-albert). Do not duplicate.
- #2541 (curated MG06 = submission Properties) is OPEN: 262 of 287 active coded properties linked directly to submission portals as of 2026-11-30; 25 unlinked belong to 10 licensors with no portal.

## Remaining steps, in order
1. Put to Albert in one plain message: has the 41-style sheet gone to Jamielynn; also Toy Story (below) and anything else in the "open owner questions" list.
2. After Jamielynn applies the 41 moves: re-read live ColdLion items (`/items?companyCode=EDGEHOME&itemNo=...`) and `dflow_prod."itemHeader"` read-only; post the proof on #6208 and tick the live-proof box. Do not start before Albert says she is done; otherwise check ColdLion weekly.
3. Open owner questions carried from the 2026-11-17/19 handoffs (unverified whether answered; check #6208 first): (a) Toy Story: "Toy Story 4" (TS) holds 119 styles, plain "Toy Story" (TY) unused: do non-TS4 styles move to TY? (b) Disney Classic Characters (CP) inactivation is on hold per the 2026-11-13 ruling (no property inactivations for ~3 months; Ilona and Laura revisit about 2027-02); 16 CP leftovers stay on CP per the 2026-11-17 ruling. (c) The email to Uma about merchGroup functions (Dropbox `ai/email-to-uma-merchgroup-functions-2026-11-12.md`) is probably moot: Uma delivered the repair and nightly sync (issue #103 closed 2026-11-24). (d) Optional, low priority: load the 254 found Mickey/Minnie submission PDFs (`mickey-minnie-missing-pdfs/found.csv`) into `plm.licensor_submission_pdf` through the u2giants/licensor-source-data pipeline.
4. Close #6208 when 2 and 3 are settled.

## Traps and learnings
- MG06 values are never created by us: they all come from ColdLion; a missing one goes to Albert to ask Jamielynn (owner 2026-11-13). No MG06 inactivation lists (ruling 6.39).
- ColdLion is authoritative for merch groups; never write MG codes, tree or item status in DesignFlow or shared DB. ColdLion only, via Jamielynn's sheets. Never regenerate a sheet Albert edited.
- Style number code can differ from the group code (BACK TO THE FUTURE: mg_code BTF, ItemNoCode BF): join on `core."merchGroup"."ItemNoCode"` style where relevant. Several parents can share a code; look up by division, type, code and category with the parent tree (`dflow_prod."merchGroup".parent_id`); ColdLion's `/merchGroupDetails` has no parent and rejects page/size.
- Production reads only: `BEGIN READ ONLY` per transaction on the 6543 pooler, never session `SET`. EDGEHOME only; never edit UCI records.
- Jamielynn creates her own new code numbers; verify by meaning (division/MG01/MG02 + description), not by exact code number.

## Source handoffs replaced
- `2026-11-17T1325Z-edge-dev3-claude-close-nested-mg06-jamielynn.md`
- `2026-11-19T1910Z-edge-dev3-claude-close-nested-mg06-coordinator-2.md`
- Superseded and absorbed as history only: `2026-11-11T2210Z-...-mg06-site-path-and-merchgroup-fix.md`, `2026-11-11T2216Z-...-mg06-coordinator-prompt.md`, `2026-11-12T2052Z-...-opa-submission-properties.md` (all shared-db/HANDOFF.d).

## Windows notes
- Dropbox `ai/` is reached through the Windows Dropbox folder, not `~/Dropbox/ai`. Local backups in `~/backups/jamielynn-sheets-2026-11-17` on edge-dev3 are lost on wipe; copy out if needed.
- ColdLion calls: key via `op_run` (1Password `vibe_coding`, "Coldlion ERP API key x5.coldlion.com").

## Next-session prompt
```
Repo: popcre/shared-db (fresh worktree under C:\repos). Read HANDOFF.d/2026-12-06T1955Z-edge-dev3-claude-mg06-6208-tail.md on the GitHub default branch (main); no chat context is assumed. Issue: https://github.com/popcre/shared-db/issues/6208 (read its latest comments first). First action: ask Albert one plain-English question: did he send Jamielynn the 41-style Marvel sheet ("For Jamielynn - ColdLion MG06 changes (41 required styles) - 2026-12-04.xlsx") and has she finished. If yes, verify live read-only and post proof; if not, do nothing in ColdLion.
```
