#!/usr/bin/env python3
"""Validate a fail-closed production migration allowlist and dry run."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.request

from migration_derivation import (
    DerivationError,
    DerivationRefusal,
    assert_derivation_bases,
    declared_bases,
    parse_overrides,
)

VERSION_RE = re.compile(r"^\d{14}$")
REMOTE_TABLE_RE = re.compile(r"^\s*(?:\d{14})?\s*\|\s*(\d{14})\s*\|")
MIGRATION_LINE_RE = re.compile(r"^\s*(?:[•*\-]\s*)?(\d{14})_[^\s]+\.sql\s*$")
# Versions the general production lane refuses outright.
#
# There are TWO opposite kinds of block here and they must never be confused.
# The rationale for the original blocks was once lost entirely and had to be
# recovered by archaeology (PR #407,
# docs/hard-blocked-migrations-dossier-20260802.md). One line of reason per
# entry, permanently, so that never happens again.
#
# UNBLOCKED 2026-08-04 by owner ruling (Albert Hazan), AGENTS.md section 6.8 --
# all four together, bundled with the negative test below and the whole-batch
# preflight closure check. NEVER unblock a HARD_BLOCKED ColdLion version on its
# own: a lone unblock hands a half-composable batch to a forward-only lane.
#   20260726030000  ColdLion phase 4, approved 542-link machinery.
#                   Blocked 2026-07-27 (PR #259) pending owner sign-off of the
#                   ColdLion cutover -- a process gate, never a defect.
#                   Unblocked 2026-08-04: the owner signed off (AGENTS 6.8).
#   20260726031000  Phase 4 empty-input guard correction. Same gate, meaningless
#                   without 20260726030000. Unblocked 2026-08-04 (AGENTS 6.8).
#   20260726032000  Phase 4 REVOKE of browser-role EXECUTE. A security
#                   improvement; blocked only because it is meaningless before
#                   20260726030000 exists. Unblocked 2026-08-04 (AGENTS 6.8).
#   20260726180000  ColdLion phase 6 parallel-run. Creates plm.taxonomy_sync_alert
#                   and plm.taxonomy_parallel_observation, which 20260727221500
#                   and 20260728134500 need at DDL time (42P01 otherwise). Same
#                   process gate. Unblocked 2026-08-04 (AGENTS 6.8).
#
# STILL BLOCKED, PERMANENTLY -- these two are a different animal. They are
# already applied to production and are listed to stop anyone re-running a known
# mistake. Do not "tidy" them out of this set.
#
# PROVENANCE OF "already applied", stated so nobody launders it into a fact I
# checked. The agent that unblocked the four (2026-08-04) was forbidden to read
# production and did NOT verify this itself. It rests on two independent
# production ledger reads recorded on 2026-08-02:
#   - docs/production-migration-lane-design-20260802.md section 3.2, whose
#     ledger query over all six versions returned only 20260724030000,
#     20260726190000 and 20260726200000; and
#   - docs/hard-blocked-migrations-dossier-20260802.md section 7, "20260726190000
#     and 20260726200000 are applied; the other four are not".
# Re-verify against the live production ledger before any promotion. If either
# ever turns out NOT to be applied, that changes the count in AGENTS.md 6.8 and
# this set must be revisited before anything is promoted.
HARD_BLOCKED = {
    # #5932 stranded-recovery (Muse ruling stranded-recovery-ruling-20261113):
    # superseded by later applied reissues; retire permanently per ruling
    # condition 1.5 (function-body regression trap). The executable SQL is
    # owned by the named live replacement; never apply these originals.
    "20261030125352",
    "20261030190639",
    "20261101065326",
    "20261101161640",
    "20261102155541",
    "20261101074415",
    # #6261 review-fix: wrong derived-from base (20260825124200 does not define
    # replace_asset_ai_tag_result); corrected replacement 20261115022307 has
    # derived-from: 20260825165139. Preview-only (run 43477670482).
    "20261113162637",
    # #6261 review-fix: duplicate owner of replace_asset_ai_tag_result;
    # surviving version is 20261115022307.
    "20261101212654",
    # #5932 stranded-recovery: stranded-already-on-preview; reissued as
    # 20261113160920 with byte-identical executable SQL.
    "20261101125528",
    # UNBLOCKED 2026-11-15 (issue #6209, owner goal: deliver 20261112225250
    # itself to production). The block's reason was the wrong taxonomy links:
    # with 20261115041745 applied (live 2026-11-15) every one of the 528 chains
    # name-matches, so this file's rename branch is inert and its post-condition
    # passes 528/528. Verified read-only against the production ledger.
    # #2541: PR #6227 fix-forward would rename ColdLion-curated rows back to OPA
    # labels; superseded by 20261113203533.
    "20261113041225",
    # #2541: left OPA 372 linked to Standard Characters (finding #6291); superseded by 20261115015656.
    "20261113203533",
    # #6433: preview evidence predates its merge; gate refuses it permanently. Reissued 20261204000300.
    "20261116013153",
    # #6263 stranded: byte-equivalent reissue 20261115024204 is applied in production.
    "20261113174422",
    # #6317 stranded: its #2541 outcome is live via applied 20261115041745 (finding #6324).
    "20261115015656",
    # #2326 index twins: originals fail deterministically (record alias out of scope,
    # name[] = text[]); reissued as 20261204000000/000100/000200.
    "20261117020001",
    "20261117120000",
    "20261118020001",
    # #6657: #6655 would revoke the authenticated ColdLion triage contract.
    "20261218062459",
    # #5932 stranded-recovery class B: derived-from retired base 20260814223552;
    # intervening changes (20260825010603, 20260825031841) modify the function
    # between the retired base and superseding base 20260825124200, so the
    # --derivation-override is refused (ruling condition 2.2); re-derived as
    # 20261113162637 with corrected derived-from: 20260825124200.
    "20261101192220",
    # #5932 stranded-recovery: Disney side rows; reissued as 20261113191352
    # with byte-identical executable SQL.
    "20261102012258",
    # #5932 stranded-recovery finish: unapplyable reissue of the side rows --
    # byte-identical SQL whose edge insert collides on the current-claim key
    # wherever the original already wrote the rows (23505). Superseded by the
    # tolerant fix-forward chain ending at 20261202120000; carries a stale "-- Version:
    # 20261113191352" header from its re-reserve rename. Never apply.
    "20261113223432",
    # #5932 stranded-recovery finish, second hop: 20261119010000 (merged PR #6335)
    # cured the 23505 edge collision but failed its post-merge preview rehearsal
    # (run 43925994714, SQLSTATE P0001) at the associations insert --
    # core.require_direct_support_for_canonical_edge refused pairs whose only
    # CURRENT edge for the issue is not a direct_source_assertion. Superseded by
    # 20261202120000, which filters the associations insert to CURRENT direct
    # assertions. Never apply.
    "20261119010000",
    # #5932 stranded-recovery finish, third hop: 20261119200000 (merged PR #6495)
    # cured the associations refusal with a guard-mirroring EXISTS filter but never
    # applied anywhere -- it lost three backdate tip races against main's evening
    # stamps and its live copy was re-stamped as 20261202120000 when review finding
    # #6496's fixes landed. Never apply; the re-stamp owns the rows.
    "20261119200000",
    # #5950: parked 20261106214905 (PR #5913) declared derived-from:
    # 20261015132149, a retired stamp held by no preview or production ledger,
    # so the issue #1608 base-absent derivation gate blocked its preview
    # applies (runs 42309935289, 42311124480) and automatic promotion parked
    # it. Only forward replacement 20261108195205 (claim #5971) may apply;
    # never apply this version.
    "20261106214905",
    # #5758: one-shot coldlion.change_log rotation for the 2026-11-06 10:00 PM EST
    # slot (PR #5929, re-issued from #5885's 20261106152843). The promotion queue
    # lost every tip race and the slot closed before it reached production; the
    # body schedules nothing after 02:55 UTC 2026-11-07, so a production apply
    # would be inert. The weekly job 20261106021547 (live in production) runs the
    # rotation. Preview holds this version from run 42298839910, so the file
    # stays to keep source truth aligned with that ledger.
    "20261106205842",
    # #5747/#5863: renamed-file source PR #5862 can never promote; successor 20261106095531.
    "20261106092127",
    # #5747: preview-only tags-sync file with a wrong derived-from base; fix-forward successor carries it.
    "20261106040512",
    # #5850/#5747: preview-only; per-document advisory locks can exhaust the lock table.
    "20261106060723",
    # #5747/#5856: preview-only fix-forward parked by pre-apply refusals; re-issued as 20261106072548.
    "20261106062730",
    # #5683: failed target-specific witness admission; immutable source must never replay.
    "20261105142616",
    # #5622: immutable preview-applied health files; pending production blocking builds retired.
    "20261105073854", "20261105073903", "20261105073911", "20261105073920",
    # #5592: unsafe original and preview-only ambiguous-artifact predecessor.
    "20261104214842",
    "20261105035926",
    # #3869: production uses reviewed successor4735; preserve historical SQL/preview ledgers.
    "20261022221940",
    "20261023014911",
    "20261005025111",  # #2176 immutable slot7 REVISE; never-installed source retired.
    "20261001122410",
    # #2508: replaced originals; immutable successor provenance and live ledger verified.
    "20260914061331",
    "20260930212107",
    "20261007143431",
    # #4060: merged PR4063 carries no PR-owned evidence pair, so its production
    # risk review cannot bind. Preview applied it. Claim4062 was reissued; only
    # forward replacement 20261009064439 may apply.
    "20261007232712",
    "20261008160444",
    "20261009040550",
    # #5026: merged PR5910 carries no PR-owned evidence pair, so the DesignFlow
    # release observer cannot bind it. Claim5909 reissued as claim5943; only
    # forward replacement 20261108135128 may apply.
    "20261106174810",
    # #3890: preserve applied historical ledgers; only the governed forward release may promote.
    "20261006203846",
    # #2874: merged PR3707 has an immutable production-risk REVISE; preview
    # applied the original. Claim3704 was atomically reissued, retaining this
    # file and preview ledger. Only complete replay-safe 20261006235109 may apply.
    "20261006211240",
    # #3911: PR #3913 merged-stranded original. Preview applied it, but its
    # production risk sign-off review recorded a durable refusal on the merged
    # head. Never apply it; promote only forward replacement 20261002222102.
    "20261002204050",
    # #3947: PR #3957 merged-stranded original. Preview applied it, but its
    # merged head f8b8b321 carries two immutable DeepSeek REVISE verdicts
    # (slots 12 and 13) and no disregard path exists for readsRepository:true
    # verdicts, so it can never be promoted. Never apply it; promote only
    # forward replacement 20261007190954.
    "20261007020907",
    # #3947: PR #4047 merged-stranded first forward replacement. Its merged head
    # e35c1ecde901b55e7ed3a343da685d5f2c4c7a37 carries a durable StepFun REVISE
    # (slot 3) that a merged head cannot answer. Never apply it; promote only
    # second forward replacement 20261008001142 (itself retired;
    # promote third forward replacement 20261008005647).
    "20261007190954",
    # #3947: PR #4061 merged second forward replacement. Its PR carries no
    # PR-owned agent work contract evidence pair, so the production-risk fence
    # review can never be recorded on it. Never applied anywhere; promote only
    # third forward replacement 20261008005647.
    "20261008001142",
    # #2873: PR #4077 merged-stranded original. Preview applied it, but its
    # merged head ff27e2ed carries a durable DeepSeek slot-3 REVISE on its
    # production-risk sign-off. Never apply it; promote only re-runnable
    # forward replacement 20261008025618 (20261008022846 is itself retired).
    "20261008014009",
    # #2873: PR #4079 merged first forward replacement. Its post-check refuses
    # Supabase's implicit creator membership, so it rolled back on preview and
    # never applied anywhere. Promote only 20261008025618.
    "20261008022846",
    # Issue #2478: retain both historical files and any applied preview ledger.
    # Only a fresh governed claim-2745 reissue may promote these definitions.
    "20260911212849",
    "20260917112129",
    # #2741: preview applied an older body under this timestamp. Preserve that
    # ledger/file history, but promote only the complete forward replacement.
    "20260906222338",
    # #2439 merged-stranded original. Preview applied this version, but its
    # producer checked out 53937748ee2b8fdba2ada40a79219f4d62d02f77 and used
    # different lane-manager bytes than current main, so the production
    # business-risk gate correctly refuses its evidence. Preview already holds
    # the version, making a fresh qualifying ledger delta impossible.
    # 20260909202801 carries the exact same Git blob under the atomic claim
    # reissue for #2443. Never apply this original.
    "20260908195056",
    # #2792 stranded preview-only original. Preview apply run 34920902290
    # applied it at unmerged PR #2930 head a119760e; a later derived-from header
    # changed the bytes, so the applied version can never be re-bound. Never
    # merged, never applied to production. Reissued with the same function
    # bodies plus the derived-from header as 20260915023506 under claim #2931.
    # Never apply this original.
    "20260915015414",
    # #3458 merged-stranded original (claim #3483). Its only preview apply
    # (run 36427442828) ran at PR #3487 head b38c082a before PR #3641 changed
    # the migrations workflow, so that evidence can never bind merge commit
    # 4b451fb0, and preview already holds the version. Reissued with identical
    # executable SQL as 20260929040458. Never apply this original.
    "20260928003740",
    # #3458 second merged-stranded reissue (claim #3483). Preview holds
    # 20260929040458 only through ledger reconciliation run 36546629950 (a
    # rename of 20260928145444), so no preview run recorded evidence for it and
    # the merged-main rehearsal refuses it (run 36760878045). Reissued with
    # identical executable SQL as 20260930185929. Never apply this original.
    "20260929040458",
    # #505 merged-stranded original. Its first preview apply refused and rolled
    # back transactionally after live app drift invalidated an over-broad
    # licensor_id-is-null assumption. 20260830204711 carries the preserved
    # capability with the evidence-backed invariant. Never apply this original.
    "20260830195655",
    # #1750 code-truth restoration. Production already holds this exact ledger
    # version and its one statement is byte-identical to the governed historical
    # 20260817150944 restoration. The file exists only so main agrees with the
    # protected ledger. Never replay it in preview or production.
    "20260828052706",
    # #1645 / #1692 merged-stranded original. Preview applied this version, but
    # an unrelated producer-path change made its historical evidence permanently
    # ineligible for production. The atomic claim reissue retains its exact
    # object lock under a fresh version; this original must never promote.
    "20260827183011",
    # #1517 fresh-version recovery. The original 20260814170749 Warner cleanup
    # was merged without a preview rehearsal before the preview project was
    # replaced. Current producer bytes therefore cannot create qualifying
    # evidence for that version. 20260825201330 carries the same executable SQL;
    # it was applied alone to production in run 32901820150 after PR #1541 merged.
    # The original must never enter any preview or production allowlist.
    "20260814170749",
    # These historical originals are superseded and their replacements are live.
    # 20260819011639 cannot satisfy the producer-provenance binding; its executable
    # SQL was reissued byte-for-byte as 20260820142402. 20260819151536 times out in
    # its production-only verification block; 20260820004338 carries the same end
    # state with catalogue-only verification. Applying either original is forbidden.
    "20260819011639",
    "20260819151536",
    # #2171 / #2349 merged-stranded original. Its only preview apply (run
    # 33754529571) was a pre-merge branch rehearsal carrying a different
    # scripts/production_migration_guard.py than the authoring PR #2199 merge
    # commit 477ef03cd516c79188d81b6c21260575a43a9239, so the production
    # business-risk gate refuses its byte binding (measured, run 33926573085).
    # Preview already holds the version after the orphan-reconciliation rename
    # in run 33821298999, so no fresh preview ledger delta can ever exist for
    # it. 20260905024139 carries byte-identical executable SQL (git blob
    # adc49fb5a103a70e03d9a98afc5be4b6518ac92a). Never apply this original.
    "20260903200951",
    # #4705/#6074: 20261111230455 (license_agreement reissue, PR #6075) was parked after
    # three attempts failed on its retired sibling 20261111230502; 20261112011634 (PR #6103)
    # was held by review finding #6104. Both applied nowhere in production. Reissued as
    # 20261112025353 and 20261112025359 (strict on production). Never apply either.
    "20261111230455",
    "20261112011634",
    # #6074 original nickname/mapping data migration (PR #6075). Its preview rehearsal
    # failed closed on preview-only data drift (run 43132585328) and rolled back, so it
    # is applied nowhere. Reissued all-or-nothing as 20261112011634. Never apply it.
    "20261111230502",
    # #4705 original plm.license_agreement (PR #6066). Its exact-head pull_request
    # checks never ran (GitHub Actions outage 2026-11-11), so the business-risk gate
    # refuses it (run 43114723101); preview already holds it. Reissued idempotently
    # as 20261111230455 (#6074). Never apply this original.
    "20261111192349",
    # #1532 original Universe B contract. The original is byte-identical to
    # 20260825192610, which was rehearsed under current producer machinery and
    # applied alone to production in run 32892984889. Never apply both versions.
    "20260824181600",
    # #679 REPLACED, 2026-08-25. Both carry correct SQL and BOTH ARE UNPROMOTABLE:
    # their only preview applies ran on commits a squash merge left outside main's
    # history, so prove_historical_original_apply_runs refuses their byte binding
    # (measured, runs 32845346966 and 32850264285), and neither can ever earn a
    # qualifying run because preview already has them applied. Replaced by
    # 20260825124200 (the pmt_collection vocabulary DDL) and 20260825130500 (the
    # forward loader repair), both applied to production on 2026-08-25.
    # Promoting either now would overwrite the repaired plm.load_pmt_capture_chunk
    # body with an older rewrite and silently restore the issue #1418 defect.
    "20260814223552",
    "20260825094455",
    # Held historical FR ruling is superseded by guarded forward 20260818174350.
    "20260802171000",
    # #853/#868 unsafe transaction-framed bridge cutover. The explicit COMMIT
    # can commit DDL before Supabase inserts its migration-ledger row. A pinned
    # CLI 2.105.0 disposable failure test proved SQL present + ledger absent.
    # Never apply production; 20260816110750 is the transaction-safe replacement.
    "20260816045130",
    # Master Data lockdown: restricted editing of public.style_tracker_rows to
    # admins. WRONG -- it locked all 33 plain 'user' accounts out of the Styles
    # grid, which is open BY DESIGN (AGENTS.md section 0.4). Applied to
    # production, then reversed by 20260726200000. Never re-apply.
    "20260726190000",
    # The reversal of 20260726190000. Already applied to production, so listing
    # it is inert; kept so the pair stays legible together.
    "20260726200000",
    # A THIRD KIND. Read this before assuming it matches either pair above.
    #
    # NEVER APPLIED, and must NEVER be applied: promoting it would REGRESS a
    # security control that is live on production right now. It rewrites
    # public.lock_down_new_public_function_execute back to a narrower body
    # (`command_tag = 'CREATE FUNCTION'`, `revoke execute on function`) than the
    # one production runs today (`command_tag in ('CREATE FUNCTION',
    # 'CREATE PROCEDURE')`, `revoke execute on routine`), so newly created public
    # PROCEDURES would stop being locked down. Its `create or replace` and
    # `drop event trigger`/`create event trigger` overwrite unconditionally, and
    # it sorts BELOW the already-applied 20260729180000, which will therefore
    # never re-run to repair the damage.
    #
    # Its whole end state is already on production, from two migrations that ARE
    # in the ledger: 20260729130000 (the identical `alter default privileges`)
    # and 20260729180000 (the live event-trigger body, md5 735985606362e032...
    # matched bit-exactly after CRLF normalisation).
    #
    # Do NOT reach for the old argument that it would abort anyway on a missing
    # public/pim.sync_clickup_tasks. That is true only for a lone promotion. In
    # the full 50-file backlog 20260728174500 creates those functions FIRST, so
    # the file would succeed and regress production silently.
    # Evidence: docs/verification/production-apply-set-and-rehearsal-20260809.md
    "20260729120000",
    # RETIRED and NEVER APPLIED. Supabase CLI 2.105.0 runs explicit COMMIT from
    # this file before it writes the migration ledger, so a later ledger error
    # can leave its DDL applied but unrecorded. Issue #853 replaces it with the
    # transaction-safe 20260816110750 migration and the exceptional atomic path.
    # Keep the retired version impossible to name in preview or production.
    "20260816045130",
    # RETIRED and NEVER APPLIED. This creates plm.source_resolution with a
    # foreign key to core.character. Issue #1374 retires that empty Universe A
    # table, so applying this older version later would recreate an obsolete
    # dependency and make the repository's ordered history regress its settled
    # schema. A separate future workstream may author a safe source-resolution
    # replacement; this historical version itself must never run.
    "20260814224937",
    # RETIRED and NEVER APPLIED. The companion to 20260814224937: it backfills
    # and guards plm.source_resolution, so its first reference to that table --
    # the conflict-gate join at line 152, before any INSERT -- fails 42P01
    # without the retired version's table. It cannot be rescued by applying the
    # pair, because the pair is exactly what issue #1374 made impossible, and it
    # cannot be rescued by a replacement either: any replacement sorts ABOVE
    # this version, so ordered application always runs this file first. Were it
    # somehow to run after one, it would clobber it -- blanking resolution
    # columns, rebuilding api.opa_property_reconciliation from the old body and
    # installing its own trigger set. The same future workstream that authors
    # the safe source-resolution replacement supersedes this file; this
    # historical version itself must never run.
    "20260814233423",
    # RETIRED and NEVER APPLIED, and unsafe in a way no post-apply check can
    # see. It is a whole-view `create or replace` of api.source_capture_inventory
    # carrying the 2026-08-14 body. Later APPLIED migrations (20260819015333,
    # 20260819125713, 20260819151536, 20260820004338) rebuilt that view with the
    # identical ten-column output contract, so this older body would replace it
    # cleanly, with no error, and silently downgrade Sega, Peanuts and WildBrain
    # to count_basis 'retained_only'. The view still exists afterwards, so
    # catalog verification passes while coverage reporting has regressed.
    # Evidence: docs/verification/unapplied-20260814-migrations-audit-20260823.md
    "20260814233342",
    # #1427 original contract. Preview applied it, but production cannot: its
    # single normalization DO statement timed out and rolled back. The complete
    # replay-safe forward replacement is 20260825031841.
    "20260825010603",
    # #1427 partial accelerator. Preview applied it after the original contract,
    # while production requires it before that earlier version; ascending-order
    # promotion correctly refuses the inverse dependency. Superseded in full by
    # the self-contained 20260825031841 forward replacement.
    "20260825025154",
    # #1471 single-statement forward. Production cleanly rolled it back after
    # the enclosing DO statement reached the unchanged 10-minute timeout.
    # Superseded by the governed two-transaction recovery beginning at
    # prerequisite 20260825041343.
    "20260825031841",
    # #3907: original preview producer differs from authoring merge; immutable forward reissue only.
    "20261006221530",
    # #4464: production run 39425038130 rolled it back at its own #2873 post-check
    # (backend_runtime is a member of tracking_grants in production). Reissued as
    # 20261020125826 under claim #4467 (coordinator decision: grant the runtime role).
    "20261018191107",
    # #6265 stranded-already-on-preview: merged-stranded (PR #6240, preview run
    # 43460704905 at 86e23cccc vs merge b9cefb28; the production gate refuses the
    # stale producer pin of this very guard file). Superseded by reissue
    # 20261113175425 with identical idempotent SQL body; never apply this original.
    "20261113150753",
    # #6286 stranded-already-on-preview: PR-head preview apply (run 43490519560)
    # dispatched with github.sha de2a55cc while the merge commit 7fa0f145 carries
    # the guard retirement entry above, so the producer pin refuses the evidence.
    # Superseded by reissue 20261113203604; never apply this original.
    "20261113175425",
    # #6301: 20261113203604 applied to preview and its live dependent guard then
    # refused the production cascade on 101 pg_toast internal storage tables
    # (false positive - TOAST travels with its parent). Rolled back, not applied
    # to production. Superseded by reissue 20261113232232 with the TOAST-aware
    # guard; never apply this original.
    "20261113203604",
    # #6194 stranded-already-on-preview: PR #6245 preview evidence was produced
    # under a different guard file than its merge commit, so it can never
    # qualify. Superseded by identical idempotent reissue 20261115031325
    # (PR #6314); never apply original.
    "20261113145056",
    # #6440: superseded by 20261116124500 (core.licensor is the MG05 list only, owner
    # ruling 2026-11-15); applying this older body after it would drop the retirement step.
    "20261115031325",
    # #6605: production apply (run 44189714544) hit the statement timeout on its
    # 183k-row backfill and rolled back; applied to preview only. Superseded by
    # idempotent reissue 20261204003429 (no bulk backfill); never apply original.
    "20261204001000",
    # #6820 stranded-outside-lane: the CRM audit batch (PR #6818) and its
    # fix-forward (PR #6836) were applied to preview by local db push BEFORE
    # merge, so NO dispatched preview run exists for any of these versions
    # (every #6818/#6836 preview job skipped; the only dispatches, runs
    # 44532807597/44533994147/44535389768, are refused by the never-reapply
    # guard). historical_preview_original_run_map has nothing to name, so the
    # recovery gate's digest proof can never pass. Superseded by the reissue
    # batch 20261225010104-08; never apply these originals.
    "20261223010101",
    "20261223010102",
    "20261223010103",
    "20261223010104",
    "20261223010105",
    "20261225010001",
    "20261225010003",
    "20261225010004",
    # Same strand, second hop: the first re-issue 20261225010104 (PR #6840)
    # declared derived-from strands no ledger outside preview holds, so the
    # automatic production apply refused at the issue #1608 derivation gate
    # (run 44564769286) and the lane's single derivation_override input cannot
    # record all three missing bases. Applied to preview (run 44563812884),
    # never to production. Superseded by the create-only split 20261225010406 +
    # 20261225010407 (its exact executable SQL); never apply this version.
    "20261225010104",
    # 20261225090902 (PR #7006, popcre/shared-db#6993): declared sandbox-only
    # derived-from bases, refused at the derivation gate three times (run
    # 45283352676) and parked. Never applied anywhere. Superseded by the
    # byte-identical re-issue 20261225091103; never apply this version.
    "20261225090902",
    # 20261225120402 (PR #7076, popcre/shared-db#6996): declared a sandbox-only
    # derived-from base (20261116120100); the preview preflight refused it (run
    # 45520189197). Never applied anywhere. Superseded by the re-issue 20261225120502
    # (identical executable SQL); never apply this version.
    "20261225120402",
    # 20261225131200 (PR #7119, popcre/shared-db#7070): applied to preview; its three automatic
    # production applies were refused by a production-lane lease held for PR #7116 (runs
    # 45635561432, 45657013307, 45659367174) and it parked. Never applied to production.
    # Superseded by the re-issue 20261225141200 (identical executable SQL).
    "20261225131200",
    # 20261225150700 (PR #7188, u2giants/popdam3#1430): held from production by review finding
    # #7189 (rebuild could drop pending search-document updates). Never applied to production.
    # Superseded by the re-issue 20261225150800 (same function body, guarded rebuild).
    "20261225150700",
    # 20261225150800 (PR #7192, u2giants/popdam3#1430): production apply hit the statement timeout
    # and rolled back (run 46043726223). Never applied to production. Superseded by 20261225150900
    # (same function body; rebuild moved to a bounded batch function).
    "20261225150800",
    # 20261225151500 (PR #7217, u2giants/popdam3#1505): preview apply failed on a temp-table
    # syntax error (run 46275902634). Never applied anywhere. Superseded by 20261225151603.
    "20261225151500",
    # 20261225151603 (PR #7229, u2giants/popdam3#1505): preview apply refused by its own
    # resolution self-check (run 46281576411). Never applied anywhere. Superseded by 20261225151704.
    "20261225151603",
    # 20261225152203 (PR #7251, #7232): applied to preview (run 46322432861), then hit the 120s
    # statement timeout on production statement 2b and rolled back cleanly (run 46322987362).
    # Never applied to production. Superseded by 20261225152303.
    "20261225152203",
    # 20261225152808 (PR #7297, #2541): applied to preview (run 46449200421), then production apply
    # hit text = integer on plm.property_import.division_code and rolled back cleanly (run 46450029895,
    # SQLSTATE 42883). Never applied to production. Superseded by 20261225152908.
    "20261225152808",
    # 20261225160610 (PR #7457, #7456): held by review finding #7458; never applied anywhere.
    # Superseded by 20261225160710.
    "20261225160610",
    # 20261225161012 (PR #7476): held before apply by finding #7478; reissued as 20261225161112.
    "20261225161012",
    # #7506: held and cancelled before apply. This release cannot ingest contact data.
    "20261225163001",
    # 20261226015508 (PR #7955, #7954): preview refused its sandbox-only derived-from base before any
    # write (run 51019417085). Never applied anywhere. Superseded by 20261226015608.
    "20261226015508",
    # 20261226015911 (PR #8006, #7835): preview refused its sandbox-only derived-from base before any
    # write (run 51242366892). Never applied anywhere. Superseded by 20261226020158.
    "20261226015911",
    # 20261226163804 (PR #8133, #7835): preview refused it before any write (its own check met a ColdLion
    # vendor row only preview holds, run 51596195000). Never applied anywhere. Superseded by 20261226163906.
    "20261226163804",
    # 20261226020012 (PR #8034, #8033): applied to preview (no-op skip, run 51257481756); production
    # guard refused before any write (1 cascade row in plm.licensing_feedback_mention and 1 in
    # plm.licensing_attachment not in snapshot, run 51258345176). Rolled back cleanly; never applied
    # to production. Superseded by 20261226020922.
    "20261226020012",
    # 20261225182402 (PR #7753, #4251): preview refused LOCK outside a transaction (run 49701000926);
    # never applied anywhere. Reissued as 20261225192728 through the atomic lane.
    "20261225182402",
    # #7770: DesignFlow owns these four application data edits under §0.0-B.
    "20261225193300",
    # 20261225153110 (PR #7316, #7315): preview apply hit UNION types text and numeric (run 46499814417).
    # Never applied anywhere. Superseded by 20261225153210.
    "20261225153110",
    # 20261225153810 (PR #7346, #7345): preview applied; production apply evidence download failed
    # (run 46671962179) before any database write and the run parked. Superseded by 20261225153910.
    "20261225153810",
    # 20261225153910 (PR #7348, #7345): three preview applies refused by a stale preview lease left by
    # run 46673429993; never applied anywhere. Superseded by 20261225154010.
    "20261225153910",
    # 20261225151704 (PR #7233, u2giants/popdam3#1505): production apply hit the statement timeout
    # and rolled back (run 46287523005). Never applied to production. Superseded by 20261225151804.
    "20261225151704",
    # PR #7228 merged this version (registry issue #7227). See its retirement reason below.
    "20261225151703",
    # 20261225151400 (PR #7212, u2giants/popdam3#1430): held by review finding #7213. Never applied
    # to production and no longer needed: the 20261225151300 job finished the rebuild on
    # 2026-11-27 (admin_config POPSG_STALE_TAG_REBUILD done=true) and unscheduled itself.
    "20261225151400",
    # 20261225150900 (PR #7197, u2giants/popdam3#1430): held from production by review finding
    # #7198 (content_sha256 not updated with source_identity). Never applied to production.
    # Superseded by 20261225151000 (PR #7202).
    "20261225150900",
    # 20261225150100 (PR #7164, u2giants/popdam3#1430): syntax error on its first preview apply
    # (run 45912159260); the corrected file (#7172) applied to preview, but the PR had exhausted its
    # three automatic attempts. Never applied to production. Superseded by the re-issue
    # 20261225150400 (identical function body).
    "20261225150100",
    # 20261225130000/130100/130200 (PR #7071, popcre/shared-db#7070): 130200 declared the
    # sandbox-only base 20261116120100; preview refused the batch (run 45535905928). Never
    # applied. Superseded by 20261225130300/130400/130500 (identical executable SQL).
    "20261225130000",
    "20261225130100",
    "20261225130200",
    # 20261225091203 (PR #7024, popcre/shared-db#6995): declared sandbox-only
    # derived-from bases, refused at the derivation gate three times (runs
    # 45451516994, 45453158775, 45454438874) and parked. Never applied anywhere.
    # Superseded by the re-issue 20261225091406 (identical executable SQL);
    # never apply this version.
    "20261225091203",
    # Third hop stranded the same way: 20261225010304 (PR #6845) hard-references
    # the name after 10104's tree-walk drop, forcing a restores-retired-object
    # declaration the production preflight refuses (run 44577050283: "history
    # shows no recorded prior drop" — the production ledger never held 10104).
    # Applied to preview (run 44574563050), never to production. Superseded by
    # the create-only split 20261225010406 + 20261225010407, which carries its
    # exact executable SQL and needs no declaration in either walk.
    "20261225010304",
    # 20261225152505 / 20261225152606 (PRs #7273/#7280, popcre/shared-db#7272): parked —
    # the trigger put sandbox half 20261225152504 in PR7273's allowlist (run 46359692892)
    # and 20261225152606 depends on 20261225152505 (run 46363360392). Never applied to
    # production or preview. Superseded by the re-issue 20261225152708 (same SQL, one file).
    "20261225152505",
    "20261225152606",
}

# One authority for versions that must never be applied. The post-batch
# verifier imports these names from here; pending-status policy must not import
# that application verifier back into the production guard's execution closure.
RETIRED_VERSION_REASONS = {
    "20261225193300": "PR #7769 (#7770): the four wall links belong to popcre/designflow-data-syncing#118 under §0.0-B. Never use migration privileges to perform the denied application write.",
    "20261225010304": "PR #6845 (third re-issue hop for api.crm_update_contact): its restores-retired-object declaration names 20261225010104, a stranded dropper the production ledger never held, so the production preflight refused the whole batch (run 44577050283) while the local F5 tree walk demands exactly that declaration — no single file satisfies both. Applied to preview only (run 44574563050). Superseded by the create-only split 20261225010406 + 20261225010407 carrying byte-identical executable SQL. Never apply this version.",
    "20261225010104": "PR #6840 (first re-issue of the contact clear-field shape): its declared derived-from bases (20261223010101, 20261225010001, 20261225010003) are retired strands no ledger outside preview holds, so the automatic production apply refused at the issue #1608 derivation gate (run 44564769286) and the lane's single derivation_override input cannot record all three missing bases. Applied to preview only (rehearsal run 44563812884); never applied to production. Superseded by the create-only split 20261225010406 + 20261225010407 (its exact executable SQL; repointed per review finding #6857). Never apply this version.",
    "20261223010101": "PR #6818 (#6820 claim, popcrm-web #39 contact clear flags): applied to preview by local db push before merge, so no dispatched preview run exists for it and the historical-recovery gate's digest proof can never pass (refused rehearsals runs 44532807597, 44533994147, 44535389768); never applied to production. Its approved 18-argument end state is live via the create-only split 20261225010406 + 20261225010407. Never apply this original.",
    "20261223010102": "PR #6818 (#6820 claim, popcrm-web #57 customer counts): applied to preview by local db push before merge, no dispatched preview run exists, recovery impossible (refused rehearsals runs 44532807597, 44533994147, 44535389768); never applied to production. Superseded by reissue 20261225010105 carrying the approved one-pass shape of 20261225010004 byte-identically. Never apply this original.",
    "20261223010103": "PR #6818 (#6820 claim, popcrm-web #68 Fireflies transcript uniqueness + retry table): applied to preview by local db push before merge, no dispatched preview run exists, recovery impossible (refused rehearsals runs 44532807597, 44533994147, 44535389768); never applied to production. Superseded by idempotent reissue 20261225010106. Never apply this original.",
    "20261223010104": "PR #6818 (#6820 claim, popcrm-web #69 atomic ignore-rule skip counter): applied to preview by local db push before merge, no dispatched preview run exists, recovery impossible (refused rehearsals runs 44532807597, 44533994147, 44535389768); never applied to production. Superseded by reissue 20261225010107. Never apply this original.",
    "20261223010105": "PR #6818 (#6820 claim, popcrm-web #40 drawer email page/count RPCs + sender index): applied to preview by local db push before merge, no dispatched preview run exists, recovery impossible (refused rehearsals runs 44532807597, 44533994147, 44535389768); never applied to production. Superseded by reissue 20261225010108. Never apply this original.",
    "20261225010001": "PR #6836 (review finding #6819 fix-forward, contact clear precedence + normalization + counts top-relation): applied to preview by local db push before merge, no dispatched preview run exists, recovery impossible; never applied to production. The contact end state is live via the create-only split 20261225010406 + 20261225010407; the counts end state via reissue 20261225010105. Never apply this original.",
    "20261225010003": "PR #6836 (drop the ambiguous legacy crm_update_contact overload): applied to preview by local db push before merge, no dispatched preview run exists, recovery impossible; never applied to production. Re-performed inside 20261225010407, IF EXISTS-safe on preview. Never apply this original.",
    "20261225010004": "PR #6836 (one-pass crm_customer_counts, review finding #6837): applied to preview by local db push before merge, no dispatched preview run exists, recovery impossible; never applied to production. Superseded by byte-identical reissue 20261225010105. Never apply this original.",
    "20261221010000": "PR #6782 (#6781 Pooh alias): preview apply run 44446439987 abstained by design (parent id differs in preview); never applied anywhere. Reissued as 20261223100000, which resolves the parent by licensor and name. Never apply this original.",
    "20261218062459": "PR #6655 (#6457): review finding #6657 confirmed that the merged revoke set breaks the authenticated ColdLion triage contract (#5004), and November 18, 2026 read-only production ledger verification found no applied row. Preserve this source for audit; never apply it. Deliver separately qualified grants under a fresh version.",
    "20261116013153": "PR #6433 (#6415 revoke anon/authenticated EXECUTE on trigger functions): applied on preview before merge (run 43789639543 at a2311d0); automatic qualification refuses that evidence permanently because the guard differs from merge commit 3b0c25e and the migration is high-risk (runs 44092383652, 44093787649). Never applied to production. Reissued with identical SQL as 20261204000300. Never apply this original.",
    "20261113174422": "PR #6263 (MM nickname 'Mickey Group'): parked after transient refusals (runs 43509901476, 43511779725, 43522272522, 43527810278); never applied. Superseded by applied reissue 20261115024204 (same SQL plus one comment line); production core.property MM nickname reads 'Mickey Group'. Never apply this original.",
    "20261115015656": "PR #6317 (#2541 separate OPA Mickey from Standard Characters): held by review finding #6324; never applied. Superseded by applied 20261115041745 (issue #6209), which already links OPA 361 to MM Standard Characters, OPA 372 to its own DY Mickey Mouse row, OPA 640/1107 to separate MV rows (verified read-only in production 2026-11-17). Never apply this original.",
    "20261117020001": "PR #6447 (#2326 index-twin family): never applied; review finding #6448 showed the keeper assertion fails deterministically (operator does not exist: name[] = text[], reproduced read-only in production 2026-11-17) and the loop body reads an out-of-scope record alias. Reissued corrected as 20261204000000. Never apply this original.",
    "20261117120000": "PR #6444 (#2326 index-twin family): never applied; review finding #6445 showed the keeper assertion fails deterministically (operator does not exist: name[] = text[], reproduced read-only in production 2026-11-17) and the loop body reads an out-of-scope record alias. Reissued corrected as 20261204000100. Never apply this original.",
    "20261118020001": "PR #6454 (#2326 index-twin family): never applied; review finding #6458 showed the keeper assertion fails deterministically (operator does not exist: name[] = text[], reproduced read-only in production 2026-11-17). Reissued corrected as 20261204000200. Never apply this original.",
    "20261218025935": "PR #6451 (#6418 matview gated projection, #2326 program): never applied anywhere (preview ledger has no row — verified read-only 2026-11-17; production never attempted it). Governed preview apply run 44235566632 failed with syntax error at or near \"do\" (SQLSTATE 42601, statement 11): the file lacks a ';' after the $function$ closer before the DO assertion block (issue #6663). Reissued with identical SQL plus the terminator as 20261218043336. Never apply this original.",
    "20261113203533": "#2541: never applied; review finding #6291 showed it would keep OPA 372 Mickey Mouse linked to the MM Standard Characters row, against owner ruling 6.38. Superseded by 20261115015656. Never apply this original.",
    "20261113041225": "#2541: PR #6227 fix-forward renames ColdLion-coded rows (MM Standard Characters, X-Men Classic) back to OPA labels, against owner rulings 6.3/6.36 (ColdLion MG06 names are curated); failed promotion 3x. Superseded by 20261113203533, which links coded rows without renaming. Never apply this original.",
    "20261113162637": "#6261 review-fix (issue #5932): wrong derived-from base — 20260825124200 does not define replace_asset_ai_tag_result; real last replacer is 20260825165139 (review-finding #6261). Preview-only (applied on preview run 43477670482). Corrected replacement 20261115022307 has derived-from: 20260825165139. Never apply this version.",
    "20261101212654": "#6261 review-fix (issue #5932): duplicate owner of replace_asset_ai_tag_result; this file still create-or-replaces the function and conflicts with the surviving replacement 20261115022307. Never apply this version.",
    "20261030125352": "#5932 stranded-recovery (Muse ruling stranded-recovery-ruling-20261113): merged-stranded (PR #5129, preview run 41163382391 at d04252b3 vs merge b4fa655a; production gate refuses evidence per issue #679 class). Superseded by applied reissue 20261031031837 which carries byte-identical SQL body below the derivation line (issue #5128 claim #5209). Never apply this original; the live replacement owns the objects.",
    "20261030190639": "#5932 stranded-recovery (Muse ruling stranded-recovery-ruling-20261113): merged-stranded (PR #5165, preview run 41253550001 at 59e5b45d vs merge ac2ad11d; production gate refuses evidence per issue #679 class). Superseded by applied reissue 20261101000005 which carries same objects idempotent with a longer statement timeout (issue #5163 claim #5174). Never apply this original; the live replacement owns the objects.",
    "20261101065326": "#5932 stranded-recovery (Muse ruling stranded-recovery-ruling-20261113): stranded-already-on-preview (historical-recovery needed; applied version never re-applies so no qualifying ledger delta can exist). Superseded by applied batched successor 20261101182210 which carries the combined end state of this version + 20261101074415 (issue #5315 claim #5317). Never apply this original; the live replacement owns compute_primary_sort_tier / trg_compute_primary_sort_tier.",
    "20261101161640": "#5932 stranded-recovery (Muse ruling stranded-recovery-ruling-20261113): stranded-already-on-preview (run 41332949470; atomic-allowlist entry merged separately from authoring PR #5366 so producer-file pin cannot hold). Superseded by applied batched successor 20261101182210 which carries the identical batched body with its own atomic-allowlist entry inside the authoring PR (issue #5315 claim #5317). Never apply this original; the live replacement owns the objects.",
    "20261102155541": "#5932 stranded-recovery (Muse ruling stranded-recovery-ruling-20261113): superseded by applied 20261102181554 which re-derives the CURRENT body of hts_rag_search_rulings_pass (the #5305 chain ending at 20261101143319) with the trgram pass narrowed for the chapter-scoped benchmark (issue #5283 claim #5432). Never apply this original; the live replacement owns hts_rag_search_rulings_pass.",
    "20261101074415": "#5932 stranded-recovery (Muse ruling stranded-recovery-ruling-20261113, class C): base-absent dependent of stranded 20261101065326; its embed-reset end state is superseded by applied batched successor 20261101182210 which carries the complete style_group embed-queue reset predicate (issue #5315 claim #5317). Never apply this original; the live replacement owns the objects.",
    "20261101125528": "#5932 stranded-recovery (Muse ruling stranded-recovery-ruling-20261113): stranded-already-on-preview (historical-recovery needed; applied version never re-applies so no qualifying ledger delta can exist). Reissued as 20261113160920 with executable SQL equivalent (statement sha256 7893c227e019965b8408a77f5d08292ae92013f75b8a7c9c3ae08983d440e341; two blank lines before the SQL block dropped in reissue header, per review-finding #6261 finding 4). Never apply this original.",
    "20261101192220": "#5932 stranded-recovery class B (Muse ruling stranded-recovery-ruling-20261113, corrected per review-finding #6261): derived-from retired base 20260814223552; intervening changes modify replace_asset_ai_tag_result between the retired base and the real last replacer 20260825165139. The --derivation-override is refused per ruling condition 2.2. Corrected replacement 20261115022307 has derived-from: 20260825165139 (statement sha256 d1a91858ecc05f8485a9b881ae0c63fff09a4ba4376c414da4cad75fea9e727a). Never apply this original.",
    "20261102012258": "#5932 stranded-recovery (Muse ruling stranded-recovery-ruling-20261113): Disney provenance/side rows; reissued as 20261113191352 with byte-identical executable SQL (statement sha256 eeeb1b7d4132d75c30444dfb774143eeded5a1166b4c8ff8e4ef2a84ed273a98; git blob 012dbb91cda0acbb02a0600e2ce8bd7e16cdc2fc after stripping header). Never apply this original.",
    "20261113223432": "#5932 stranded-recovery finish (issue #5932): unapplyable reissue of 20261102012258's Disney side rows -- byte-identical executable SQL whose edge insert collides on property_character_source_edge_current_claim_key (SQLSTATE 23505) wherever the byte-identical original already wrote the rows (preview refusals 43539890705, 43541656623, 43543125049, 43672079740). Superseded by the tolerant fix-forward chain ending at 20261202120000 (select distinct on the claim key with a source_id tie-break, the 20261101133201/20261101153043 pattern). This file also carries a stale '-- Version: 20261113191352' header from its re-reserve rename. Never apply this original; 20261202120000 owns the rows.",
    "20261119010000": "#5932 stranded-recovery finish, second hop (issue #5932): merged PR #6335's tolerant fix-forward of 20261113223432. Its edge insert is fine, but the post-merge preview rehearsal refused the associations insert (run 43925994714, SQLSTATE P0001): core.require_direct_support_for_canonical_edge rejects a canonical association whose only CURRENT edge for the issue is not a direct_source_assertion. Never applied anywhere (preview failed, production never attempted). Superseded by 20261202120000, which keeps the tolerant edge insert and restricts the associations insert to CURRENT direct assertions. Never apply this original; 20261202120000 owns the rows.",
    "20261119200000": "#5932 stranded-recovery finish, third hop (issue #5932): merged PR #6495's guard-mirroring fix-forward (EXISTS direct-support filter, review finding #6496). Never applied anywhere: held by review finding #6496 through three backdate tip races, then re-stamped as 20261202120000 when the finding's fixes landed. Never apply; 20261202120000 owns the rows.",
    "20261106205842": "#5758: one-shot coldlion.change_log rotation for the 2026-11-06 10:00 PM EST slot (PR #5929, re-issued from #5885's 20261106152843 after that stamp was parked by main-staleness refusals). The queue lost every tip race and the slot closed before either stamp reached production. The body schedules nothing after 02:55 UTC 2026-11-07, so a production apply would be inert; the weekly job 20261106021547 (applied by PR #5807, live in production) runs the same rotation on its own schedule. Preview holds this version from run 42298839910, so the file stays to keep source truth aligned with that ledger. Never apply.",
    "20261021152741": "#4540 drain disposition (2026-11-06): superseded by the applied re-land. The work (#4529) was re-landed reviewed as 20261021190510 (commit 630623a4e, popdam_search_exact_relevance_paging_reland.sql), which production applied; this original drops and recreates search_assets_full_text, search_style_groups_full_text and search_dam_document_counts with the pre-re-land bodies, so promoting it would roll those live functions back. The historical lane also cannot prove it: its only preview evidence is pull_request rehearsal run 39628737449 (wrong event per the production gate, run 42307695050) and the migration is high-risk (destructive drops), so the ephemeral route cannot substitute. Never apply; the applied 20261021190510 owns the change.",
    "20261015132149": "#4540 drain disposition (2026-11-06): stamp re-reserved AFTER its PR #4221 merged (commit 8717fc09f renamed 20261013144638_pm_jev_activity_triage_contract_a.sql), so no merged pull request adds this stamp and the post-merge rehearsal proof can never accept it; the historical lane cannot name an original apply run because it was never applied to preview. Retire this stamp; reissued byte-identical (body cmp-identical) under issue #3298 (PR #5913; the queue ejected the initial 20261106190000 stamp as backdated and the file was renamed 20261106214905, SQL unchanged), which the normal automatic lane carries. Never apply this stamp.",
    "20261021063716": "#4540 drain disposition (review-finding #5860, 2026-11-06): superseded body-only repair. It CREATE OR REPLACEs search_dam_documents and search_dam_document_counts with the 2026-10-21 body; production later applied 20261106042721 and 20261106095531, which now own search_dam_documents. Promoting this version would roll production search back about fifteen migrations (dropping exact totals and FTS dedup). Never apply; production already carries the later bodies. Preview holds the Oct body from replay runs 42183400427/42237043420 and needs a forward re-sync, not this promotion.",
    "20261022032116": "#4540 drain disposition (2026-11-06): superseded CREATE OR REPLACE search_style_guide_library_v2 (forward-delivery recovery body). Its recovery-contract guard requires the parse-once body md5 9d5dd045810fa3fce5cc3d508e1210ff and refuses anything else, while production's function body was re-replaced by applied 20261022155012, 20261027183509, 20261104231707 and 20261105023331. It can never apply cleanly and would roll the function back. Never apply; the later applied bodies own the function.",
    "20261012005136": "#4540 drain disposition (2026-11-06): superseded CREATE OR REPLACE search_style_guide_library_v2 (parse-once body). Its baseline guard requires the pre-parse-once body md5 3547b0f7d28d044ff6d6e031dcbeebbb and refuses anything else, while production's function body was re-replaced by applied 20261022155012, 20261027183509, 20261104231707 and 20261105023331. It can never apply cleanly and would roll the function back. Never apply; the later applied bodies own the function.",
    "20261106092127": "#5747/#5863: never applied anywhere (never dispatched). Its source PR #5862 renamed 20261106064511 to it, and production risk assessment refuses renamed migration files, so it can never promote. Successor 20261106095531 carries the identical body as an added file.",
    "20261106062730": "#5747: preview-only; three automatic attempts refused before production apply because main advanced (#5856); identical body re-issued as 20261106072548.",
    "20261106040512": "#5747: preview-only (preview42173060663). Production42173493786 refused its declared base 20260825010603 (not in production ledger); successor 20261106062730 carries the identical body with base 20260825082910.",
    "20261106060723": "#5850/#5747: preview-only (PR5834, preview42175518938). Never production: its per-document transaction advisory locks (up to 20,000 per sweep) exceed the ~5,760-slot lock table. Production run42176332483 cancelled before apply; ledger absent 1:46 AM EST Nov 6. Successor 20261106095531 carries the corrected change, idempotent where 060723 ran.",
    "20261105142616": "never applied: merged source5686/c266d0145cec1618dbd26b2f3b4a9f1a840e4ea2 failed native preview42060060160 with complete parent/source-witness mismatch and atomic rollback; preview and production ledger absence independently confirmed. Preserve immutable SQL faa341b2e472907f1e31275068b4c258272f6e0df782401cfaaec000faeb9059 and failed receipt; never replay. Reserved target-bound successor20261105160717 remains separate and is not live; same work issue5683.",
    "20261105073854": "#5622: PR5623 preview41997690714 genuinely applied the immutable original. Production42052416454 failed first73854 with atomic lock-timeout rollback; approved production ledger read November5 at10:18:15AM EST found all four absent. Retire only the pending production route in favor of exact concurrent initial-index receipts and a fresh RPC-only successor, not yet delivered. Preserve SQL, reservations, applied preview ledger, original artifacts and every failed production attempt; never manufacture an old ledger row.",
    "20261105073903": "#5622: PR5623 preview41997690714 genuinely applied the immutable original. Production42052416454 failed first73854 with atomic lock-timeout rollback; approved production ledger read November5 at10:18:15AM EST found all four absent. Retire only the pending production route in favor of exact concurrent initial-index receipts and a fresh RPC-only successor, not yet delivered. Preserve SQL, reservations, applied preview ledger, original artifacts and every failed production attempt; never manufacture an old ledger row.",
    "20261105073911": "#5622: PR5623 preview41997690714 genuinely applied the immutable original. Production42052416454 failed first73854 with atomic lock-timeout rollback; approved production ledger read November5 at10:18:15AM EST found all four absent. Retire only the pending production route in favor of exact concurrent initial-index receipts and a fresh RPC-only successor, not yet delivered. Preserve SQL, reservations, applied preview ledger, original artifacts and every failed production attempt; never manufacture an old ledger row.",
    "20261105073920": "#5622: PR5623 preview41997690714 genuinely applied the immutable original. Production42052416454 failed first73854 with atomic lock-timeout rollback; approved production ledger read November5 at10:18:15AM EST found all four absent. Retire only the pending production route in favor of exact concurrent initial-index receipts and a fresh RPC-only successor, not yet delivered. Preserve SQL, reservations, applied preview ledger, original artifacts and every failed production attempt; never manufacture an old ledger row.",
    "20261104214842": "#5592: PR5590 original has inadmissible temporary DDL and truncated aliases; never applied to production. Preserve immutable SQL and reservation. Qualified safe successor20261105074028 replaces it; never apply original.",
    "20261105035926": "#5592: PR5624 preview run41967916454 attempt2 applied this safe load, but automatic qualification refused two immutable same-name artifacts after the failed first attempt. Never applied to production. Preserve both artifacts, SQL and preview ledger. Complete replay-safe successor20261105074028 is authored with native retirement and its own producer binding.",
    "20261022221940": "#3869: historical PR4648 source eaeb970ff29a1badc8fccac63284ecc521d2e8c4 retains its durable reviewer refusals and immutable SQL; preview run 39879949104 applied this original, but production received the combined idempotent successor20261024234538 from PR4735 (merge75691064b17f0cef76835453c7ec29a979d3ec7a), production apply40151562831 attempt1 SUCCESS. Root independently verified exact successor source and actual runtime login/ledger. Preserve original source, review/refusal history and preview ledger; never apply this historical version again.",
    "20261023014911": "#3869: historical PR4673 source b20da395e92bfbca1744f72fc2ced63996935ec6 retains its durable reviewer refusals and immutable SQL; preview run 40011713642 applied this original, but production received the combined idempotent successor20261024234538 from PR4735 (merge75691064b17f0cef76835453c7ec29a979d3ec7a), production apply40151562831 attempt1 SUCCESS. Root independently verified exact successor source and actual runtime login/ledger. Preserve original source, review/refusal history and preview ledger; never apply this historical version again.",
    "20261005025111": "#2176 merged-stranded: immutable PR3839 head dd269428fc3953e98366142cec24c71e25d71b09 carries slot7 REVISE verdict45d5766e4e3d62d777c19d057e3d59825f150a1c; preview and production never applied original; claim3838 supported reissue retirement6328e126316baca16b7f3d842f79a769599f478c reserves standalone safe replacement20261011224904, not yet installed. Preserve original SQL and all reviews; never apply original.",
    "20261001122410": "#3859 / #3948: preview-era PR3862 original replaced by production-path successor 20261006004845 (PR3951), applied automatically in run37400719394; immutable successor header pins the same static index statement. Live production successor ledger and exact btree(company_code,prod_order_no) index reverified October11,2026. Preserve original SQL; never promote original.",
    "20260914061331": "#2879 / #2885: production run 34819885746 refused original PR2882 provenance; #2885 forbids reuse of this version. Forward replacement 20260914075758 applied in run34834533519; live production ledger reverified October11,2026. Preserve original SQL and preview ledger; never promote original.",
    "20260930212107": "#3234: preview-era PR3852 original replaced by production-path successor 20261005044103, applied run37292826682; source issue records complete live constraint proof. Live production successor ledger reverified October11,2026. Preserve original SQL and preview ledger; never promote original.",
    "20261007143431": "#4037: PR4033 original never promoted; claim4038 reissued as production-path successor 20261007171252 (successor header pins byte-identical function body), applied run37669223667. Live successor ledger reverified October11,2026. Preserve original SQL; never promote original.",
    "20261009040550": "unpromotable producer provenance: original preview apply 37889697610 dispatched at 118561faaad54fd6bc477641e7a97bbf4c9db143 carried production_migration_guard.py blob bbbba660c9b329ddf35d58d28a31273f0f43b606, different from authored PR4119 merge bb03f7a54e90a7989347c40596249595b328d9fd blob 86d4f7ac1240460f5458ad8795c7ffa7a87971eb; historical recovery 37894367587 preview succeeded but automatic qualification refused dual producer pin. Preview already applied 090; production never applied it. Preserve immutable SQL and original evidence; supported same-owner claim 4117 retirement 6d51aceaff9424211fd320510ff07746ef5bca9c reissues byte-identical canonical replacement 20261009064439 under original issue 4060. Never apply retired090 again.",
    "20261008160444": "merged-stranded: PR4075 head38b6ade1b79f1c2fac869783b03ea23cc0df17ce has immutable production-risk REVISE; audit4116 and retirementd3fa4a2e7573abb5904b10f8e713a8b04880357e preserve source, never apply; claim4117 reserves canonical replacement20261009064439 under issue4060",
    "20261007232712": "merged-stranded: PR4063 head e42418b1b9dfcb271f81c06a058cb53567302de3 merged without a PR-owned evidence pair, so the post-merge production-risk review cannot bind; preview applied it in run37706126189; production never applied it; retain source and preview ledger, never apply this version; claim4062 reissued through immutable retirement589067baf4bdabe95b09dcedbe1e3f87106ee3f5 to never-applied20261008160444, now retired by audit4116 / d3fa4a2e7573abb5904b10f8e713a8b04880357e; canonical forward replacement20261009064439 under issue4060",
    "20261006203846": "unpromotable original preview provenance: apply37534728189 at b8905b9a187133cb0e6ff1b13c62298920ed6ac3 used a different production-verification-sidecar registry than source PR4009 merge432994be78e0237d56361f0b0f284e5b7a55efc6; automatic qualification37549451859 refused. Preserve original SQL and preview/Sandbox ledgers; production never recorded it. Use governed forward reissue20261007000937 under issue3890, claim4003.",
    "20261006211240": "merged-stranded: PR3707 head72f7383311ce293d3e5f714aca2c3f954ac8fa12 carries durable DeepSeek slot3 REVISE 84d6eda318f36dae6aa800d002e439dd3d64ee4b; preview applied it in run37544787251; production inspection at7:49PM EDT October6 proved it unapplied; retain source and preview ledger, never apply this version; claim3704 reissued through immutable retirement05d88f65c84653806fe75f99665f70c817d510d9 to complete replay-safe replacement20261006235109 under issue2874",
    "20261002204050": "merged-stranded: PR 3913 head a564ec1b2b9a424679fa1b42749351e00ba48332 carries a durable reviewer refusal on its production risk sign-off, so it can never be automatically promoted; preview applied it (run 37069288545); retain historical file and preview ledger, never apply, use re-runnable forward replacement 20261002222102 under issue 3911 (claim 3912 reissued)",
    "20261008022846": "merged, never applied: PR 4079 (merge fdb81f025a5087973b417c6d82e5c5fc4732a70a) post-check refused Supabase's PostgreSQL 16+ implicit creator membership (member postgres, ADMIN only) and rolled back on preview run 37720079597; never apply this version, use re-runnable second forward replacement 20261008025618 under issue 2873 (claim 4076 reissued through immutable retirement 26340ebe642f255ced25fc32ddeea3508ce0344c)",
    "20261008014009": "merged-stranded: PR 4077 (merge 66123f6024e64746abcd946076911197ce86a8c1, head ff27e2ed7e312f347154a01b665faae3900bf04a) carries a durable DeepSeek slot-3 REVISE (sequence 5830) on its production-risk sign-off that a merged head cannot answer; preview applied it (run 37717030043); retain historical file and preview ledger, never apply this version, use re-runnable forward replacement 20261008022846 under issue 2873 (claim 4076 reissued through immutable retirement d4076b1cee9c5ad320799b0b070510f956eb1bc7)",
    "20261008001142": "merged-stranded: PR 4061 (merge c493cfdd005a2668f1409a1bdb0b8f888a09855f, head 2573f194d9b1bbe6fbfc653b3394c8ea6275c0b2) carries no PR-owned agent work contract evidence pair, so the merged-PR issue binding refuses and the required production-risk fence review can never be recorded; never applied to preview or production; retain historical file, never apply this version, use re-runnable third forward replacement 20261008005647 under issue 3947 (claim 3955 reissued through immutable retirement 4961d63a426d2c4ecdaae75a95b1e3e3469cc403)",
    "20261007190954": "merged-stranded: PR 4047 head e35c1ecde901b55e7ed3a343da685d5f2c4c7a37 carries a durable StepFun REVISE verdict (slot 3, findings comment 6048262075) recorded by a reviewer whose host could not read the repository; a merged head cannot take a new commit to answer it, so it can never clear production risk sign-off; retain historical file and any preview ledger, never apply this version, use re-runnable second forward replacement 20261008001142 under issue 3947 (claim 3955 reissued through immutable retirement 82aa37fb83c98fbcb35db26dd1931d3ac8b5a3bd)",
    "20261007020907": "merged-stranded: PR 3957 head f8b8b32139380911c315001238e63a149af5fda9 carries two immutable DeepSeek REVISE verdicts (slots 12 and 13, findings 6a7732994f46b7aff8240a16d99d34fa61df77947313fdcaa2159fb1159221fe and 4fd0d7c22ac09262a0bbcab93431916f953768ec06c3d02ba226b366176da2a6) and no disregard path exists for readsRepository:true verdicts, so it can never clear production risk sign-off; preview applied it; retain historical file and preview ledger, never apply this version, use re-runnable forward replacement 20261007190954 under issue 3947 (claim 3955 reissued through immutable retirement 17b73daac7315345194b6eac26ed5a21748b9cb0)",
    "20260911212849": "issue 2478 original already superseded through claim 2745; retain its SQL and permanent reservation, never apply this original; use the fresh governed SKU-helper reissue",
    "20260917112129": "issue 2478 preview-only reissue has no qualifying original migration-content manifest; retain original SQL and preview ledger, never apply this version to production; use the fresh governed claim-2745 reissue with new exact-head review and rehearsal",
    "20260906222338": "preview run 34066470075 applied SHA256 67dc237a6968ad1a63a8d446e7bd0b1a2cb6efc52a9685dc9c5eb753008f204e, while final reviewed PR2415/main holds cb7bf087c6fd2eb2c21faaee786bdf8103ca8cf9f7bed37af0da2367f8c9d438 under the same timestamp; retain historical file and preview ledger, never apply the mismatched original, use complete forward replacement 20260911152203 under issue2741",
    "20260908195056": "unpromotable producer provenance (preview apply run 34273765771 checked out 53937748ee2b8fdba2ada40a79219f4d62d02f77 with lane-manager bytes different from current main) and preview already holds the version, so no fresh qualifying ledger delta can be produced; reissued with identical migration content as 20260909202801 under issue 2439 and claim 2443",
    "20260915015414": "stranded preview-only version (preview apply run 34920902290 at unmerged PR 2930 head a119760e, never merged, never applied to production) and preview already holds the version, so its bytes can never change; reissued with the same function bodies plus derived-from header as 20260915023506 under issue 2792 and claim 2931",
    "20260928003740": "unpromotable producer provenance (only preview apply run 36427442828 was dispatched at PR 3487 head b38c082a before PR 3641 changed .github/workflows/shared-supabase-migrations.yml, so its evidence cannot bind merge commit 4b451fb0961ecc074ad24487c5d1b8df87cf1d78) and preview already holds the version, so no qualifying evidence can ever be produced; reissued with identical executable SQL as 20260929040458 under issue 3458 and claim 3483",
    "20260929040458": "unpromotable preview provenance (preview holds it only through ledger reconciliation run 36546629950, a rename of 20260928145444 whose sole apply was run 36456516739; no preview run recorded evidence for this version and merged-main rehearsal run 36760878045 refused it as already applied) and production never held it; reissued with identical executable SQL as 20260930185929 under issue 3458 and claim 3483",
    "20260814170749": "stranded without qualifying preview evidence after the preview project replacement; reissued with identical executable SQL as 20260825201330 under issue 1517, applied to production 2026-08-25 (PR 1541, run 32901820150)",
    "20260819011639": "unpromotable producer provenance; replaced byte-for-byte by 20260820142402, applied to production 2026-08-20 (issue 1171)",
    "20260819151536": "production verification times out and rolls the migration back; replaced by 20260820004338, applied to production 2026-08-20 (issue 1280)",
    "20261111230455": "parked after 3 failed attempts caused by retired sibling 20261111230502 in PR 6075; never applied to production; reissued as 20261112025353 (issue 4705)",
    "20261112011634": "held by review finding 6104 (data drift downgraded to a warning); never applied to production; reissued strict-on-production as 20261112025359 (issue 6074)",
    "20261111230502": "never applied: preview rehearsal failed closed on preview data drift (run 43132585328); reissued all-or-nothing as 20261112011634 (issue 6074)",
    "20261111192349": "unpromotable: PR 6066 exact-head checks never ran (GitHub Actions outage 2026-11-11, gate run 43114723101); preview holds it; reissued idempotently as 20261111230455 (issue 6074)",
    "20260824181600": "unpromotable producer provenance; replaced byte-for-byte by 20260825192610, applied to production 2026-08-25 (issue 1532, run 32892984889)",
    "20260814223552": "unpromotable byte binding (PR 1032 merged unrehearsed); replaced by 20260825124200, applied to production 2026-08-25 (issue 679)",
    "20260825094455": "unpromotable byte binding (only preview apply ran on a squash-orphaned commit); replaced by 20260825130500, applied to production 2026-08-25",
    "20260729120000": "applying it would regress a live production security control whose safe end state is already present",
    "20260816045130": "explicit COMMIT separates DDL from the Supabase migration ledger; never apply production; use safe replacement 20260816110750",
    "20260814224937": "never applied; it would recreate an obsolete core.character foreign key after issue 1374 retires the empty Universe A character tables",
    "20260814233423": "never applied; it cannot run without plm.source_resolution from the retired 20260814224937, and no replacement can rescue it because every replacement sorts above this version; a future source-resolution workstream supersedes both",
    "20260814233342": "never applied and fully superseded; it replaces api.source_capture_inventory wholesale with the 2026-08-14 body, which silently regresses the Sega, Peanuts and WildBrain branches added by later applied migrations",
    "20260825010603": "preview-only historical #1427 contract; production timed out and rolled back, and complete forward replacement 20260825031841 supersedes it",
    "20260825025154": "preview-only historical #1427 accelerator; its later version cannot precede the earlier production-pending contract, and 20260825031841 supersedes both",
    "20260903200951": "unpromotable producer provenance (original apply run 33754529571 was a pre-merge branch rehearsal whose producer files differ from PR 2199 merge commit 477ef03cd516c79188d81b6c21260575a43a9239) and preview already holds the version after orphan reconciliation run 33821298999, so no qualifying evidence can ever be produced; replaced byte-for-byte by 20260905024139 under issue 2349",
    "20260825031841": "preview-only historical #1471 forward; production timed out and rolled back because its full reconciliation remained one statement; use prerequisite 20260825041343 and its governed dependent recovery",
    "20261006221530": "Original preview37542145935 at fd62f194fb9ca8fed3513d589a26c5ed9384f60d differs in session-authority producer from authoring merge74e4ee847d3e960af5cfbcddfe2e0ae9aaafb248. Qualification37550480001 refused before production dispatch. Preserve original migration and preview history; governed replacement20261007002113 under issue3907 claim4004 only.",
    "20261018191107": "production apply run 39425038130 rolled back at its own #2873 post-check because designflow_prod_backend_runtime is a member of designflow_prod_tracking_grants in production; preview-only; forward reissue 20261020125826 under issue 4464 claim 4467 grants designflow_prod_tracking_runtime directly",
    "20261113150753": "#6265 stranded-already-on-preview: merged-stranded (PR #6240, preview run 43460704905 at 86e23cccc vs merge b9cefb28; the production gate refuses evidence because the preview producer pin of scripts/production_migration_guard.py differs from the merge commit - review finding #6268 class). Superseded by reissue 20261113175425 (PR #6267) with identical idempotent SQL body (drop schema if exists dflow_prod_old cascade). Never apply this original; the reissue owns the objects.",
    "20261113175425": "#6286 stranded-already-on-preview: PR-head preview apply run 43490519560 dispatched with github.sha de2a55cc (pre-merge main) while merge commit 7fa0f145 carries the 20261113150753 retirement entry in this guard file, so the producer pin refuses the evidence (same class as review finding #6268). Superseded by reissue 20261113203604 (post-merge preview apply) with identical idempotent SQL body. Never apply this original; the reissue owns the objects.",
    "20261113203604": "#6301: applied to preview (run 43522145729) but its live dependent guard refused the production cascade (run 43525587047) on 101 pg_toast.pg_toast_* internal storage tables - false positives; TOAST lives in pg_toast and travels with its parent under DROP CASCADE. Production rolled back cleanly, version not recorded there. Superseded by reissue 20261113232232 whose guard excludes pg_toast/pg_temp namespaces. Never apply this original; the reissue owns the objects.",
    "20261113145056": "#6194 stranded-already-on-preview: original apply run 43498082051 at eccd0c13 carried a different production_migration_guard.py than PR #6245 merge b51e474e, so the producer pin refuses its evidence (automatic runs 43669631069, 43673158741, 43673960061). Not in production (ledger read 2026-11-14 11:30 PM EST). Superseded by byte-identical idempotent reissue 20261115031325 (PR #6314, derived-from: 20261113145056). Never apply original; reissue owns objects.",
    "20261115031325": "#6440 superseded: never reached production (ledger read 2026-11-15 9:20 PM EST). Owner ruling 2026-11-15 makes core.licensor the ColdLion MG05 list only; 20261116124500 redefines plm.sync_core_licensor_from_coldlion with recoverable retirement and the write guard, and owns the cron job. Never apply this version.",
    "20261106174810": "merged-stranded: PR5910 merged without a PR-owned evidence pair, so the DesignFlow release observer refuses its issue binding; never applied to DesignFlow production; retain source, never apply this version; claim5909 reissued as claim5943 to forward replacement 20261108135128 under issue5026",
    "20261106214905": "merged-stranded on the issue #1608 derivation gate: declared derived-from: 20261015132149, a retired stamp held by no preview or production ledger, so the base-absent gate blocked its preview applies (runs 42309935289, 42311124480) and automatic promotion parked it after three attempts; retain source, never apply this version; reissued with the same executable SQL as 20261108195205 under issue 5950 claim 5971",
    "20261225120402": "PR #7076 (C4 retirement of PopDAM legacy lists): its derived-from base 20261116120100 was a sandbox catch-up no ledger outside sandbox holds, so the preview preflight refused it (run 45520189197). Never applied. Superseded by 20261225120502 with identical executable SQL. Never apply this version.",
    "20261225131200": "PR #7119 (#7117 factory approval upload policy): applied to preview, but its three automatic production applies were refused because the production lane lease was held for PR #7116 (runs 45635561432, 45657013307, 45659367174), and it parked. Never applied to production. Superseded by 20261225141200 with identical executable SQL. Never apply this version.",
    "20261225150900": "PR #7197 (u2giants/popdam3#1430): held from production by review finding #7198 (batch rebuild did not update content_sha256). Never applied to production. Superseded by 20261225151000 (PR #7202). Never apply this version.",
    "20261225152203": "PR #7251 (#7232 2026-11-29 catalog promotion): applied to preview (run 46322432861), but its production apply hit the 120s statement timeout on section 2b and rolled back cleanly (run 46322987362); never applied to production. Superseded by 20261225152303 (materialized section 2 inputs + #7252 fix). Never apply this version.",
    "20261225152808": "PR #7297 (#2541 SA-to-NA reparenting): applied to preview (run 46449200421), but production apply hit operator does not exist text = integer on plm.property_import.division_code and rolled back cleanly (run 46450029895); never applied to production. Superseded by 20261225152908 with text literals. Never apply this version.",
    "20261225153910": "PR #7348 (#7345 sequence ceiling catch-up reissue): its three preview applies were refused because a stale preview lease from run 46673429993 held the lane (runs 46716441862, 46717758766, 46719289550), and it parked. Never applied anywhere. Superseded by 20261225154010 with identical executable SQL. Never apply this version.",
    "20261225153810": "PR #7346 (#7345 sequence ceiling catch-up): applied to preview, but its production apply failed fetching review evidence before any database write (run 46671962179) and automatic promotion parked it. Never applied to production. Superseded by 20261225153910 with identical executable SQL. Never apply this version.",
    "20261225160610": "PR #7457 (#7456 WWE talent characters): held from production by review finding #7458; never applied anywhere. Superseded by 20261225160710 (exact names, self-checks, filename index, capture-pinned branch). Never apply this version.",
    "20261225161012": "PR #7476 (#7474 WWE guide evidence), held before apply by finding #7478. Superseded by 20261225161112, which follows source parent IDs and validates exact counts transactionally. Never apply this version.",
    "20261226015508": "PR #7955 (#7954 PopDAM PDF rollup drain): the preview guard refused it because its header named the sandbox-only base 20261201100000 (run 51019417085); never applied anywhere. Superseded by 20261226015608 with identical executable SQL and base 20261002222102. Never apply this version.",
    "20261226015911": "PR #8006 (#7835 item readers): the preview guard refused it because its header named the sandbox-only base 20261201100000 (run 51242366892); never applied anywhere. Superseded by 20261226020158 (same change plus the hidden-match fixes of #8038 and #8039) with bases 20261225120502 and 20261029213845. Never apply this version.",
    "20261226163804": "PR #8133 (#7835 factory CNXFA into CNHFU): preview refused it before any write because its own check met a ColdLion vendor row that only preview still holds (run 51596195000); never applied anywhere. Superseded by 20261226163906, which lets the merge move that row. Never apply this version.",
    "20261226020012": "PR #8034 (#8033, popcre/designflow-frontend#939): applied to preview (skipped cleanly, run 51257481756), but production apply rolled back cleanly before any write when the FK safety guard caught 1 cascade row in plm.licensing_feedback_mention (and 1 in plm.licensing_attachment) omitted from the snapshot (run 51258345176). Never applied to production. Superseded by 20261226020922 with both tables included in backup, snapshot checksum, lock, and delete. Never apply this version.",
    "20261225182402": "PR #7753 (#4251 first move group copy): preview applies refused it (column drift, then LOCK TABLE outside a transaction, run 49701000926) before any write; never applied anywhere. Superseded by 20261225192728 with identical SQL through the atomic lane. Never apply this version.",
    "20261225163001": "PR #7498 (#7496): preview run 47433015493 was cancelled before writes for finding #7506. Neither preview nor production installed this version. Reissued under 20261225163101 with protected source packets that exclude contact data. Never apply this version.",
    "20261225153110": "PR #7316 (#7315 style guide to character edges): preview apply failed with UNION types text and numeric cannot be matched (run 46499814417); never applied anywhere. Superseded by 20261225153210 with typed nulls. Never apply this version.",
    "20261225151704": "PR #7233 (u2giants/popdam3#1505 no-scrape catalog links): applied to preview, but its production apply hit the statement timeout and rolled back; never applied to production. Superseded by 20261225151804 (folder triples aggregated once). Never apply this version.",
    "20261225151703": (
        "Renumbered from 20261225151602 to 20261225151703 before PR #7228 merged. "
        "Superseded by 20261225151900 with identical executable SQL. Never apply this version."
    ),
    "20261225151603": "PR #7229 (u2giants/popdam3#1505 no-scrape catalog links): preview apply refused by its own self-check, which counted only property-folder keys; never applied anywhere. Superseded by 20261225151704. Never apply this version.",
    "20261225151500": "PR #7217 (u2giants/popdam3#1505 no-scrape catalog links): preview apply failed on a temp-table syntax error; never applied anywhere. Superseded by 20261225151603 with the syntax and a union type cast fixed. Never apply this version.",
    "20261225151400": "PR #7212 (u2giants/popdam3#1430 one-window rebuild job): held by review finding #7213; never applied to production and not needed, because 20261225151300 completed the rebuild on 2026-11-27 and unscheduled itself. Never apply this version.",
    "20261225150800": "PR #7192 (u2giants/popdam3#1430): its single-statement rebuild hit the production statement timeout and rolled back (run 46043726223). Never applied to production. Superseded by 20261225150900 with the same function body and a bounded batch rebuild function. Never apply this version.",
    "20261225150700": "PR #7188 (u2giants/popdam3#1430 vision_ai tags out of the PopSG keyword cache): held from production by review finding #7189. Never applied to production. Superseded by 20261225150800 with the same function body and a guarded rebuild. Never apply this version.",
    "20261225150100": "PR #7164 (u2giants/popdam3#1430 search_dam_documents total_group_files): its first preview apply failed on a syntax error (run 45912159260); the corrected file (PR #7172) applied to preview, but PR #7164 had exhausted its automatic attempts. Never applied to production. Superseded by 20261225150400 with the identical function body. Never apply this version.",
    "20261225130000": "PR #7071 (factory licensor/retailer approvals): its batch was refused at preview because 20261225130200 declared the sandbox-only base 20261116120100 (run 45535905928). Never applied. Superseded by the re-issue 20261225130300/130400/130500 with identical executable SQL. Never apply this version.",
    "20261225130100": "PR #7071 (factory licensor/retailer approvals): its batch was refused at preview because 20261225130200 declared the sandbox-only base 20261116120100 (run 45535905928). Never applied. Superseded by the re-issue 20261225130300/130400/130500 with identical executable SQL. Never apply this version.",
    "20261225130200": "PR #7071 (factory licensor/retailer approvals): its batch was refused at preview because 20261225130200 declared the sandbox-only base 20261116120100 (run 45535905928). Never applied. Superseded by the re-issue 20261225130300/130400/130500 with identical executable SQL. Never apply this version.",
    "20261225091203": "PR #7024 (C2 re-point of public.asset_characters at core.character): its derived-from bases were sandbox catch-ups no ledger outside sandbox holds, so the preview preflight refused three times (runs 45451516994, 45453158775, 45454438874) and the change was parked. Never applied. Superseded by 20261225091406 with identical executable SQL. Never apply this version.",
    "20261225090902": "PR #7006 (S2 drop of PopDAM production-order copy tables): its first derived-from bases were sandbox catch-ups no ledger outside sandbox holds, so the preview preflight refused three times (run 45283352676) and the change was parked. Never applied. Superseded by 20261225091103 with identical executable SQL. Never apply this version.",
    "20261225152505": "PR #7273 (#7272 Core Product Type -> HTS link, production half): parked; the automatic trigger included sandbox half 20261225152504 in its preview allowlist (run 46359692892, foreign-target block). Never applied to preview or production. Superseded by 20261225152708 with the same executable SQL. Never apply this version.",
    "20261225152606": "PR #7280 (#7272 backend grants): parked; preview refused it because 20261225152505 was never applied (run 46363360392). Never applied anywhere. Superseded by 20261225152708, which carries the same grants. Never apply this version.",
}
RETIRED_VERSIONS = frozenset(RETIRED_VERSION_REASONS)
HELD_VERSIONS = frozenset({"20260802170000", "20260802171000"})

# Preview contains this authenticated historical migration, but production does
# not. The repository file exists only to keep source truth aligned with the
# preview ledger. No production allowlist may carry it.
PREVIEW_ONLY_HISTORICAL_RESTORATIONS = {
    "20260817150944",
    "20260824150630",
}

# ---------------------------------------------------------------------------
# MIGRATION TARGET SCOPE (issue #2820)
#
# THE GAP THIS CLOSES. Until now nothing in this repository recorded WHICH
# DATABASE a merged migration is for. Every merged file was implicitly "for the
# shared Supabase projects", so a migration authored against a DIFFERENT
# database appeared in the ledger-drift report as ordinary promotable work: it
# is absent from the production ledger for a legitimate reason, but the checker
# could not tell that apart from a genuinely overdue migration. Acting on one
# would apply schema to a database it was never reviewed against.
#
# THIS IS A TARGET REGISTRY, NOT A SKIP LIST. Each entry names the migration's
# ACTUAL target. Exclusion is DERIVED by comparing that target with the target
# being checked -- it is not asserted per version. A future migration aimed at
# `preview` would therefore still be reported as outstanding on `preview` and
# excluded only on `production`. A bare "skip this version" list would leave the
# next cross-project migration in exactly the same trap.
#
# NEVER SILENT. `classify_pending_version` returns the kind `foreign-target`
# with a reason naming the real target and the issue, and the drift checker
# prints those entries in their own clearly-labelled section. A reader must be
# able to SEE the claim and challenge it; an invisible exclusion is its own
# hazard.
#
# ADDING AN ENTRY IS A SCOPE CLAIM. Record it only when the migration's own
# header and its issue both say so, and cite the issue here.
# ---------------------------------------------------------------------------

# Every target name the repository knows. A registry entry naming anything else
# is a typo or an invented database, and fails closed rather than silently
# excluding a version from a target that does not exist.
KNOWN_MIGRATION_TARGETS = frozenset({"production", "preview", "designflow-nonprod", "designflow-prod"})

FOREIGN_TARGET_MIGRATIONS = {
    "20261226163803": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#4253",
        "note": "Sandbox half of the factory vendor code lookup for #4253 (popcre/designflow-data-syncing#356): creates view dflow.factory_vendor_code on the DesignFlow non-production project. Its own self-check refuses to run where dflow_prod exists; the paired production half is 20261226163802, which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261225171941": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7607",
        "note": "Sandbox order history companion to 20261225171940. Uses the sandbox order source and derives from 20261225171840.",
    },
    "20261225171840": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7607",
        "note": "Sandbox companion to 20261225171839. Derives from sandbox-held 20261225171138. Source excludes shared preview and production.",
    },
    "20261225171239": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7555",
        "note": "Sandbox catch-up: same executable SQL as 20261225171238 (renewal view back to sites only); derives from sandbox-held 20261225171138. Source excludes shared preview and production.",
    },
    "20261225171138": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7555",
        "note": "Sandbox catch-up: same executable SQL as 20261225171137 (factory approval sites one-source cleanup); derives from sandbox-held 20261225164003. Source excludes shared preview and production.",
    },
    "20261225164003": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7555",
        "note": "Sandbox catch-up: same executable SQL as 20261225164002 (factory approval site review fixes, round 3); derives from sandbox-held 20261225163902. Source excludes shared preview and production.",
    },
    "20261225163902": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7555",
        "note": "Sandbox catch-up: same executable SQL as 20261225163901 (factory approval site review fixes); derives from sandbox-held 20261225163801. Source excludes shared preview and production.",
    },
    "20261225163801": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7555",
        "note": "Sandbox catch-up: same executable SQL as 20261225163800 (factory approval sites); merge_factory derives from sandbox-held 20261225130600. Source excludes shared preview and production.",
    },
    "20261225153610": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7335",
        "note": "Work issue popcre/designflow-item-master#205 / #6198 post-retention drop of DesignFlow non-production core.\"merchGroup_retired_20261112\" and core.\"merchGroupHeaders_retired_20261112\". Refused on sandbox (run 46549383438: self-check named dflow_prod together with live schema dflow); superseded by 20261225153710. Shared preview and production are excluded.",
    },
    "20261225153710": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7335",
        "note": "Sandbox reissue of 20261225153610 (popcre/designflow-item-master#205 / #6198): drops DesignFlow non-production core.\"merchGroup_retired_20261112\" and core.\"merchGroupHeaders_retired_20261112\" with the dflow_prod self-check isolated in its own DO block. Shared preview and production are excluded.",
    },
    "20261225152909": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7294",
        "note": "Two NOLOGIN roles for replaying the provider registry and shared runtime config on the dedicated DesignFlow sandbox. The SQL requires the sandbox schema layout and refuses dflow_prod. Production identities come from their own migrations.",
    },
    "20261225130600": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7070",
        "note": "Sandbox catch-up: replays production's 20261225130400 and 20261225130500 (factory approvals) without the pg_cron reminder job the sandbox lacks; merge_factory derives from sandbox-held 20261116120100. Source excludes shared preview and production.",
    },
    "20261225090600": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#6198",
        "note": "Repoints the sandbox category resolver to the current app item table. Shared preview and production are excluded.",
    },
    "20261202130000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6522",
        "note": "Sandbox property-suggestion fixture: ports the production rows for SKUs BG12VDYCP01 and 3FZ27DYNX01 (sku_files_used, dcp asset/property/observation closure, coldlion merch groups) so designflow-backend#408 step 5 can live-proof the suggestion UI on alsand. The sandbox shared schemas have zero rows in every table the feature reads. Data seed only; never applied to shared preview or production.",
    },
    "20261116120100": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 9: Ports absent and changed api, app, core, crm, dflow, pim and plm functions from production (functions touching dflow_prod, dam-only or claimed by other work are deferred). Production already holds them; source excludes shared preview and production.",
    },
    "20261115181438": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 8: Ports pim AI activity triage tables and plm/api/dflow current-state views from production (crm.contact_ext and the dam-backed api views are deferred). Production already holds them; source excludes shared preview and production.",
    },
    "20261115172649": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 7: Ports core franchise, canonical edge and factory tables, current-state views and guard functions from production. Production already holds them; source excludes shared preview and production.",
    },
    "20261115163555": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 6: Ports NBCU, Peanuts and WildBrain lifecycle tables, Sesame property options and their publish functions from production. Production already holds them; source excludes shared preview and production.",
    },
    "20261115163358": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 5: ports licensing consolidation and Disney OPA capture tables, functions and triggers from production. Production already holds them; source excludes shared preview and production.",
    },
    "20261115160800": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 4: ports item assignment, workflow action, production PO and licensor PDF tables from production. Production already holds them; source excludes shared preview and production.",
    },
    "20261115153254": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 3: ports the plm sample tracking tables from production. Production already holds them; source excludes shared preview and production.",
    },
    "20261115133715": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 2: ports the property submission-name functions and triggers of 20261113183820; production already holds them. Source excludes shared preview and production.",
    },
    "20261115133704": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 1: ports the TrackerPlus submission capture tables from production. Production already holds them; source excludes shared preview and production.",
    },
    "20261113233345": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6269",
        "note": "Sandbox-only copy of the 20261113183820 property name columns and api.property_names; the sandbox lacks the scrape tables that migration hooks. Source excludes shared preview and production.",
    },
    "20261013174336": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#3869",
        "note": "Generation 11 performance repair derived from 20261009170724 (the #3869 generation-9 contract, scoped designflow-nonprod-only). The file header names Issue #3869 generation 11 and derived-from 20261009170724; source instructions prohibit shared production/preview apply. Reviewed disposition 2026-11-06 on popcre/shared-db#4540: do not drain. This is target scope, not retirement; it remains in-scope on designflow-nonprod. Separately, production's plm.v_prod_order_sales_order_link body was superseded by applied 20261024234538, so a shared-production apply would be a rollback as well.",
    },
    "20261102215524": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#4578",
        "note": "Complete sandbox Sample Tracking baseline; source and issue explicitly exclude shared preview and production.",
    },
    "20261002135053": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#3869",
        "note": "PR#3873, source issue #3869 and immutable generation 2 contract scope this link change to DesignFlow sandbox only. Source instructions prohibit shared production/preview apply. Exact version confirmed in sandbox ledger October11,2026. This is target scope, not retirement; it remains in-scope on designflow-nonprod.",
    },
    "20261002224215": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#3869",
        "note": "PR#3915, source issue #3869 and immutable generation 5 contract scope this link change to DesignFlow sandbox only. Source instructions prohibit shared production/preview apply. Exact version confirmed in sandbox ledger October11,2026. This is target scope, not retirement; it remains in-scope on designflow-nonprod.",
    },
    "20261006164244": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#3869",
        "note": "PR#3970, source issue #3869 and immutable generation 6 contract scope this link change to DesignFlow sandbox only. Source instructions prohibit shared production/preview apply. Exact version confirmed in sandbox ledger October11,2026. This is target scope, not retirement; it remains in-scope on designflow-nonprod.",
    },
    "20261009170724": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#3869",
        "note": "PR#4143, source issue #3869 and immutable generation 9 contract scope this link change to DesignFlow sandbox only. Source instructions prohibit shared production/preview apply. Exact version confirmed in sandbox ledger October11,2026. This is target scope, not retirement; it remains in-scope on designflow-nonprod.",
    },

    "20261106174810": {
        "target": "designflow-prod",
        "project": "DesignFlow production qsllyeztdwjgirsysgai (popdam)",
        "issue": "#5026",
        "note": "Paired production half of PR#5812 (issue #5020): creates the dflow_prod.mg_combination_description / dflow_prod.item_product_description pairs with audit and human-override guard triggers on the DesignFlow production project only. The migration's own self-check refuses to run where dflow_prod is missing, and the paired sandbox half is version 20261106050346 (issue #5020). This is target scope, not retirement.",
    },
    "20261225152504": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7272",
        "note": "PR#7273, claim #7272 (popcre/designflow-backend#691 step 1.1). Core Product Type -> HTS link sandbox half; the sandbox route refused it (run 46351626581) and 20261225152607 reissues it. Its own self-check refuses to run where dflow_prod exists; the paired production half is 20261225152505. This is target scope, not retirement.",
    },
    "20261225171539": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7583",
        "note": "Claim #7591. Sandbox reissue of 20261225171439 (dual-track style review tables: dflow.style_review, dflow.style_review_field, dflow.mg_parent_intent, dflow.style_number_claim; popcre/designflow-item-master#381 step 1.1); the sandbox route refused the original (run 48415812573). Its own self-check refuses to run where dflow_prod exists; the paired production half is 20261225171440, which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261225192800": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7737",
        "note": "Company-scoped QC orders for sandbox 20261225182200. Production uses 20261225192801.",
    },
    "20261225182200": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7735",
        "note": "Claim #7735. DesignFlow China QC workspace, sandbox half: plm.prod_order_shipment, plm.prod_order_shipment_item, plm.prod_order_qc_photo + isolated qc role category on dflow.\"Roles\" (popcre/designflow-frontend#853). Its own self-check refuses to run where dflow_prod exists; the paired production half is 20261225182201, which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261226015814": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7728",
        "note": "Claim for #7728. EDGEHOME check constraint on the sandbox ColdLion inventory ledger plm.coldlion_inventory_transaction. Its own self-check refuses to run where dflow_prod exists; the paired production half is 20261226015815, which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261225181402": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7717",
        "note": "Claim #7717. Sandbox reissue of 20261225181301 (ColdLion inventory-transaction ledger plm.coldlion_inventory_transaction; popcre/designflow-data-syncing#274); the sandbox route refused the original (run 49374791625). Its own self-check refuses to run where dflow_prod exists; the paired production half is 20261225181302, which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261225181301": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7717",
        "note": "Claim #7717. ColdLion inventory-transaction ledger, sandbox half: plm.coldlion_inventory_transaction on the DesignFlow non-production project (popcre/designflow-data-syncing#274). Its own self-check refuses to run where dflow_prod exists; the paired production half is 20261225181302, which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261225181200": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7704",
        "note": "Claim #7704. Licensing-sheet art file names, sandbox half: nullable art_files_used text[] on plm.\"itemAttachment\", the live item file table on the DesignFlow non-production project (popcre/designflow-backend#845). Its own self-check refuses to run where dflow_prod exists; the paired production half is 20261225181201, which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261226160218": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7998",
        "note": "Claim #7998. Central AI model routes (core.ai_model_endpoint_route and its DesignFlow resolver) on the DesignFlow non-production project, where the production versions 20261225172041, 20261225172141 and 20261225172344 were never applied. Its own self-check refuses to run where dflow_prod exists; production already has these objects. This is target scope, not retirement.",
    },
    "20261226163702": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#4253",
        "note": "Claim #8122 for #4253. Sandbox half of retiring DesignFlow's old character and licensor lists (popcre/designflow-data-syncing#356): archives and drops the dflow copies on the DesignFlow non-production project. Its own self-check refuses to run where dflow_prod exists; the paired production half is 20261226163701, which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261226160020": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#4253",
        "note": "Claim for #4253. Sandbox half of the DesignFlow shared customer list: dflow.customers becomes a view over core.customer on the DesignFlow non-production project (popcre/designflow-data-syncing#356). Its own self-check refuses to run where dflow_prod exists; the paired production half is 20261226014705, already live. This is target scope, not retirement.",
    },
    "20261226015307": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7948",
        "note": "Claim #7948. Points dflow.item_user_assignment and dflow.item_workflow_action at plm.\"RFQItem\" and plm.\"RFQStep\" on the DesignFlow non-production project (popcre/designflow-backend#1044). Its own self-check refuses to run where dflow_prod exists; production has no dflow copies of these tables. Source excludes shared preview and production. This is target scope, not retirement.",
    },
    "20261226014302": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7891",
        "note": "Claim #7891. Moves the plm.\"GridViewState\" and plm.\"GridChildrenLayoutOrder\" id counters past their highest stored ids on the DesignFlow non-production project (popcre/designflow-backend#937). Its own self-check refuses to run where dflow_prod exists; production's counters are already past their highest ids. Source excludes shared preview and production. This is target scope, not retirement.",
    },
    "20261226014101": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7881",
        "note": "Claim #7881. Sandbox reissue of 20261226014001 (moves the plm.\"GridLayout\" id counter plm.\"RFQLayout_id_seq\" past the highest stored id; popcre/designflow-backend#937); the sandbox route refused the original (run 50640818860). Its own self-check refuses to run where dflow_prod exists; production's counter is already past its highest id. Source excludes shared preview and production. This is target scope, not retirement.",
    },
    "20261226014001": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7881",
        "note": "Claim #7881. Moves the plm.\"GridLayout\" id counter plm.\"RFQLayout_id_seq\" past the highest stored id on the DesignFlow non-production project (popcre/designflow-backend#937). Its own self-check refuses to run where dflow_prod exists; production's counter is already past its highest id. Source excludes shared preview and production. This is target scope, not retirement.",
    },
    "20261225193701": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7803",
        "note": "Claim #7803. DesignFlow product_type review comment columns, sandbox half (nullable review_comment, reviewed_by, reviewed_at on dflow.product_type). Its own self-check refuses to run where dflow_prod exists; production half will be paired separately once sandbox is verified and approved. Source excludes shared preview and production. This is target scope, not retirement.",
    },
    "20261225172649": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7676",
        "note": "Claim #7676. Sandbox fix-forward of 20261225172548: nullable attachment_category on plm.\"itemAttachment\", the live item file table on the DesignFlow non-production project (popcre/designflow-frontend#840). Its own self-check refuses to run where dflow_prod exists; production has no plm.\"itemAttachment\" and its half awaits Uma's GATEKEEPER rule 1 approval. Source excludes shared preview and production. This is target scope, not retirement.",
    },
    "20261225172548": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7670",
        "note": "Claim #7670. DesignFlow item file categories, sandbox half (nullable attachment_category on dflow.\"itemAttachment\"; popcre/designflow-frontend#840). Its own self-check refuses to run where dflow_prod exists; production half awaits Uma's GATEKEEPER rule 1 approval on popcre/designflow-frontend#840. Source excludes shared preview and production. This is target scope, not retirement.",
    },
    "20261225172143": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7633",
        "note": "Claim #7634. DesignFlow licensor-compatible product description mapping, sandbox half (dflow.product_type_licensor_description and nullable licensor_description on dflow.item_description_parts and dflow.style_review; popcre/designflow-item-master#381 step 5.2c). Its own self-check refuses to run where dflow_prod exists; production half awaits Uma's GATEKEEPER rule 1 approval on popcre/designflow-item-master#381. Source excludes shared preview and production. This is target scope, not retirement.",
    },
    "20261225171439": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7583",
        "note": "Claim #7584. Dual-track style review tables, sandbox half: creates dflow.style_review, dflow.style_review_field, dflow.mg_parent_intent and dflow.style_number_claim on the DesignFlow non-production project only (popcre/designflow-item-master#381 step 1.1). The migration's own self-check refuses to run where dflow_prod exists, and the paired production half is version 20261225171440 (claim #7585), which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261225152607": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7272",
        "note": "PR#7280, claim #7272. Sandbox reissue of 20261225152504 (Core Product Type -> HTS link tables, plm.\"itemHeader\".hts_auto_source). Its own self-check refuses to run where dflow_prod exists; the paired production half is 20261225152505 with grants 20261225152606, which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261106050346": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#5020",
        "note": "PR#5029, claim #5772. Core Product Type sandbox half: creates the dflow.mg_combination_description / dflow.item_product_description pairs with audit and human-override guard triggers on the DesignFlow non-production project only. The migration's own self-check refuses to run where dflow_prod exists, and the paired production half is issue #5026 (version re-reserved on resume). This is target scope, not retirement.",
    },
    "20261225130904": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7041",
        "note": "Sandbox-only follow-up to 20261225091506 (popcre/designflow-item-master#194 step 5.1): re-points dflow.item_description_parts.item_fk from the stale dflow.\"itemHeader\" copy to plm.\"itemHeader\", the table the sandbox item service writes. The migration's own self-check refuses to run where dflow_prod exists; production keeps dflow_prod.\"itemHeader\" and has no paired half. This is target scope, not retirement.",
    },
    "20261225162900": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox",
        "issue": "#7099",
        "note": "Sandbox search ranking correction. The shared preview and production lanes apply the paired version 20261225162901.",
    },
    "20261225130703": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7095",
        "note": "Claim on #7095. product_type_search revision (set-based division resolution, tuned weights), sandbox half, schema dflow on the DesignFlow non-production project only (popcre/designflow-item-master#194 step 3.1). The migration's own self-check refuses to run where dflow_prod exists, and the paired production half is version 20261225130704 (same issue), which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261225130602": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7095",
        "note": "Claim #7096. Assembled item descriptions search functions, sandbox half: resolve_mg_path, product_type_search and embellishment_phrase_search in schema dflow on the DesignFlow non-production project only (popcre/designflow-item-master#194 step 3.1). The migration's own self-check refuses to run where dflow_prod exists, and the paired production half is version 20261225130603 (same issue), which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261225091506": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#7041",
        "note": "Claim #7042. Assembled item descriptions, sandbox half: creates the nine catalog/parts/convention/display-name tables in schema dflow on the DesignFlow non-production project only (popcre/designflow-item-master#194). The migration's own self-check refuses to run where dflow_prod exists, and the paired production half is version 20261225091507 (same issue), which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261110131459": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#5994",
        "note": "Claim #5995. Core Product Type variant key, sandbox half: adds material and feature_set to dflow.mg_combination_description (+_history) and replaces its three-column unique key with mg_combination_description_variant_key on the DesignFlow non-production project only. The migration's own self-check refuses to run where dflow_prod exists, and the paired production half is version 20261110131508 (same issue), which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261112205825": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#5994",
        "note": "Claim #6199, work issue popcre/designflow-item-master#150. Repoints dflow.item_product_description_item_fk_fkey to plm.\"itemHeader\" (the item table the sandbox site uses) after deleting machine rows whose item is absent there, on the DesignFlow non-production project only. The migration's own self-check refuses to run where dflow_prod exists; production keeps dflow_prod.\"itemHeader\" and has no counterpart. This is target scope, not retirement.",
    },
    "20261113040717": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6224",
        "note": "Work issue popcre/designflow-item-master#205 step 2.2. Catch-up copy of rows changed in core.\"merchGroup\" / \"merchGroupHeaders\" since 20261111222527 into the dflow copies, immediately before the non-production services switch to dflow. The migration's own self-check refuses to run where dflow_prod exists; production has no counterpart. This is target scope, not retirement.",
    },
    "20261113040728": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6225",
        "note": "Work issue popcre/designflow-item-master#205 step 2.2. Renames the stale non-production core.\"merchGroup\" / \"merchGroupHeaders\" to *_retired_20261112 after the services switched to dflow; refuses unless both copies are identical and wherever dflow_prod exists. Production is untouched. This is target scope, not retirement.",
    },
    "20261114040631": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6305",
        "note": "Work issue popcre/designflow-item-master#205 step 3.1 (a). Repoints api.resolve_item_mg_category from the renamed core.\"merchGroup\" to dflow.\"merchGroup\" on the DesignFlow non-production project only (the deployed body fails there with 42P01 since 20261113040728); refuses wherever dflow_prod exists. The production half is version 20261114040632, which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261113192216": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6252",
        "note": "Work issue popcre/designflow-item-master#205 step 3.1 (b). Repoints core.mg_category_merch_group_merch_group_mg_id_fkey from core.\"merchGroup_retired_20261112\" to dflow.\"merchGroup\" on the DesignFlow non-production project only; refuses on any orphan and wherever dflow_prod exists. The production half is version 20261114231235, which the shared preview and production lanes promote normally. This is target scope, not retirement.",
    },
    "20261111222527": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6086",
        "note": "Claim #6087, work issue popcre/designflow-item-master#205 Phase 1. Brings dflow.\"merchGroup\" and dflow.\"merchGroupHeaders\" level with their core copies and repoints the three dflow.mg_combination_description merchandise-group keys to dflow.\"merchGroup\" on the DesignFlow non-production project only. The migration's own self-check refuses to run where dflow_prod exists; production keeps dflow_prod.\"merchGroup\" and has no counterpart. This is target scope, not retirement.",
    },
    "20261112163600": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6136",
        "note": (
            "Issue #6136 (designflow-backend #401), claim text: 'the sandbox apply only'. "
            "Reissue of sandbox UPC catch-up 20261112150000 as derived-from: none so the "
            "guarded sandbox route can apply it: the original's base 20260803150000 is absent "
            "from the sandbox ledger and the sandbox workflow does not expose a derivation "
            "override (sandbox dry-run run 43247505616 refused the original). Adds the "
            "dflow.\"itemDetail\" identity/sync columns, the partial identity index and the "
            "dflow.item_detail_upc view on the DesignFlow sandbox only. Shared preview and "
            "production already carry the 20260803150000 / 20261112150000 contract; every "
            "statement is a no-op there. Review finding #6139 flagged the absent registration "
            "of the sibling catch-up as a scope leak. This is target scope, not retirement."
        ),
    },
    "20260909121403": {
        "target": "designflow-nonprod",
        "project": (
            "the DesignFlow consolidated non-production Supabase project "
            "(reached by the DB_*_SANDBOX settings in GCP project "
            "lithe-breaker-323913) -- neither shared production nor the "
            "shared-db-schema-rehearsal preview branch"
        ),
        "issue": "#2403",
        "note": (
            "Creates the empty, isolated `hts_rag_split` schema transcribed from the "
            "read-only structure dump of the live DesignFlow non-production database, "
            "as the second physical target for the designflow-backend "
            "HTS_RAG_DB_ENABLED pilot. It was never reviewed against shared production."
        ),
    },
    "20261116123000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 1 table-ACL companion (review finding #6359): restores the source's append-only table privilege block that the 20261115133704 port dropped. Applies after 20261115133704; that version's merged copy is unmodified. Source excludes shared preview and production.",
    },
    "20261116124000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 10: additive indexes, constraints and triggers copied from production, and a forward fix for batch 9. Source excludes shared preview and production.",
    },
    "20261204000900": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6584",
        "note": "Sandbox half of 20261204000800: creates core.merchGroupRepairJournal only, because the sandbox has no dflow_prod schema. Source excludes shared preview and production.",
    },
    "20261117130000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 11: replays 20261113183820's core.property checks and link index, plus production's Coldlion licensor/property sync functions, MG05 licensor guard and relationship/crosswalk triggers with production's exact EXECUTE grants. Source excludes shared preview and production.",
    },
    "20261118030000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 12: reshapes constraints, columns, one index and four policies that exist on both sides but differ, to production's exact definitions. Source excludes shared preview and production.",
    },
    "20261119060000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 13: copies production's existing character_alias, taxonomy_source_ref, CRM contact/customer structure, CRM api functions and related triggers with production's exact grants. Source excludes shared preview and production.",
    },
    "20261121000000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 14: api.crm_ingested_domain_list customer columns and grants, and core lookup-table user links pointed at the DesignFlow user table as in production. Source excludes shared preview and production.",
    },
    "20261121100000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 15: production's current plm.guard_production_po_number() body. Source excludes shared preview and production.",
    },
    "20261201100000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 16: owner-approved copy of production's dam, hts_rag, archive and public structure (no rows), excluding production service logins. Source excludes shared preview and production.",
    },
    "20261201200000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 17: production's appended columns on api.source_resolution and three plm ColdLion views, plus api.source_resolution grants. Source excludes shared preview and production.",
    },
    "20261203000000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6356",
        "note": "Sandbox catch-up batch 18: production's current definitions and EXECUTE grants for seven functions changed on 2026-11-16. Source excludes shared preview and production.",
    },
    "20261220000000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6472",
        "note": "Sandbox catch-up batch 19: replays nine production migrations (hts_rag embeddings and code6 stats, dam text vectors and health, gated style-guide views, dam search word forms and named lookup) with grants to absent production service logins made conditional. Source excludes shared preview and production.",
    },
    "20261223000000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6472",
        "note": "Sandbox catch-up batch 20: replaces batch 19 and replays sixteen production migrations (hts_rag embeddings and stats, dam text vectors and health, the full search_dam_documents chain, gated style-guide views, word forms, named lookup) with grants to absent production service logins omitted. Source excludes shared preview and production.",
    },
    "20261223010000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6472",
        "note": "Sandbox catch-up batch 21: replays the remaining production dam search chain, licensor submission identifiers, style-guide grants and preview side-table count, plus one production index without a migration file; grants to absent production service logins omitted. Source excludes shared preview and production.",
    },
    "20261223020000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6472",
        "note": "Sandbox catch-up batch 22: batch 21 plus production's explicit EXECUTE grants on the 8-argument search_dam_documents first. Source excludes shared preview and production.",
    },
    "20261224000000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6472",
        "note": "Sandbox catch-up batch 23: drops the sandbox-only 7-argument search_dam_documents, then replays the rest of the production dam search chain and related versions; grants to absent production service logins omitted. Source excludes shared preview and production.",
    },
    "20261224010000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6472",
        "note": "Sandbox catch-up batch 24: replays the remaining production dam search word forms, named lookup, style-guide grants, visibility pretest, licensor submission identifiers and preview side-table count; no pg_cron on the sandbox, so the word-form backfill runs inline. Source excludes shared preview and production.",
    },
    "20261225000000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6472",
        "note": "Sandbox catch-up batch 25: replays production's three dam word-form backfill migrations (084303, 084403, 084604) without scheduling the pg_cron job the sandbox lacks. Source excludes shared preview and production.",
    },
    "20261225010000": {
        "target": "designflow-nonprod",
        "project": "DesignFlow sandbox xupnyeifmpsacrqahwwm",
        "issue": "#6472",
        "note": "Sandbox catch-up batch 26: replays production's 20261222100000 and 20261224120000 search_dam_documents changes. Source excludes shared preview and production.",
    },
}

for _version, _entry in FOREIGN_TARGET_MIGRATIONS.items():
    # ValueError, not GuardError: this runs at IMPORT time and GuardError is
    # defined further down the module. A bad entry must fail loudly on import.
    if _entry["target"] not in KNOWN_MIGRATION_TARGETS:
        raise ValueError(
            f"migration {_version} declares unknown target {_entry['target']!r}; "
            f"known targets: {', '.join(sorted(KNOWN_MIGRATION_TARGETS))}"
        )
del _version, _entry


def foreign_target_entry(version: str, target: str) -> dict[str, str] | None:
    """The scope record for ``version`` when it is NOT meant for ``target``.

    Returns ``None`` when the version has no recorded target (the normal case --
    an unregistered migration is treated as in scope, so forgetting to register
    something can only ever OVER-report, never hide work) or when its recorded
    target IS the one being checked.
    """
    entry = FOREIGN_TARGET_MIGRATIONS.get(version)
    if entry is None or entry["target"] == target:
        return None
    return entry

# The four unblocked above. This is ENFORCED, not documentary: `parse_allowlist`
# requires an allowlist to contain either ALL FOUR or NONE of them. AGENTS.md
# section 6.8 forbids unblocking them "one at a time, a few at a time, or just
# the safe ones -- there is no size of subset that makes it allowed", because a
# partial set hands a half-composable batch to a forward-only lane and leaves
# production PARTIALLY PROMOTED with no undo.
BUNDLE_20260804 = {
    "20260726030000",
    "20260726031000",
    "20260726032000",
    "20260726180000",
}

# AGENTS.md section 6.5 -- OWNER RULING (Albert Hazan, 2026-08-03), "hold it and
# ship it together with the removal work".
#
# NEITHER of these two may reach production by ANY route until the `FR`
# "FRIENDS TV" REMOVAL work is ready to ship with them, as ONE bounded apply in
# dependency order. Not alone, not as a pair, not inside a wider backlog sweep,
# not via `--include-all`, not re-issued under a fresh timestamp.
#
# WHY the block is here and not in HARD_BLOCKED. HARD_BLOCKED means "never, by
# any route, full stop". Section 6.5 is NOT that: it names a legal future event.
# Putting these in HARD_BLOCKED would force a GUARD EDIT to perform a promotion
# the owner has already authorised -- the wrong shape, and the kind of edit that
# gets made carelessly under deadline. So this is a CO-PRESENCE rule instead,
# the same shape as the 6.8 all-four-or-none rule above: the two held versions
# are legal in an allowlist if and only if the whole FR ship set is in it too.
#
# Unblocking is therefore a DATA change, not a policy change: when the removal
# migrations exist, list their versions in FR_REMOVAL_VERSIONS below and the
# combined promotion parses. Until then FR_REMOVAL_VERSIONS is empty, so any
# allowlist containing either held version is refused -- which is exactly right,
# because the one legal event cannot yet be assembled.
#
# ***** THE VERSION STRINGS BELOW ARE A SAFETY CONTROL, NOT A FILE INDEX. *****
#
# Issue #1182: on 2026-08-18 `--supersede-active-claim-version` renamed the
# guarded forward migration from 20260817232425 to 20260818174350 and this set
# was NOT updated. The old string then named nothing, and the file that really
# existed sat in NO hold set at all -- one allowlist away from leaving `FR`
# inactive on production forever. Nothing caught it but an independent review.
#
# If you rename or re-reserve a migration that appears here, you MUST change it
# here in the same commit. `test_every_hold_set_member_is_a_real_migration_file`
# now fails the build if you forget.
FR_HELD_20260803 = {
    # plm.import_master_data preserves curated licensor/property status.
    "20260802170000",
    # Fresh guarded replacement for held historical version 20260802171000.
    # RE-RESERVED 2026-08-18 from 20260817232425 (issue #1182). The old string
    # names no file; never reintroduce it here.
    "20260818174350",
}

# The `FR` removal migrations. POPULATED 2026-08-20 (issue #1339) by the change
# that added the file, which is the ONLY legitimate way this set ever grows:
# the hold releases by DATA, never by editing the co-presence check below.
#
# 20260820183334 erases core.licensor `FR` "FRIENDS TV" outright, on the owner's
# 2026-08-03 ruling reaffirmed 2026-08-20 ("erase FRIENDS TV completely"). It
# extends the licensing write guard to cover DELETE and performs the removal
# through a one-use transaction-bound authorization, so the destructive step is
# audited rather than routed around.
#
# THE SAME SAFETY-CONTROL RULE APPLIES TO THIS STRING as to the ones above
# (issue #1182): it is not a file index. If this migration is ever renamed or
# re-reserved, change it here, in
# `test_every_hold_set_member_is_a_real_migration_file`, and in AGENTS.md 6.5,
# all in the same commit.
FR_REMOVAL_VERSIONS: set[str] = {
    # Erase core.licensor FR "FRIENDS TV" (#1339).
    "20260820183334",
}

# Narrow prerequisite that lets the held owner-ruling migration cross the
# licensing guard only under its exact migration identity. It remains held with
# the FR bundle and is not itself removal work, so it must never make an empty
# FR_REMOVAL_VERSIONS set appear complete.
#
# IT IS HELD IN ITS OWN RIGHT, NOT ONLY AS A COMPANION (fixed 2026-08-18, #1145
# review). AGENTS.md 6.5 says in terms: "Neither 20260802170000, compatibility
# prerequisite 20260817225127, nor guarded replacement 20260818174350 may reach
# production until the FR removal work is ready with them. Not alone, not as a
# subset." The rule is the owner's; the code used to enforce it only when an
# FR_HELD member was ALSO in the allowlist, so `20260817225127` promoted ALONE
# parsed clean. The prose is authoritative, so `parse_allowlist` now triggers
# the 6.5 refusal on ANY member of FR_SHIP_SET_HOLD, this set included.
FR_COMPATIBILITY_VERSIONS = {"20260817225127"}

# Every version AGENTS.md 6.5 holds. Presence of ANY ONE of these in an
# allowlist triggers the 6.5 co-presence rule. Removal members are required to
# complete a legal ship set but are not themselves a trigger, because until
# FR_REMOVAL_VERSIONS is populated there is nothing to trigger on.
FR_SHIP_SET_HOLD = FR_HELD_20260803 | FR_COMPATIBILITY_VERSIONS


# ---------------------------------------------------------------------------
# SECURITY CO-PRESENCE RULES (added 2026-08-10, issue #660)
#
# Each entry is: "if the CREATE migration is in the allowlist, the FIX migration
# must be too". Between the create and its fix, production sits in a state the
# owner would not accept, so the two must land in one bounded apply.
#
# ****** THE RULE IS ONE-DIRECTIONAL, AND THAT IS DELIBERATE. ******
#
# Read this before you "make it symmetric for consistency". It is the single
# most important property of this block.
#
# `validate_candidates()` REFUSES any allowlist containing a version that is
# already applied on production. So consider the exact scenario these rules
# exist for: a bounded apply dies after the CREATE migration has landed and
# before the FIX migration runs. Production is now in the insecure state. The
# only legal recovery allowlist is the FIX ALONE -- the create cannot be
# re-listed, because it is applied.
#
# A symmetric rule ("the fix requires the create") would REFUSE that recovery.
# The operator's only way out would be to EDIT THIS SAFETY GUARD, under
# time pressure, while production sits exposed. That is precisely the shape of
# change that gets made carelessly, and it is why AGENTS.md 6.5 was written as a
# co-presence rule rather than a HARD_BLOCKED entry in the first place.
#
# So: `20260810090000` ALONE is legal. `20260810080000` ALONE is legal.
# `20260810110000` + `20260810120000` without `20260810030000` is legal.
# There are explicit tests for each of those recovery cases; if you change this
# structure and they still pass, you have broken the tests, not proved the change.
#
# ****** ONE-DIRECTIONAL IS NOT THE SAME AS "SILENT ONCE THE CREATE LANDS". ******
#
# Issue #672 item 1. The rule fires when the create is in the ALLOWLIST **or**
# already in the LEDGER. What stays one-directional is which versions it
# DEMANDS: it demands the outstanding fixes, never the create. So a recovery run
# after a mid-batch abort is still legal -- it just has to carry EVERY fix that
# is not yet applied, instead of an arbitrary subset. `20260810110000` ALONE
# with `20260810030000` already applied is REFUSED, because it leaves
# `20260810120000` unapplied and production holding the wrong read claim with
# `service_role` still able to INSERT. `20260810110000` + `20260810120000`
# together is ACCEPTED in that same state. See `parse_allowlist`.
#
# NOT LISTED HERE, ON PURPOSE: `20260810110000` also alters `api.dam_order_list`,
# which `20260810010000` creates. That is a DEPENDENCY, not a policy, and it is
# already enforced by `preflight_batch` -- which reads the real production ledger
# and therefore stays silent when `20260810010000` is already applied. Encoding
# it here would be ledger-blind and would break exactly the recovery case above.
# Dependencies belong in the preflight; policy belongs here.
#
# ALSO NOT LISTED, ON PURPOSE: `20260810030000` (Warner) does NOT require
# `20260810180000`. 20260810180000 touches only the 23 plm.pmt_* and 16
# plm.nbcu_* tables; Warner's `20260810110000` already revokes the full
# PostgreSQL 17 set (update, delete, truncate, references, trigger, maintain) and
# is the pattern 20260810180000 brings the other two up to. Adding it to the
# Warner rule would couple three landing schemas that do not depend on each
# other and would enlarge every Warner recovery allowlist for no security gain.
# A co-presence rule is a claim that promoting X without Y leaves production
# insecure; that claim is not true here, and a rule that is not true is a rule
# the next operator learns to route around.
#
# WHY `20260810180000` IS SAFE AS A REQUIRED FIX ON BOTH RULES. It is a FIX in
# two rules and a CREATE in none, so `test_no_rule_is_symmetric` still holds and
# `20260810180000` ALONE remains a legal allowlist. That matters more here than
# usual: every one of its 39 table references goes through `execute format(...)`,
# which `preflight_batch` explicitly does not model, so the migration itself
# handles a missing family all-or-nothing from a catalog read instead of
# aborting mid-batch. The rules below stop the lane producing that state; the
# migration copes if anything else does.
CO_PRESENCE_RULES: tuple[tuple[str, frozenset[str], str], ...] = (
    (
        # Paramount
        "20260810020000",
        frozenset({"20260810090000", "20260810180000"}),
        "20260810020000 creates the Paramount Creative Library landing schema and "
        "leaves `service_role` holding TRUNCATE on 23 tables. TRUNCATE does not "
        "fire the row-level triggers those tables rely on, so between these two "
        "migrations production is one statement away from silently bypassing "
        "every one of them. 20260810090000 is the loader target guard and the "
        "TRUNCATE revoke. 20260810180000 COMPLETES that fix and is required with "
        "it: 20260810090000 was written against the pre-PostgreSQL-17 privilege "
        "list and revokes only TRUNCATE and TRIGGER, leaving REFERENCES and "
        "MAINTAIN on all 23 tables (issue #664). 20260810180000 also narrows the "
        "plm schema default privilege that hands every new table all eight bits "
        "at CREATE TABLE, before any GRANT in the creating migration runs (issue "
        "#649); promoting the create without it re-opens that hole on 23 more "
        "tables and loses the one chance to prevent rather than repair it.",
    ),
    (
        # NBCU
        "20260810070000",
        frozenset({"20260810080000", "20260810180000"}),
        "20260810070000 creates the NBCU creative-asset landing schema with "
        "default-granted write privileges still in place. 20260810080000 revokes "
        "them. Promoting the create without the revoke leaves production writable "
        "by roles that must not write there. 20260810180000 is required for the "
        "same reason it is required alongside Paramount: 20260810080000 revokes "
        "only UPDATE, DELETE and TRUNCATE and leaves REFERENCES, TRIGGER and "
        "MAINTAIN on all 16 tables (issue #664), and only 20260810180000 closes "
        "the plm schema default-privilege hole behind them (issue #649).",
    ),
    (
        # Warner
        "20260810030000",
        frozenset({"20260810110000", "20260810120000"}),
        "20260810030000 creates the Warner STARLABS landing schema before its "
        "grants, RLS and read-claim corrections exist. 20260810110000 applies the "
        "grants/RLS (and makes api.dam_order_list security-invoker); "
        "20260810120000 corrects the read claim and revokes the service_role "
        "INSERT. All three land together or not at all.",
    ),
    (
        # Disney DCP Vault (issue #665)
        "20260810190000",
        frozenset({"20260810190100"}),
        "20260810190000 creates the nine plm.dcp_* Disney DCP Vault landing tables, the "
        "frozen row-hash function and the immutability triggers, but NO loader. The only "
        "path to plm.dcp_crawl.status = 'complete' is plm.finalize_dcp_crawl, and the only "
        "way to put a row in any of the nine tables is the chunked loader -- both live in "
        "20260810190100. Promoting the create alone therefore leaves production holding "
        "nine permanently empty tables that cannot be loaded, cannot be finalized, and "
        "whose immutability triggers can never arm because no crawl can ever reach "
        "'complete'. That is a half-build, not a shippable state, and the two were "
        "authored as one bounded change. "
        "DIRECTION, DELIBERATE, READ THE HEADER COMMENT BEFORE 'FIXING' IT: the create "
        "requires the loader, NOT the reverse. Stating it the other way round -- "
        "'20260810190100 requires 20260810190000' -- would be the obvious reading of the "
        "dependency and would be WRONG here, because validate_candidates refuses any "
        "allowlist naming an already-applied version. A batch that died between the two "
        "can only be recovered by an allowlist of 20260810190100 ALONE, and the reversed "
        "rule would refuse exactly that recovery and force an edit of this safety guard "
        "while production sat half-built. The genuine 'the loader needs its tables' "
        "dependency is ledger-aware and belongs to preflight_batch, which reads the real "
        "production ledger and stays silent once 20260810190000 is applied.",
    ),
)


# ---------------------------------------------------------------------------
# ATOMIC BATCHES (added 2026-08-11)
#
# ****** TWO PROVENANCES, ONE MECHANISM (issue #784, added 2026-08-12). ******
#
# Read this before deciding an entry is mislabelled. Every entry below states
# the same enforced property -- PRODUCTION MUST NOT COME TO REST INSIDE THIS SET
# -- but it is derived from the contract in one of two ways, and the `basis`
# field says which:
#
#   "ATOMIC"     the contract's section 5 table declares the batch atomic in so
#                many words. B1, B3, B7, B9 (and B10a, B10c in section 5A.4).
#
#   "NEVER-REST" the contract does NOT use the word atomic, but its section 6
#                never-rest list names EVERY member of the batch except the
#                last, and section 6's legal-resting-point list names that last
#                member. The set of legal resting states is therefore exactly
#                {none of it, all of it} -- mechanically identical to atomic,
#                derived rather than declared. B2, B4, B5, B6, B8.
#
# WHY ONE MECHANISM AND NOT TWO. Issue #784 asked for the shape to be decided
# first, and warned that the non-atomic batches "are not all-or-nothing like the
# atomic four". They were checked one by one against section 6 and they ARE: for
# each of B2, B4, B5, B6 and B8 the contract forbids resting on every member but
# the terminal one, so "an allowlist may not stop at a version section 6 forbids
# resting on" and "all members or none" describe the same set of accepted
# allowlists. Inventing a second checker to express an identical rule would give
# the lane two places to look and two places to drift. If a future batch ever
# gains a genuine INTERNAL legal resting point, that is when a second shape is
# warranted -- and it must be added with the contract text quoted beside it,
# never by weakening this one.
#
# B4 IS INCLUDED THOUGH #784 DID NOT NAME IT. #784 listed B2, B5, B6 and B8.
# Section 6 names `20260731210000` (B4's first of two) as a never-rest state and
# `20260731220000` as its legal resting point, so B4 is the same gap by the same
# derivation. Leaving it out because an issue body did not list it would rebuild
# the exact defect -- a rule that exists only in prose -- for one batch, and
# AGENTS.md 4.3 is explicit that the CONTRACT is the authority for batch
# membership, never an issue body. B4 is already applied to production, so the
# entry is inert today; it is here so the mechanism has no hole in it.
#
# THE COVERAGE IS PINNED BY A TEST, NOT BY THIS COMMENT. `test_every_section_6
# _never_rest_version_is_enforced` parses the contract's own section 6 list and
# asserts every version in it belongs to a registered batch and is not that
# batch's terminal member. That is what stops the next never-rest state from
# being added to the contract and enforced by nothing.
#
# docs/production-promotion-app-tolerance-contract.md declares FOUR of its nine
# promotion batches ATOMIC -- B1, B3, B7 and B9 (contract section 5 table, and
# section 10: "B1, B3, B7 and B9 are atomic. Do not split them, whatever a
# description implies"). Until today that was PROSE ONLY. The guard encoded
# fragments of it -- BUNDLE_20260804 covers four of B1's eleven files, and the
# CO_PRESENCE_RULES cover four of B9's fourteen -- and nothing at all for B3 or
# B7.
#
# The hole was not theoretical. `20260810050000` sits inside atomic B9 and
# appeared in NO HARD_BLOCKED entry, NO bundle and NO co-presence rule, so a
# single-file allowlist of `20260810050000` alone PASSED this guard while
# violating the contract. That is the exact shortcut that would let issue #729
# ship early and leave production at rest inside the Warner window (contract
# section 6: eight tables of confidential STARLABS data readable by every
# authenticated account). A guard that reads as strict and behaves as permissive
# is worse than no guard, because people trust it.
#
# WHY A NEW CONSTANT RATHER THAN AN EXISTING MECHANISM. The shape needed here is
# ALL-OR-NONE over a named set -- exactly BUNDLE_20260804's shape, and NOT
# CO_PRESENCE_RULES' shape (which is one-directional create-implies-fix, and must
# stay that way; see its header). So this generalises the BUNDLE mechanism to N
# named sets instead of inventing a parallel system. BUNDLE_20260804 is kept
# where it is: it is a SUBSET of B1 with its own independent provenance
# (AGENTS.md section 6.8, an owner ruling about unblocking, not about batching),
# it is enforced ledger-blind in `parse_allowlist` so no subcommand can route
# around it, and deleting it would lose that ruling. The two checks agree; the
# stricter one wins, which is the safe direction.
#
# ****** THE CHECK IS LEDGER-AWARE, AND THAT IS DELIBERATE. ******
#
# Read this before you "simplify" it into a plain all-or-none set check.
#
# `validate_candidates()` REFUSES any allowlist containing a version that is
# already applied on production. So consider the scenario this lane must survive:
# a bounded apply of atomic B9 dies at file 13 of 14. Thirteen versions are now
# in the production ledger. The ONLY legal recovery allowlist is the fourteenth
# ALONE -- the thirteen cannot be re-listed.
#
# A ledger-blind all-or-none rule would REFUSE that recovery. The operator's only
# way out would be to EDIT THIS SAFETY GUARD, at 2am, while production sat in one
# of the three exposed states in contract section 6. That is precisely the shape
# of change that gets made carelessly, and it is the same reasoning that made
# AGENTS.md 6.5 a co-presence rule instead of a HARD_BLOCKED entry.
#
# So the requirement is stated the way the contract actually means it: PRODUCTION
# MUST NOT COME TO REST INSIDE AN ATOMIC BATCH. Required membership is therefore
# `members - already_applied`. Completing a batch is always legal; stopping short
# of finishing one never is. There are explicit tests for the resume case; if you
# make this ledger-blind and they still pass, you have broken the tests, not
# proved the change.
#
# MEMBERSHIP IS TRANSCRIBED FROM THE CONTRACT, NOT INFERRED. Each set below is
# the batch's never-rest versions from contract section 6 plus that batch's one
# legal resting point from the same section, and each count reconciles exactly
# with the section 5 table -- EXCEPT B3, which carries one SECURITY appendage the
# contract predates: 20260812020000 (issue #822, the service_role TRUNCATE revoke
# on three append-only tables plus core.property_alias). So the guard counts are (11, 11, 6, 14) while
# the contract's functional section-5 counts stay (11, 10, 6, 14). The divergence
# is deliberate and is documented in the B3 entry below; the contract's ten are a
# strict subset of the guard's eleven.
#
# B3/B4 OVERLAP, RESOLVED: `20260731150000` and `20260731153000` (PopSG) are
# recorded on issues #773 and #710 as appearing in both batch definitions. The
# contract as it stands today does NOT carry that defect -- its section 5
# correction note ("The two PopSG files therefore belong INSIDE B3, making B3 ten
# files and B4 two") and its section 6 lists are consistent. The two versions are
# encoded here as B3 members and B4 is not an atomic batch, so the overlap is not
# reproduced in the guard.
ATOMIC_BATCHES: tuple[tuple[str, str, str, frozenset[str]], ...] = (
    (
        "B1",
        "ATOMIC",
        "the ColdLion circuit-breaker batch. It carries the BUNDLE_20260804 "
        "four AND the sync_coldlion_licensors_properties 2-arg -> 3-arg "
        "signature change at 20260726030000, whose 2-arg predecessor is created "
        "by 20260724060000/061000. The breaker is only fully armed and "
        "gap-closed by 20260728134500.",
        frozenset(
            {
                "20260724060000",
                "20260724061000",
                "20260726030000",
                "20260726031000",
                "20260726032000",
                "20260726180000",
                "20260727221500",
                "20260727223000",
                "20260727224500",
                "20260727230000",
                "20260728134500",
            }
        ),
    ),
    (
        "B2",
        "NEVER-REST",
        "the ClickUp importer batch. Contract section 6 forbids resting after "
        "20260728171500 and after 20260728174500, and lists 20260728181500 as "
        "the batch's only legal resting point -- so the legal states are none of "
        "it or all of it. 20260728174500 creates the ClickUp incremental "
        "importer and 20260728181500 corrects it: resting between them ships a "
        "KNOWN-DEFECTIVE importer to production. (Contract section 7.3 also "
        "records this batch as the one most likely to abort, so a partial "
        "landing here is not a hypothetical.)",
        frozenset(
            {
                "20260728171500",
                "20260728174500",
                "20260728181500",
            }
        ),
    ),
    (
        "B3",
        "ATOMIC",
        "the plm.promote_coldlion_source_owned chain. Eight successive bodies of "
        "the same function, of which only the eighth (20260731200000) is safe to "
        "rest on functionally. Earlier bodies leave a known ambiguous-column "
        "runtime error, broken absence detection, no serialization lock, or "
        "INCOMPLETE PROVENANCE, which is UNRECOVERABLE after the fact. The two "
        "PopSG files (20260731150000, 20260731153000) sort inside this span, and "
        "`supabase db push` applies in version order, so they cannot be "
        "leapfrogged into a later batch. 20260812020000 is the SECURITY appendage "
        "added by issue #822: the creates in this span `grant all` (including "
        "TRUNCATE) to service_role on three append-only evidence/decision tables "
        "plus core.property_alias (controlled shared alias truth whose writes go "
        "through public.promote_property_alias_batch()). For the three append-only "
        "tables, TRUNCATE does not fire the BEFORE UPDATE OR DELETE row triggers "
        "that enforce their append-only semantics -- so service_role is one "
        "statement away from silently wiping them; core.property_alias is revoked "
        "alongside as defense in depth. 20260812020000 revokes truncate plus the "
        "DDL-adjacent bits and keeps the DML, so production must not rest at "
        "20260731200000 without it. It sorts after every other member, so the "
        "revoke runs once the over-grant exists; the recovery allowlist of "
        "20260812020000 ALONE remains legal once the rest of B3 has landed "
        "(validate_candidates refuses to re-list applied versions).",
        frozenset(
            {
                "20260729230000",
                "20260729234500",
                "20260729235500",
                "20260730000500",
                "20260731150000",
                "20260731153000",
                "20260731163000",
                "20260731180000",
                "20260731190000",
                "20260731200000",
                "20260812020000",
            }
        ),
    ),
    (
        "B4",
        "NEVER-REST",
        "the core.licensor alias batch. Contract section 6 forbids resting after "
        "20260731210000 and lists 20260731220000 as the legal resting point, so "
        "the alias table must not land without the owner-approved remaining five "
        "aliases that fill it. NOT NAMED BY #784 -- derived from section 6 by "
        "the same rule as B2/B5/B6/B8; see the header. Already applied to "
        "production, so this entry is inert today and exists so the mechanism "
        "has no hole.",
        frozenset(
            {
                "20260731210000",
                "20260731220000",
            }
        ),
    ),
    (
        "B5",
        "NEVER-REST",
        "the taxonomy alert acknowledgement RPC and its three corrections. "
        "Contract section 6 forbids resting after 20260802140000, 20260802141000 "
        "and 20260802150000, and lists 20260802160000 as the legal resting "
        "point. 20260802160000 fixes the EFFECTIVE-ROLE CHECK, so every earlier "
        "resting state leaves the acknowledgement RPC judging the wrong "
        "principal. NOTE: the two AGENTS.md 6.5 held versions (20260802170000, "
        "20260802171000) sort just above 20260802160000 and are deliberately NOT "
        "members -- FR_HELD_20260803 refuses them by a separate, stricter rule.",
        frozenset(
            {
                "20260802140000",
                "20260802141000",
                "20260802150000",
                "20260802160000",
            }
        ),
    ),
    (
        "B6",
        "NEVER-REST",
        "the item identity/UPC contract, temp status watch and taxonomy baseline "
        "pins. Contract section 6 forbids resting after 20260803150000, "
        "20260803200000, 20260803201000 and 20260804120000, and lists "
        "20260804120100 as the legal resting point. 20260804120100 drops the "
        "8-arg trip_taxonomy_circuit_breaker and re-creates it, so resting "
        "before it leaves the pin table without its environment/provenance "
        "columns.",
        frozenset(
            {
                "20260803150000",
                "20260803200000",
                "20260803201000",
                "20260804120000",
                "20260804120100",
            }
        ),
    ),
    (
        "B7",
        "ATOMIC",
        "the Disney OPA batch. 20260807190000 does `drop view if exists "
        "api.opa_property_reconciliation` followed by a `create view` -- a "
        "genuine column-set change that `create or replace view` cannot do, so "
        "there is a window with NO VIEW AT ALL. It is also a security fix, not "
        "optional polish, and it is the third link of the "
        "plm.sync_opa_property_character chain (170100 -> 180000 -> 190000). "
        "Rest only after 20260807200000.",
        frozenset(
            {
                "20260807030000",
                "20260807170000",
                "20260807170100",
                "20260807180000",
                "20260807190000",
                "20260807200000",
            }
        ),
    ),
    (
        "B8",
        "NEVER-REST",
        "the core.product_size / core.product_depth foundation, both seeds, the "
        "guarded importer, the api pickers and the DB Data Admin mutations. "
        "Contract section 6 forbids resting after 20260809170000, 20260809170100, "
        "20260809170200, 20260809170300 and 20260809170400, and lists "
        "20260809170500 as the legal resting point. A HALF-SEEDED "
        "core.product_size is the single failure PopDAM swallows SILENTLY -- it "
        "falls back to style_groups.size_name, which looks plausible and is "
        "wrong (contract section 3.2). There is no monitoring that would catch "
        "it, so this batch's partial state is discovered by a user or not at all.",
        frozenset(
            {
                "20260809170000",
                "20260809170100",
                "20260809170200",
                "20260809170300",
                "20260809170400",
                "20260809170500",
            }
        ),
    ),
    (
        "B9",
        "ATOMIC",
        "the licensor landing batch. It carries all three security co-presence "
        "pairs (Paramount TRUNCATE, Warner `using (true)`, NBCU direct write -- "
        "the three worst resting states in the whole backlog), the "
        "api.dam_order_list security_invoker fix that 20260810010000 needs, and "
        "both DAM function chains. The contract states there is NO safe internal "
        "boundary anywhere in it. Resting between 20260810030000 and "
        "20260810110000 leaves eight tables of confidential Warner STARLABS data "
        "readable by EVERY authenticated account in the shared project.",
        frozenset(
            {
                "20260810010000",
                "20260810020000",
                "20260810030000",
                "20260810050000",
                "20260810060000",
                "20260810070000",
                "20260810080000",
                "20260810090000",
                "20260810100000",
                "20260810110000",
                "20260810120000",
                "20260810130000",
                "20260810160000",
                "20260810170000",
            }
        ),
    ),
    (
        # Issue #819, contract section 5A.4 and 5A.8.
        "B10a",
        "ATOMIC",
        "the Disney DCP Vault source landing plus its chunked loader. "
        "20260810190000 creates nine plm.dcp_* tables, the frozen row-hash "
        "function and the immutability triggers but NO loader; 20260810190100 "
        "supplies the chunked loader, plm.dcp_chunk_ledger and "
        "plm.finalize_dcp_crawl -- the only CHECKED path to "
        "dcp_crawl.status = 'complete'. State the exposure accurately, because "
        "the loose version of it was wrong: 20260810190000 grants service_role "
        "select AND insert and installs no header INSERT trigger, so a caller "
        "CAN write rows directly and can insert a dcp_crawl row already marked "
        "'complete', arming the immutability triggers over data nothing ever "
        "validated. That is worse than 'nothing can happen', not better. What "
        "is missing between the pair is the supported, checked, finalizable "
        "path -- not the ability to write. "
        "WHY THIS ENTRY EXISTS ALONGSIDE THE CO-PRESENCE RULE, which already "
        "covers the pair one-directionally (issue #665): the co-presence rule "
        "fires on the CREATE, so it is the right tool for 'the create must "
        "carry its fix'. This entry states the batch property the contract "
        "actually declares -- B10a is ATOMIC (section 5A.4) -- and section 5A.8 "
        "names registering B10a and B10c in ATOMIC_BATCHES as the correct fix. "
        "The two checks agree and the stricter one wins, which is the safe "
        "direction; neither is redundant, because deleting either would leave a "
        "claim the contract makes with nothing behind it.",
        frozenset(
            {
                "20260810190000",
                "20260810190100",
            }
        ),
    ),
    (
        # Issue #819. THE GAP THIS ISSUE WAS FILED ABOUT.
        "B10c",
        "ATOMIC",
        "the DCP Vault metadata landing plus its chunked loader. Declared ATOMIC "
        "by contract section 5A.4 and enforced by NOTHING until now -- not by "
        "ATOMIC_BATCHES, and (unlike B10a) not by any co-presence rule either, "
        "so the guard accepted an allowlist of 20260811050000 ALONE and only the "
        "operator stood between the contract and that state. 20260811050000 "
        "creates plm.dcp_metadata_*, dcp_property, dcp_character, dcp_term and "
        "three observation tables with no loader; 20260811060000 supplies "
        "begin_dcp_metadata_run / load_dcp_metadata_chunk / "
        "finalize_dcp_metadata_run plus plm.dcp_metadata_chunk_ledger and "
        "plm.dcp_metadata_load_exception. Identical shape to B10a, including the "
        "precision: 20260811050000 DOES grant service_role select and insert, so "
        "the gap is the supported loader and finalizer, not raw writability. "
        "Rest only after 20260811060000 (contract section 6). "
        "B10b (20260811030000) and B10d (20260811070000) are single files and "
        "therefore trivially atomic -- there is no internal boundary to stop at, "
        "so they get no entry.",
        frozenset(
            {
                "20260811050000",
                "20260811060000",
            }
        ),
    ),
)


class GuardError(ValueError):
    pass


def assert_atomic_batches(allowlist: list[str], remote: set[str]) -> None:
    """Refuse an allowlist that would leave production resting inside a batch.

    LEDGER-AWARE ON PURPOSE -- see the ATOMIC_BATCHES header. `remote` is the
    real production ledger, and members already in it are excluded from the
    requirement, because `validate_candidates` forbids re-listing them and a
    resume after a mid-batch abort would otherwise be impossible without editing
    this guard under time pressure.
    """
    chosen = set(allowlist)
    for name, basis, why, members in ATOMIC_BATCHES:
        already = members & remote
        remote_is_partial = bool(already) and already != members
        remaining = members - already
        if remote_is_partial and not remaining.issubset(chosen):
            missing_recovery = sorted(remaining - chosen)
            raise GuardError(
                f"production is already resting inside batch {name}; "
                f"batch {name} is {basis}. "
                f"The allowlist must include every remaining batch member before "
                f"anything else may be promoted.\n"
                f"  Excluded because production already has them "
                f"({len(already)}): {', '.join(sorted(already))}\n"
                f"  recovery still required ({len(missing_recovery)}): "
                f"{', '.join(missing_recovery)}\n"
                f"Promote every remaining {name} version together before any "
                f"unrelated migration. This fail-closed recovery rule prevents "
                f"production from silently remaining in a state the contract "
                f"forbids."
            )
        present = chosen & members
        if not present:
            continue
        missing = sorted((members - already) - chosen)
        if not missing:
            continue
        resume = (
            f" (Excluded because production already has them: "
            f"{', '.join(sorted(already))}.)"
            if already
            else ""
        )
        citation = (
            f"section 5 declares {name} atomic"
            if basis == "ATOMIC"
            else f"section 6 forbids resting on every member of {name} but the last"
        )
        raise GuardError(
            f"batch {name} is {basis} and this allowlist would split it. "
            f"docs/production-promotion-app-tolerance-contract.md "
            f"{citation}: {why}\n"
            f"  batch {name} has {len(members)} members\n"
            f"  supplied ({len(present)}): {', '.join(sorted(present))}\n"
            f"  MISSING ({len(missing)}): {', '.join(missing)}{resume}\n"
            f"Add every missing version to the allowlist, or remove all "
            f"{len(present)} {name} version(s) from it. There is no size of "
            f"subset that makes a partial atomic batch legal -- stopping short "
            f"leaves production in a state the contract says must never be "
            f"rested on, and this lane is forward-only with no undo."
        )


def parse_allowlist(raw: str, remote: set[str] | frozenset[str] = frozenset(), target: str = "production") -> list[str]:
    """Parse and policy-check a production allowlist.

    ``remote`` is the real production ledger when the caller has one. It is
    used by exactly ONE rule -- the co-presence check at the bottom of this
    function -- and it is optional so that callers with no ledger in hand
    (``verify-dry-run`` without ``--remote-ledger``, and
    ``production_catalog_verification``) keep the STRICTER ledger-blind
    behaviour. Defaulting to "no ledger" fails closed, never open.
    """
    if target not in KNOWN_MIGRATION_TARGETS:
        raise GuardError(f"unknown migration target: {target}")
    items = raw.split(",")
    if not items or any(not item.strip() for item in items):
        raise GuardError("production allowlist is empty")
    values = [item.strip() for item in items]
    if any(not VERSION_RE.fullmatch(value) for value in values):
        raise GuardError("every entry must be an exact 14-digit version")
    if len(values) != len(set(values)):
        raise GuardError("production allowlist contains a duplicate")
    blocked = sorted(set(values) & HARD_BLOCKED)
    if blocked:
        raise GuardError(f"general production lane blocks: {', '.join(blocked)}")
    preview_only = sorted(set(values) & PREVIEW_ONLY_HISTORICAL_RESTORATIONS)
    if preview_only:
        raise GuardError(
            "preview-only historical restoration may never enter a production allowlist: "
            + ", ".join(preview_only)
        )
    # Issue #2820: a migration whose recorded target is a DIFFERENT database may
    # never enter a production allowlist by any route. Enforced in the same
    # single choke point every promotion subcommand must call, so no subcommand
    # can route around it. Derived from the registry, never a version literal.
    foreign = sorted(
        value for value in values if foreign_target_entry(value, target) is not None
    )
    if foreign:
        details = "; ".join(
            f"{value} targets {FOREIGN_TARGET_MIGRATIONS[value]['project']} "
            f"(issue {FOREIGN_TARGET_MIGRATIONS[value]['issue']})"
            for value in foreign
        )
        raise GuardError(
            "migration authored for another database may never enter a production allowlist: "
            + details
        )
    if values != sorted(values):
        raise GuardError("production allowlist must be in migration order")
    # AGENTS.md section 6.8: all four or none. Enforced here, in the one function
    # every entry point (`prepare`, `preflight`, `verify-dry-run`) must call, so
    # it cannot be bypassed by choosing a different subcommand.
    present = BUNDLE_20260804 & set(values)
    if present and present != BUNDLE_20260804:
        missing = sorted(BUNDLE_20260804 - present)
        raise GuardError(
            "AGENTS.md 6.8 forbids promoting the 2026-08-04 ColdLion bundle in "
            "parts: this allowlist has "
            f"{', '.join(sorted(present))} but is missing {', '.join(missing)}. "
            "Include all four (20260726030000, 20260726031000, 20260726032000, "
            "20260726180000) or none."
        )
    # AGENTS.md section 6.5: the two held versions ship WITH the FR removal work
    # or not at all. Enforced in the same single choke point as 6.8, so no
    # subcommand can route around it.
    #
    # TRIGGERED BY THE WHOLE HOLD SET, NOT ONLY FR_HELD_20260803 (2026-08-18).
    # 6.5's prose holds the compatibility prerequisite 20260817225127 by name and
    # "not alone, not as a subset". The old trigger was `FR_HELD_20260803` only,
    # so an allowlist of just 20260817225127 parsed clean -- the code was
    # narrower than the owner ruling it claims to enforce. The prose wins.
    #
    # EVERY VERSION NAMED IN THESE MESSAGES IS DERIVED FROM THE SETS ABOVE. Do
    # not hardcode a version string here again: issue #1182 happened because a
    # rename updated one place and left the literals behind.
    held = FR_SHIP_SET_HOLD & set(values)
    if held:
        required = FR_SHIP_SET_HOLD | FR_REMOVAL_VERSIONS
        missing = sorted(required - set(values))
        ship_set = ", ".join(sorted(FR_SHIP_SET_HOLD))
        if not FR_REMOVAL_VERSIONS:
            raise GuardError(
                "AGENTS.md 6.5 (OWNER RULING, 2026-08-03) holds "
                f"{', '.join(sorted(held))}: none of {ship_set} "
                "may reach production by any route until the FR "
                "'FRIENDS TV' removal work ships with them, as ONE bounded "
                "apply in dependency order. Not alone, not as a subset. No FR "
                "removal migration exists yet, so that combined change cannot "
                "be assembled and this allowlist is refused. Drop those "
                "versions from the allowlist. Do NOT edit "
                "this guard to unblock them -- author the removal migrations "
                "and register their versions in FR_REMOVAL_VERSIONS."
            )
        if missing:
            raise GuardError(
                "AGENTS.md 6.5 (OWNER RULING, 2026-08-03) forbids promoting the "
                "FR ship set in parts: this allowlist has "
                f"{', '.join(sorted(held & set(values)))} but is missing "
                f"{', '.join(missing)}. The permitted event is exactly one -- a "
                "single bounded apply carrying the FR compatibility migration, "
                f"{ship_set} and the FR removal migrations "
                "together, in dependency order. "
                "Include the full set or none of it."
            )
    # Security co-presence (issue #660). ONE-DIRECTIONAL by design -- see the
    # long comment on CO_PRESENCE_RULES. Never add the reverse implication.
    #
    # LEDGER-AWARE ON PURPOSE (added 2026-08-11) -- a required FIX that is
    # ALREADY APPLIED ON PRODUCTION satisfies the rule. See the header block
    # above CO_PRESENCE_RULES. This is the SAME reasoning that made
    # `assert_atomic_batches` ledger-aware: `validate_candidates` REFUSES any
    # allowlist naming an already-applied version, so a ledger-blind
    # requirement for an applied fix is not "strict", it is UNSATISFIABLE by
    # any string, and the only escape is editing this guard under pressure.
    #
    # THE DEADLOCK THIS FIXES, CONCRETELY. `20260810180000` was promoted early
    # and alone on 2026-08-11 (it sorts ABOVE B9's own end version
    # `20260810170000`). It is a required fix on both the Paramount
    # (`20260810020000`) and NBCU (`20260810070000`) rules. So B9's 14 versions
    # were refused for missing it, and B9's 14 PLUS it were refused for naming
    # an applied version. B9 -- the licensor landing batch -- became impossible
    # to apply by ANY allowlist string.
    #
    # THIS DOES NOT WEAKEN THE RULE, AND THE DIFFERENCE MATTERS. An APPLIED fix
    # satisfies the rule because the property the rule protects -- production
    # must never hold the create without the fix -- is already true and stays
    # true. A MISSING fix (neither applied nor in the allowlist) still REFUSES,
    # because that is exactly the exposed state. Do not collapse those two
    # cases; there are tests for both, plus one for the missing-and-unapplied
    # case, and they are what tells you what you broke.
    #
    # THE RULE ALSO FIRES WHEN THE CREATE IS ALREADY APPLIED (issue #672 item 1,
    # deliberately deferred by PR #747 because it turns a PASS into a FAIL).
    #
    # `create in remote` is the state the rule exists to end, not a state that
    # excuses it. Before this, the rule was gated on `create in chosen` alone, so
    # once the CREATE had landed the guard stopped compelling anything: with
    # Warner's `20260810030000` applied, an allowlist of `20260810110000` ALONE
    # passed, leaving `20260810120000` unapplied -- production holding the wrong
    # read claim with `service_role` still able to INSERT. The rule's whole claim
    # is "production must never hold the create without the fixes", and that
    # claim is violated exactly as hard by a half-finished repair as by a
    # half-finished first promotion.
    #
    # THIS DOES NOT BREAK RECOVERY, AND THE DISTINCTION IS THE WHOLE DESIGN.
    # Required membership stays `fixes - already_applied`, so completing the
    # repair is always legal and re-listing an applied version (which
    # `validate_candidates` refuses outright) is never required. What is now
    # refused is stopping short: a repair allowlist that names SOME outstanding
    # fixes and not all of them. That is the same "you may finish, you may not
    # rest inside" shape `assert_atomic_batches` already uses, and for the same
    # reason -- this lane is forward-only with no undo.
    #
    # Paramount and NBCU each have two fixes and Warner two, so every rule can
    # surface this; Warner is where it was found. A rule whose fixes are all
    # applied is silent, so a fully repaired production stays promotable.
    chosen = set(values)
    for create, fixes, why in CO_PRESENCE_RULES:
        create_applied = create in remote
        if create not in chosen and not create_applied:
            continue
        already = fixes & set(remote)
        missing = sorted((fixes - already) - chosen)
        if missing:
            satisfied = (
                f" (Already applied on production, so not required here: "
                f"{', '.join(sorted(already))}.)"
                if already
                else ""
            )
            if create_applied:
                raise GuardError(
                    f"co-presence rule: {create} is ALREADY APPLIED on production "
                    f"and its fix(es) {', '.join(missing)} are neither applied nor "
                    f"in this allowlist.{satisfied} Production is sitting in the "
                    f"exposed state right now, so an allowlist that repairs only "
                    f"part of it is refused. {why} Add every missing version to "
                    f"the allowlist. (Do NOT add {create} back -- "
                    "`validate_candidates` refuses any allowlist naming an "
                    "already-applied version, and it does not need re-applying.)"
                )
            raise GuardError(
                f"co-presence rule: {create} may not be promoted without "
                f"{', '.join(missing)}.{satisfied} {why} Add the missing version(s) to the "
                "allowlist. (This rule is one-directional on purpose: promoting "
                f"{', '.join(sorted(fixes))} WITHOUT {create} is allowed, because "
                "that is the only legal way to recover a run that died between "
                "them -- but the recovery must carry EVERY outstanding fix, not "
                "just some of them.)"
            )
    return values


def parse_remote_versions(path: Path) -> set[str]:
    raw = path.read_text(encoding="utf-8")
    try:
        value = json.loads(raw)
    except json.JSONDecodeError:
        versions = {
            match.group(1)
            for line in raw.splitlines()
            if (match := REMOTE_TABLE_RE.match(line))
        }
    else:
        versions: set[str] = set()

        def visit(item: object) -> None:
            if isinstance(item, dict):
                for key, child in item.items():
                    if key in {"version", "remote"} and isinstance(child, str):
                        if VERSION_RE.fullmatch(child):
                            versions.add(child)
                    visit(child)
            elif isinstance(item, list):
                for child in item:
                    visit(child)

        visit(value)
    if not versions:
        raise GuardError("production migration ledger contained no versions")
    return versions


def local_migrations(repo: Path) -> dict[str, Path]:
    migrations: dict[str, Path] = {}
    for path in sorted((repo / "supabase" / "migrations").glob("*.sql")):
        version = path.name[:14]
        if not VERSION_RE.fullmatch(version):
            raise GuardError(f"invalid migration filename: {path.name}")
        if version in migrations:
            raise GuardError(f"duplicate migration version: {version}")
        migrations[version] = path
    return migrations


def classify_pending_version(
    version: str,
    applied_versions: set[str] | frozenset[str],
    repo: Path,
    migration_paths: dict[str, Path] | None = None,
    target: str = "production",
) -> dict[str, str]:
    """Return the one authoritative pending-status classification.

    Keep every registry behind this function. Callers in other languages must
    consume its answer rather than importing the sets and rebuilding policy.

    ``target`` is the database being CHECKED (see ``KNOWN_MIGRATION_TARGETS``).
    It defaults to ``production`` so every existing caller keeps the strictest
    behaviour. It exists so scope can be DERIVED from a comparison against each
    migration's recorded target rather than asserted per version.
    """
    if target not in KNOWN_MIGRATION_TARGETS:
        raise GuardError(
            f"unknown migration target {target!r}; known targets: "
            f"{', '.join(sorted(KNOWN_MIGRATION_TARGETS))}"
        )
    applied = set(applied_versions)
    if version in RETIRED_VERSIONS:
        reason = RETIRED_VERSION_REASONS.get(
            version,
            "never apply this version; its safe replacement or end state is already present",
        )
        return {"kind": "retired", "reason": f"RETIRED_VERSIONS: {reason}."}
    # HARD_BLOCKED is tested BEFORE the owner-hold branch on purpose. A version can
    # sit in both registries -- 20260802171000 is held AND hard-blocked, because the
    # held historical FR ruling was superseded by the guarded forward 20260818174350
    # and the original must never be applied at all. Reporting it as "held for one
    # bounded apply" would tell a reader it is merely waiting its turn, which is the
    # opposite of what the production lane does with it. The strictest true statement
    # wins; both kinds are intentionally-excluded, so the actionable drift count is
    # unchanged either way and only the sentence a human reads differs.
    if version in HARD_BLOCKED:
        return {
            "kind": "retired",
            "reason": "production_migration_guard.HARD_BLOCKED: the general production lane refuses this version outright. Do not apply it.",
        }
    # SCOPE IS CHECKED AFTER the two never-apply branches on purpose. "Retired"
    # and "hard-blocked" are the stricter statements -- they mean "never apply
    # this anywhere" -- and a strictly-true sentence must win over "not for this
    # database". Both outcomes are excluded from actionable drift either way, so
    # only the sentence a human reads differs. Scope is checked BEFORE the hold,
    # batch and base-absent branches below, because those all reason about THIS
    # database's ledger and none of them is meaningful for a migration whose
    # target is a different database entirely.
    foreign = foreign_target_entry(version, target)
    if foreign is not None:
        return {
            "kind": "foreign-target",
            "reason": (
                f"NOT IN SCOPE FOR {target.upper()}. This migration targets {foreign['project']}. "
                f"{foreign['note']} Recorded under issue {foreign['issue']}. Its absence from this "
                "database's ledger is the intended end state, not overdue work: do not promote it "
                "here. If this scope claim is wrong, correct FOREIGN_TARGET_MIGRATIONS in "
                "scripts/production_migration_guard.py rather than promoting it by hand."
            ),
        }
    if version in HELD_VERSIONS or version in FR_SHIP_SET_HOLD or version in FR_REMOVAL_VERSIONS:
        suffix = (
            "The required FR removal migration set is not yet defined."
            if not FR_REMOVAL_VERSIONS
            else f"Full held bundle: {', '.join(sorted(FR_SHIP_SET_HOLD | FR_REMOVAL_VERSIONS))}."
        )
        return {
            "kind": "deliberately-held",
            "reason": (
                "AGENTS.md 6.5 owner ruling holds the compatibility prerequisite, both FR versions, "
                f"and every FR removal member for one bounded apply. {suffix}"
            ),
        }
    if version in PREVIEW_ONLY_HISTORICAL_RESTORATIONS:
        return {
            "kind": "deliberately-held",
            "reason": "Preview-only historical restoration: retain truthful preview history and never include this version in a production allowlist.",
        }

    migration = (migration_paths if migration_paths is not None else local_migrations(repo)).get(version)
    bases = sorted(declared_bases(version, path=migration) or ()) if migration else []
    absent = [base for base in bases if base not in applied]
    if absent:
        return {
            "kind": "base-absent",
            "reason": (
                f"Declares `-- derived-from: {', '.join(bases)}` and this database does NOT have {', '.join(absent)}. "
                "It re-derives a whole object body, so applying it here would not fail — it would replace the object "
                "with a body written against a base this database never got (issue #1608). Apply the missing base(s) "
                "in the same bounded window, or promote with a recorded --derivation-override naming the resulting state."
            ),
        }

    matches: list[str] = []
    if version in BUNDLE_20260804:
        matches.append("AGENTS.md 6.8 requires the complete four-version ColdLion bundle, never a subset.")
    for name, basis, why, members in ATOMIC_BATCHES:
        if version in members:
            outstanding = ", ".join(sorted(member for member in members if member not in applied))
            matches.append(f"{name} {basis} batch: {why} Outstanding set: {outstanding}.")
    for create, fixes, why in CO_PRESENCE_RULES:
        outstanding = sorted(fix for fix in fixes if fix not in applied)
        if version == create or (create in applied and version in outstanding):
            create_note = f"Create {create} is already applied; fix-only recovery must carry every outstanding fix. " if create in applied else ""
            matches.append(f"{why} {create_note}Outstanding required fixes: {', '.join(outstanding)}.")
    if matches:
        return {"kind": "guarded-batch", "reason": " ".join(matches)}
    return {
        "kind": "genuinely-pending",
        "reason": "No retirement, owner-hold, atomic-batch, bundle, or ledger-aware co-presence rule names this version. It is still unapproved until the normal bounded promotion workflow passes.",
    }


# ---------------------------------------------------------------------------
# FILE-CONTENT DIGEST PINNING (issue #617)
#
# `prepare` prunes a bounded checkout down to exactly `remote-ledger | allowlist`
# and `assert_bounded` re-proves that set immediately before the push. That
# proves the SET of files but not their BYTES: nothing here watched whether a
# file's contents drifted between `prepare` and the push (an editor, a line-
# ending rewrite, a partial write), or whether the record of what was prepared
# was hand-edited. A bounded checkout whose membership is correct but whose
# contents have moved is still untrustworthy, so `prepare` now pins the byte
# content of every file that survived pruning and `assert_bounded` re-proves it.
#
# The manifest is a JSON object mapping version -> sha256 hex digest of the
# migration file's raw bytes, keys sorted for determinism. It lives INSIDE the
# bounded checkout (a sibling of `migrations/`, never inside it), so the two
# functions stay self-contained: `prepare` writes `<output>/supabase/<name>`
# and `assert_bounded` reads `<directory>/supabase/<name>` with no extra state.
#
# WHAT THE PIN IS AND IS NOT. It is a byte-for-byte tamper seal between two
# steps of the same job. It is not a defence against an actor who can write
# both the migration files and the manifest at once -- such an actor could
# re-pin whatever they liked. It defends against the realistic failure for this
# lane: a process or person changes a file (or the manifest) AFTER `prepare`
# committed the bounded set and BEFORE the push, where the change is invisible
# to the membership check. Every divergence fails CLOSED.
#
# NO VERSION/TABLE SPECIAL CASES. Every file on disk is hashed unconditionally;
# nothing here keys on a particular version or object. The pin is generic.
# ---------------------------------------------------------------------------

MANIFEST_FILENAME = "migration-content-manifest.json"


def manifest_path(directory: Path) -> Path:
    """Where ``prepare`` writes the content manifest inside a bounded checkout.

    A sibling of ``migrations/`` rather than inside it, so the Supabase CLI's
    ``supabase/migrations/*.sql`` glob (and every member check here) never sees
    it and it cannot be mistaken for a migration.
    """
    return directory / "supabase" / MANIFEST_FILENAME


def compute_content_manifest(directory: Path) -> dict[str, str]:
    """SHA-256 digest of every migration file on disk, keyed by version.

    Keyed by the 14-digit version because that is the identity the ledger, the
    allowlist and every file-set check already use; the digest pins the bytes.
    Reads raw bytes so a line-ending or encoding change registers as drift.
    """
    return {
        version: hashlib.sha256(path.read_bytes()).hexdigest()
        for version, path in local_migrations(directory).items()
    }


def write_content_manifest(directory: Path) -> Path:
    """Pin the current byte content of every migration file in ``directory``.

    Called by ``prepare`` once the bounded set is final, so the manifest records
    exactly the files that survived pruning. Deterministic output (sorted keys)
    so a byte-identical re-pin is text-identical too.
    """
    path = manifest_path(directory)
    path.write_text(
        json.dumps(compute_content_manifest(directory), indent=2, sort_keys=True)
        + "\n",
        encoding="utf-8",
    )
    return path


def assert_content_manifest(directory: Path) -> None:
    """Fail closed unless the on-disk bytes still match what ``prepare`` pinned.

    Every branch refuses: a missing manifest (never prepared, or deleted), a
    corrupt/unreadable manifest, a shape that is not the expected object, a file
    added or removed since the pin, and any byte drift -- which is also exactly
    what a hand-edited manifest digest looks like, so manifest tampering and
    content drift are the same comparison and both fail the same way.
    """
    path = manifest_path(directory)
    if not path.is_file():
        raise GuardError(
            f"content manifest missing: {path}. `prepare` must write one before "
            "the checkout is pushed; a missing manifest means the byte content "
            "of the bounded files was never pinned and cannot be trusted."
        )
    try:
        stored = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise GuardError(
            f"content manifest at {path} is unreadable/corrupt ({exc}); treat "
            "the bounded checkout as untrusted."
        )
    if not isinstance(stored, dict):
        raise GuardError(f"content manifest at {path} is not a JSON object")
    recomputed = compute_content_manifest(directory)
    if recomputed == stored:
        return
    missing = sorted(set(stored) - set(recomputed))
    added = sorted(set(recomputed) - set(stored))
    drifted = sorted(
        version
        for version in (set(stored) & set(recomputed))
        if stored[version] != recomputed[version]
    )
    details: list[str] = []
    if missing:
        details.append(f"removed from disk: {missing}")
    if added:
        details.append(f"added to disk: {added}")
    if drifted:
        details.append(f"byte drift / manifest tamper: {drifted}")
    raise GuardError(
        "bounded checkout content manifest mismatch -- the files on disk no "
        f"longer match what `prepare` pinned ({'; '.join(details)}). Refusing "
        "to push. Re-run `prepare` to re-pin, or investigate the drift."
    )


# The ledgers the shared guard can be pointed at. Only used to word refusals
# truthfully; every check runs identically whichever ledger was read.
LEDGER_NAMES = ("production", "preview", "sandbox")

def migration_target_for_ledger(ledger_name: str) -> str:
    """Named policy target only; never replaces the workflow connection proof."""
    if ledger_name not in LEDGER_NAMES:
        raise GuardError(f"unknown ledger name: {ledger_name}")
    return "designflow-nonprod" if ledger_name == "sandbox" else ledger_name


def validate_candidates(
    migrations: dict[str, Path],
    allowlist: list[str],
    remote: set[str],
    derivation_overrides: dict[tuple[str, str], str] | None = None,
    ledger_name: str = "production",
) -> None:
    if ledger_name not in LEDGER_NAMES:
        raise GuardError(f"unknown ledger name: {ledger_name!r}")
    unknown = [version for version in allowlist if version not in migrations]
    if unknown:
        raise GuardError(f"unknown migration version: {', '.join(unknown)}")
    applied = [version for version in allowlist if version in remote]
    if applied:
        # Issue #3193: the guard is shared, so name the ledger it actually read.
        # The preview job passes its OWN ledger, and the old fixed wording
        # ("already applied on production") sent operators the wrong way.
        message = f"already applied on {ledger_name}: {', '.join(applied)}"
        if ledger_name == "preview":
            message += (
                ". An applied version is never applied again. To produce fresh "
                "evidence at exact main, dispatch the historical-recovery lane "
                "(mode=apply with historical_preview_source_pr or "
                "historical_preview_source_pr_map, plus "
                "historical_preview_original_run_map naming the run that "
                "originally applied each version); never weaken this guard"
            )
        raise GuardError(message)
    # Contract section 5 / section 10: B1, B3, B7 and B9 are ATOMIC. Enforced
    # here rather than in `parse_allowlist` because the check needs the real
    # production ledger to stay resumable (see the ATOMIC_BATCHES header).
    # `validate_candidates` is called by both `prepare` and `preflight`, and
    # `assert_bounded` calls `assert_atomic_batches` directly, so no subcommand
    # that can reach production routes around it.
    assert_atomic_batches(allowlist, remote)
    # Issue #1608: a migration that re-derives a whole object body carries a
    # silent dependency on its base being IN THE TARGET DATABASE. Ledger-aware
    # for the same reason `assert_atomic_batches` is, and placed here so both
    # `prepare` and `preflight` route through it. `assert_bounded` calls it
    # directly, so no subcommand that can reach production skips it.
    assert_declared_bases_present(migrations, allowlist, remote, derivation_overrides)


def assert_declared_bases_present(
    migrations: dict[str, Path],
    allowlist: list[str],
    remote: set[str] | frozenset[str],
    derivation_overrides: dict[tuple[str, str], str] | None = None,
) -> None:
    """Translate the derivation gate's refusal into this module's ``GuardError``.

    The refusal is a promotion decision and belongs in the same failure channel
    as every other guard rule. A MALFORMED declaration is an authoring fault and
    is deliberately left as itself rather than dressed up as a lane refusal.
    """
    try:
        recorded = assert_derivation_bases(
            allowlist, migrations, remote, derivation_overrides
        )
    except DerivationRefusal as exc:
        raise GuardError(str(exc)) from exc
    for line in recorded:
        print(line)


# ---------------------------------------------------------------------------
# Whole-batch preflight (AGENTS.md section 6.8 requirement 2)
#
# WHAT THIS IS, STATED HONESTLY UP FRONT. It is a whole-BATCH check rather than a
# per-file one: it walks the ordered batch and rejects it when a file would run
# before something it needs. It does NOT "prove the batch can run end to end" --
# no static scanner can, and an earlier version of this header claimed it could,
# which was wrong. It is a fast pre-filter that may REJECT but must never be read
# as APPROVAL. The authoritative gate is the rehearsal of the whole batch against
# a production-shaped scratch database (lane design section 2.3, Change C).
#
# Concretely it knows about the reference positions listed in REFERENCE_RES
# below. Positions it does NOT model -- most obviously anything reached only
# through dynamic `execute format(...)`, and any object whose creator is not a
# local migration file -- pass silently by design. A pass means "nothing known to
# be broken", never "safe".
#
# The failure it exists to catch is real and live: the 14-file ColdLion batch
# aborts at file 3
# (20260727221500) with SQLSTATE 42P01, because that file's
# `create table if not exists plm.taxonomy_circuit_breaker` carries
# `references plm.taxonomy_sync_alert(id)` and the referenced table is created
# by 20260726180000, which was excluded. `if not exists` does not save it: the
# create runs, and the foreign key is resolved immediately. 20260728134500 fails
# the same way on `create trigger ... on plm.taxonomy_sync_alert`.
#
# HONESTY ABOUT WHAT THIS IS. Per the lane design's revised Change C
# (docs/production-migration-lane-design-20260802.md section 2.3), a text scan is
# a fast pre-filter that may REJECT but must never be read as APPROVAL. The
# authoritative gate stays the full rehearsal against a production-shaped
# scratch database. This check therefore only fails when it has POSITIVE
# evidence: the referenced object is created by a local migration file that is
# neither already applied nor earlier in the batch. When no local creator is
# known it stays silent rather than guessing.
# ---------------------------------------------------------------------------

# DELIBERATELY REMOVED: DOLLAR_QUOTE_RE, LINE_COMMENT_RE, BLOCK_COMMENT_RE.
# They were the three-pass stripper that `strip_sql` replaced, and they are gone
# rather than left unused on purpose -- a dead regex named DOLLAR_QUOTE_RE is an
# invitation to reintroduce the exact defect (see the `strip_sql` docstring).

IDENT = r"([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_]*)"

CREATE_RES = (
    re.compile(
        r"\bcreate\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?" + IDENT
    ),
    re.compile(
        r"\bcreate\s+(?:or\s+replace\s+)?(?:materialized\s+|recursive\s+)?view\s+"
        r"(?:if\s+not\s+exists\s+)?" + IDENT
    ),
    re.compile(
        r"\bcreate\s+(?:or\s+replace\s+)?(?:function|procedure)\s+" + IDENT
    ),
    re.compile(r"\bcreate\s+type\s+" + IDENT),
    re.compile(r"\bcreate\s+sequence\s+(?:if\s+not\s+exists\s+)?" + IDENT),
)

# Non-deferrable reference positions: Postgres resolves these at DDL time and
# cannot postpone them to first call.
REFERENCE_RES = (
    ("foreign key", re.compile(r"\breferences\s+" + IDENT)),
    (
        "trigger target",
        re.compile(
            r"\b(?:create|drop)\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\b"
            r"[\s\S]{0,400}?\bon\s+" + IDENT
        ),
    ),
    (
        "alter table",
        re.compile(r"\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?" + IDENT),
    ),
    (
        # Both the named and the nameless `create index [name] on sch.tab` forms.
        "index target",
        re.compile(
            r"\bcreate\s+(?:unique\s+)?index\s+(?:concurrently\s+)?"
            r"(?:if\s+not\s+exists\s+)?(?:[^\s(]+\s+)?on\s+(?:only\s+)?" + IDENT
        ),
    ),
    (
        # GRANT/REVOKE resolve their target immediately. This is the
        # `20260729120000` trap recorded in AGENTS.md 10.2: it revokes EXECUTE on
        # public.sync_clickup_tasks(jsonb, text), created by the pending
        # 20260728174500, and aborts with undefined_function if promoted first.
        "grant/revoke target",
        re.compile(
            r"\b(?:grant|revoke)\b[\s\S]{0,300}?\bon\s+"
            r"(?:function|procedure|routine|table|sequence|view|type)\s+" + IDENT
        ),
    ),
    (
        "comment target",
        re.compile(r"\bcomment\s+on\s+[a-z ]+?\s+" + IDENT),
    ),
    (
        "policy target",
        re.compile(r"\bcreate\s+policy\b[\s\S]{0,200}?\bon\s+" + IDENT),
    ),
    (
        "partition parent",
        re.compile(r"\bpartition\s+of\s+" + IDENT),
    ),
    (
        # `default nextval('plm.s'::regclass)` and every other regclass literal.
        "regclass literal",
        re.compile(r"'" + IDENT + r"'\s*::\s*regclass"),
    ),
    (
        # A view body is resolved when the view is created, and a top-level
        # INSERT/UPDATE/SELECT is resolved when the migration runs. Function
        # bodies are already stripped, so what is left here is apply-time.
        "query target",
        re.compile(r"\b(?:from|join|into|update)\s+(?:only\s+)?" + IDENT),
    ),
    (
        # A function called inside a CHECK constraint or a GENERATED expression
        # is resolved at DDL time, not at first call.
        "check/generated expression",
        re.compile(
            r"\b(?:check|generated\s+always\s+as)\s*\([^;]{0,400}?\b"
            + IDENT
            + r"\s*\("
        ),
    ),
)


DOLLAR_OPEN_RE = re.compile(r"\$([A-Za-z_]\w*)?\$")

# A literal is KEPT only when it is immediately cast to `regclass` -- that is the
# one position where the text inside a literal is a real, apply-time resolved
# object reference (`default nextval('plm.s'::regclass)`). Every other literal is
# blanked; see `strip_sql`.
REGCLASS_AHEAD_RE = re.compile(r"\s*::\s*regclass\b", re.IGNORECASE)

# The archaic, pre-dollar-quote function body: `... as 'select 1';`. Postgres
# still accepts it, and this lexer CANNOT see inside it (the body is a string
# literal, and blanking it is exactly what makes prose safe). Rather than leave a
# silent blind spot, `assert_no_archaic_function_body` REFUSES any migration that
# uses the form. A repo sweep on 2026-08-10 found exactly one, 20260729120000
# (`language sql security definer as 'select 1';`), which is RETIRED and
# permanently HARD_BLOCKED -- so no promotable file is affected today.
ARCHAIC_BODY_AS_RE = re.compile(r"\bas\s+'")
CREATE_ROUTINE_RE = re.compile(
    r"\b(?:create|alter)\s+(?:or\s+replace\s+)?(?:function|procedure)\b"
)

# #672 item 2. The SAME blind spot reached by a different route. A DO block's
# body may be a plain string literal instead of a dollar-quoted one:
#
#   do 'begin ... end';
#   do language plpgsql 'begin ... end';
#
# Neither matches ARCHAIC_BODY_AS_RE (there is no `as`) nor CREATE_ROUTINE_RE
# (there is no create/alter function header), so such a body was blanked by
# `strip_sql` and became invisible to preflight with nothing raised -- exactly
# the silent condition `assert_no_archaic_function_body` exists to prevent.
#
# Latent, not live: a sweep of supabase/migrations/ for `do '` returns ZERO
# occurrences, so no existing file's result changes.
BARE_DO_LITERAL_RE = re.compile(r"\bdo\s+(?:language\s+\w+\s+)?'")


def assert_no_archaic_function_body(version: str, raw: str) -> None:
    """Refuse a migration whose function body is an old-style string literal.

    `strip_sql` blanks single-quoted literals so English prose inside a
    `comment on ... is '...'` stops being parsed as SQL. That is correct, but it
    means a routine body written as `as 'select 1'` becomes invisible to the
    preflight scanner. Invisible is the one outcome this lane must never have:
    the whole point of the check is that a REJECT is trustworthy and a PASS is
    merely "nothing known to be broken". A body we cannot read is neither.

    So this turns the residual blind spot into a LOUD REFUSAL. If a future
    migration legitimately needs this form, rewrite it with dollar quoting --
    do not delete this check.
    """
    # keep_dollar=True as well: the one real instance in this repo
    # (20260729120000) writes `as 'select 1'` INSIDE a `do $$ ... $$` block, so a
    # scan that stripped dollar bodies would have found nothing and reported a
    # clean sweep. Comments are still stripped, so prose cannot trip this.
    text = strip_sql(raw, keep_literals=True, keep_dollar=True)
    for match in ARCHAIC_BODY_AS_RE.finditer(text):
        # Only inside a CREATE/ALTER FUNCTION|PROCEDURE statement: take the text
        # back to the previous statement terminator and look for the header.
        statement = text[: match.start()].rsplit(";", 1)[-1]
        if CREATE_ROUTINE_RE.search(statement):
            raise GuardError(
                f"{version} defines a routine with an archaic single-quoted body "
                f"(`as '...'`). The preflight scanner blanks string literals, so "
                f"it cannot read that body and cannot judge what the migration "
                f"depends on. Rewrite the body with dollar quoting ($$ ... $$) "
                f"before promoting it. Do not delete this check to get past it."
            )

    # #672 item 2. A bare `do '...'` reaches the same blind spot without an `as`
    # and without a routine header, so the loop above cannot see it.
    #
    # ⚠️ Scoped to STATEMENT START, and that scoping is load-bearing. This scan
    # runs on keep_literals=True text, so English prose inside a kept
    # `comment on ... is '...'` is visible to it -- and a comment reading
    # `'we do ''this'''` contains the byte sequence `do '`. An unscoped search
    # would HARD-REFUSE a blameless migration over its own prose. A real DO is a
    # top-level statement, so nothing but whitespace may precede it since the
    # last terminator.
    for match in BARE_DO_LITERAL_RE.finditer(text):
        if text[: match.start()].rsplit(";", 1)[-1].strip():
            continue
        raise GuardError(
            f"{version} contains a DO block whose body is a single-quoted string "
            f"(`do '...'`). The preflight scanner blanks string literals, so it "
            f"cannot read that body and cannot judge what the migration depends "
            f"on. Rewrite it as `do $$ ... $$` before promoting it. Do not delete "
            f"this check to get past it."
        )


def strip_sql(
    raw: str,
    keep_literals: bool = False,
    keep_dollar: bool = False,
    keep_regclass: bool = True,
    keep_case: bool = False,
) -> str:
    """Lowercase SQL with comments and dollar-quoted bodies removed.

    Function bodies are stripped on purpose: names inside them resolve at CALL
    time, not at apply time, so they are deferrable and must not be treated as
    batch-ordering dependencies.

    THIS IS A SINGLE LEFT-TO-RIGHT LEXER, AND IT MUST STAY ONE. The previous
    implementation ran three independent regex passes -- dollar bodies first,
    then block comments, then line comments. That is wrong, and it silently
    destroyed real DDL in 8 of the 411 migrations in this repo:

        -- `create index if not exists`, `create or replace function`, guarded
        -- `do $$` block)          <-- a $$ inside a COMMENT

    Postgres never sees that `$$`, but a dollar-first regex pass does. It became
    the OPENING half of a pair, matched the next genuine `$$` hundreds of lines
    later, and deleted every statement in between. For
    20260728174500 that meant `created_objects` returned an EMPTY SET for a file
    that creates `pim.sync_clickup_tasks`, `public.sync_clickup_tasks` and
    `api.clickup_task_sync_run_list` -- so `preflight_batch` reported the file as
    depending on a function that the very same file creates, and refused a batch
    that is in fact correctly ordered. The same defect hid all 17 objects created
    by 20260727154500, which is ALREADY APPLIED, so it also corrupted the
    `available` set that every later file is judged against.

    A false REJECT is the safe direction, but it is still a fault: it blocks
    `prepare`, so the production lane could not be exercised at all.

    Lexing order below is Postgres's own: at any point the next token decides.

    SINGLE-QUOTED LITERALS ARE BLANKED (fixed 2026-08-10). They used to be kept,
    and that was the SAME CLASS OF DEFECT as the `$$`-inside-a-comment bug above:
    ordinary English prose inside a `comment on ... is '...'` literal was parsed
    as SQL. The live example is 20260807170000, whose documentation reads

        'character can appear in multiple properties. Distinct from
         core.style_guide_character, '

    -- and `from core.style_guide_character` matched the "query target" pattern,
    so `preflight_batch` reported the file as depending on a table created by an
    unapplied migration and REFUSED it. A repo-wide sweep found 30 such phantom
    references across 23 migration files.

    It fires hardest on exactly the allowlists this lane is built for: a large
    batch usually contains the phantom's real creator anyway, so nobody notices,
    while a SMALL BOUNDED allowlist -- bounded promotion, the whole point -- gets
    rejected. False rejects are the safe direction, but a lane that cannot run is
    still a broken lane.

    THE ONE EXCEPTION, and why it is narrow: `'plm.seq'::regclass` really is an
    apply-time object reference. So a literal is kept only when the very next
    non-space tokens are `::regclass`. Nothing else about a literal's contents is
    a dependency -- text inside `execute format(...)` resolves at CALL time and
    was never modelled (see the module header's honesty note).

    `keep_literals=True` returns the pre-blanking text. It exists ONLY for
    `assert_no_archaic_function_body`, which must see the `as '...'` form that
    blanking would otherwise hide.
    """
    out: list[str] = []
    i, n = 0, len(raw)
    while i < n:
        ch = raw[i]
        if raw.startswith("--", i):
            end = raw.find("\n", i)
            i = n if end == -1 else end
            out.append(" ")
        elif raw.startswith("/*", i):
            # Postgres block comments nest.
            depth, i = 1, i + 2
            while i < n and depth:
                if raw.startswith("/*", i):
                    depth, i = depth + 1, i + 2
                elif raw.startswith("*/", i):
                    depth, i = depth - 1, i + 2
                else:
                    i += 1
            out.append(" ")
        elif ch == "'" or (
            ch in "eE" and raw.startswith("'", i + 1)
        ):
            # `E'...'` uses BACKSLASH escapes, so `E'it\'s'` does not end at the
            # second quote. A plain `'...'` string does not honour backslashes;
            # only `''` ends it. Getting this wrong mis-terminates the literal
            # and desynchronises everything after it. (Kimi K3, 2026-08-09.)
            escaped = ch in "eE"
            start = i
            j = i + (2 if escaped else 1)
            while j < n:
                if escaped and raw[j] == "\\" and j + 1 < n:
                    j += 2
                    continue
                if raw[j] == "'":
                    if j + 1 < n and raw[j + 1] == "'":
                        j += 2
                        continue
                    j += 1
                    break
                j += 1
            if keep_literals or (keep_regclass and REGCLASS_AHEAD_RE.match(raw, j)):
                out.append(raw[start:j])
            else:
                # Blank the body but keep the quotes, so an adjacent token cannot
                # be glued to its neighbour (`is'x'from` must not become `isfrom`).
                out.append("''")
            i = j
        elif ch == '"':
            # A double-quoted identifier is opaque: `"weird--name"` contains no
            # comment and `"a$$b"` opens no dollar quote.
            j = i + 1
            while j < n:
                if raw[j] == '"':
                    if j + 1 < n and raw[j + 1] == '"':
                        j += 2
                        continue
                    j += 1
                    break
                j += 1
            out.append(raw[i:j])
            i = j
        elif (
            ch == "$"
            and (m := DOLLAR_OPEN_RE.match(raw, i))
            # #609 F1. A dollar quote opens only at a TOKEN BOUNDARY. Without this
            # guard, the `$$` inside an unquoted identifier such as `my$$col`
            # matched, latched onto the next genuine `$$`, and BLANKED EVERYTHING
            # BETWEEN -- so a real hard reference silently disappeared and the
            # preflight reported no dependency. That is the false-ACCEPT direction.
            #
            #   baseline (mycol):  created={plm.t, plm.f}  refs=[(plm.missing_dep, ...)]
            #   with    (my$$col): created={plm.t}         refs=[]   <- ref lost
            #
            # Measured exposure when filed: the pattern `[A-Za-z0-9_]\$\$` matched
            # 0 of 411 migration files, so this changes no existing file's result.
            and not (i > 0 and (raw[i - 1].isalnum() or raw[i - 1] == "_"))
        ):
            close = raw.find(m.group(0), m.end())
            if close == -1:
                # Unterminated: not a dollar quote at all (e.g. `$1`-adjacent
                # text). Emit the character and carry on rather than eating the
                # rest of the file.
                out.append(ch)
                i += 1
            elif keep_dollar:
                out.append(raw[i : close + len(m.group(0))])
                i = close + len(m.group(0))
            else:
                out.append(" ")
                i = close + len(m.group(0))
        else:
            out.append(ch)
            i += 1
    # keep_case (#6716): callers that must read a quoted mixed-case identifier
    # (`core."merchGroupRepairJournal"`) fold case themselves, outside quotes.
    return "".join(out) if keep_case else "".join(out).lower()


def created_objects(raw: str) -> set[str]:
    # #609 F2 / #672 item 3 -- THE PHANTOM CREATE.
    #
    # `strip_sql` keeps a literal that is cast to `::regclass`, because there the
    # text really is an apply-time object reference. But the kept text was then
    # scanned by CREATE_RES as well as REFERENCE_RES, so a literal whose contents
    # read like `create table a.b` registered an object that IS NEVER CREATED. A
    # phantom in `available` can satisfy a later file's dependency that production
    # cannot actually meet -- the false-ACCEPT direction.
    #
    # The regclass exception exists for REFERENCES, so only `hard_references`
    # needs it. Blanking it for the CREATE scan removes the phantom without
    # touching the dependency the exception was added to find; `hard_references`
    # below still calls `strip_sql` with the exception intact.
    #
    # Measured exposure when filed: 2 of 411 files contain a `'create ...'`
    # literal, both `command_tag` strings with no `schema.object`, so 0 phantom
    # objects are produced today and no existing file's result changes.
    text = strip_sql(raw, keep_regclass=False)
    found: set[str] = set()
    for pattern in CREATE_RES:
        for match in pattern.finditer(text):
            found.add(f"{match.group(1)}.{match.group(2)}")
    return found


# ---------------------------------------------------------------------------
# #609 F5 -- `available` NEVER SHRANK.
#
# The preflight modelled object CREATION only. `drop table plm.old` in file N
# produced `created_objects == {}` and removed nothing, so a later
# `alter table plm.old` was still satisfied from the remote ledger and the batch
# passed -- the false-ACCEPT direction. The issue records this as an
# ARCHITECTURAL limit rather than a regex bug, and it is: closing it means the
# preflight has to model removal as well as creation. That is what this does.
#
# LAST EVENT WINS, AND THAT IS THE WHOLE MODEL. Within one file the events are
# read in TEXT ORDER and only the final one for an object counts, because that
# is the file's end state -- which is the only thing a later file can observe.
# So the near-universal `drop view if exists api.x; create view api.x ...`
# (contract section 5, B7 and B10b both do it) leaves api.x AVAILABLE, and the
# reverse order leaves it gone. Getting this backwards would turn a
# false-ACCEPT into a wave of false REJECTs across the whole backlog.
#
# `created_objects` IS DELIBERATELY UNCHANGED. It still reports every object the
# file creates anywhere. `preflight_batch` applies `available |= created` and
# then `available -= dropped_objects(raw)`, and because `dropped_objects` only
# reports objects whose LAST event is a removal, the order of those two lines
# gives the correct end state either way. Leaving `created_objects` alone keeps
# every existing caller and test meaning exactly what it meant before.
#
# WHAT IS AND IS NOT MODELLED. Removals reached only through
# `execute format(...)` are invisible here for the same reason creations are
# (module header). A drop this scanner cannot see leaves `available` too large,
# which is the pre-existing behaviour, not a new hole. This check may REJECT;
# it is still never an APPROVAL.
#
# MEASURED EXPOSURE. Across every file in supabase/migrations/, walked in
# version order, no object that a migration drops-and-does-not-recreate is
# hard-referenced by any later migration -- so no existing batch's verdict
# changes. See test_f5_no_existing_migration_becomes_a_new_rejection.
# ---------------------------------------------------------------------------

# Object kinds whose removal this models. Deliberately the same five kinds
# `CREATE_RES` recognises: modelling the removal of something whose creation is
# invisible would produce refusals nothing could ever satisfy.
DROP_RES = (
    re.compile(r"\bdrop\s+(?:unlogged\s+)?table\s+(?:if\s+exists\s+)?"),
    re.compile(r"\bdrop\s+(?:materialized\s+)?view\s+(?:if\s+exists\s+)?"),
    re.compile(r"\bdrop\s+type\s+(?:if\s+exists\s+)?"),
    re.compile(r"\bdrop\s+sequence\s+(?:if\s+exists\s+)?"),
)
DROP_ROUTINE_RE = re.compile(
    r"\bdrop\s+(?:function|procedure)\s+(?:if\s+exists\s+)?"
)
# Where a `drop` object list ends. `cascade`/`restrict` are not object names and
# a `;` ends the statement outright.
DROP_LIST_END_RE = re.compile(r"\(|;|\bcascade\b|\brestrict\b")
# `alter <kind> [if exists] [only] sch.obj rename to newname` -- the old name
# STOPS EXISTING and a new one appears in the same schema. `rename column`,
# `rename constraint` and friends do not match, because they carry the noun
# between `rename` and `to`.
RENAME_RE = re.compile(
    r"\balter\s+(?:table|view|materialized\s+view|sequence|type|function|procedure)\s+"
    r"(?:if\s+exists\s+)?(?:only\s+)?" + IDENT + r"\s+rename\s+to\s+([a-z_][a-z0-9_]*)"
)
# `alter <kind> sch.obj set schema other` -- same object, different qualified
# name, so the old qualified name stops resolving.
SET_SCHEMA_RE = re.compile(
    r"\balter\s+(?:table|view|materialized\s+view|sequence|type|function|procedure)\s+"
    r"(?:if\s+exists\s+)?(?:only\s+)?" + IDENT + r"\s+set\s+schema\s+([a-z_][a-z0-9_]*)"
)


def object_events(raw: str) -> list[tuple[int, str, bool]]:
    """Every creation and removal in the file, as ``(position, object, created)``.

    Positions come from the SAME stripped text `created_objects` scans
    (``keep_regclass=False``), so a `create table a.b` sitting inside a kept
    ``::regclass`` literal cannot register here either -- the #609 F2 phantom.
    """
    text = strip_sql(raw, keep_regclass=False)
    events: list[tuple[int, str, bool]] = []
    for pattern in CREATE_RES:
        for match in pattern.finditer(text):
            events.append(
                (match.start(), f"{match.group(1)}.{match.group(2)}", True)
            )
    for pattern in DROP_RES:
        for match in pattern.finditer(text):
            end = DROP_LIST_END_RE.search(text, match.end())
            segment = text[match.end() : end.start() if end else len(text)]
            # `drop table a.b, c.d` removes both.
            for obj in re.finditer(IDENT, segment):
                events.append(
                    (match.end() + obj.start(), f"{obj.group(1)}.{obj.group(2)}", False)
                )
    for match in DROP_ROUTINE_RE.finditer(text):
        # A routine list is different from every other DROP list: commas inside
        # argument signatures are not item separators. Walk balanced
        # parentheses so `drop function plm.f(integer), plm.g(text)` records
        # both routines, while qualified argument types never become objects.
        item_start = match.end()
        depth = 0
        cursor = item_start
        while cursor <= len(text):
            at_end = cursor == len(text)
            char = "" if at_end else text[cursor]
            item_so_far = text[item_start:cursor].rstrip()
            trailing_modifier = bool(
                item_so_far.endswith(")")
                and re.match(r"(?:cascade|restrict)\b", text[cursor:])
            )
            terminal = depth == 0 and (
                at_end
                or char == ";"
                or trailing_modifier
            )
            separator = depth == 0 and char == ","
            if terminal or separator:
                item = text[item_start:cursor]
                obj = re.search(IDENT, item)
                if obj:
                    events.append(
                        (
                            item_start + obj.start(),
                            f"{obj.group(1)}.{obj.group(2)}",
                            False,
                        )
                    )
                if terminal:
                    break
                item_start = cursor + 1
            elif char == "(":
                depth += 1
            elif char == ")" and depth:
                depth -= 1
            cursor += 1
    for match in RENAME_RE.finditer(text):
        schema, old, new = match.group(1), match.group(2), match.group(3)
        # #2809 again, for renames: the statement names the table it renames,
        # so book the removal at the END of the statement, as for set schema.
        events.append((match.end(), f"{schema}.{old}", False))
        events.append((match.end() + 1, f"{schema}.{new}", True))
    for match in SET_SCHEMA_RE.finditer(text):
        schema, obj, new_schema = match.group(1), match.group(2), match.group(3)
        # #2809. The move must be booked at the END of its own statement. The
        # statement names the table it is moving, and `hard_reference_events`
        # records that name at `match.start(1)` -- INSIDE this match. Booking
        # the removal at `match.start()` therefore withdrew the table from
        # `available` before `preflight_batch` reached the very reference that
        # performs the move, so every archive-a-table migration self-flagged as
        # "references missing <table>; it was DROPPED (or renamed away)".
        events.append((match.end(), f"{schema}.{obj}", False))
        events.append((match.end() + 1, f"{new_schema}.{obj}", True))
    events.sort(key=lambda item: item[0])
    return events


def dropped_objects(raw: str) -> set[str]:
    """Objects this file removes and does NOT put back. Last event wins.

    The complement of `created_objects` for `preflight_batch`'s `available` set.
    An object dropped and then re-created in the same file is NOT here -- the
    drop-and-recreate is the normal way to change a view's column set, and
    treating it as a removal would reject most of B7 and all of B10b.
    """
    final: dict[str, bool] = {}
    for _position, obj, created in object_events(raw):
        final[obj] = created
    return {obj for obj, created in final.items() if not created}


def hard_reference_events(
    raw: str, *, sandbox_dflow_prod_absent: bool = False,
) -> list[tuple[int, str, str]]:
    """Non-deferrable references in statement order.

    Ordering matters inside one migration: dropping a trigger on a table and
    then dropping that table is valid, while touching the table after its drop
    is not.  The batch preflight therefore consumes these positions together
    with ``object_events`` instead of judging every reference against only the
    file's final catalog state.
    """
    text = strip_sql(raw)
    found: list[tuple[int, str, str]] = []
    for reason, pattern in REFERENCE_RES:
        for match in pattern.finditer(text):
            if (sandbox_dflow_prod_absent and reason == "alter table" and
                    match.group(1) == "dflow_prod" and
                    match.group(0).split()[:4] == ["alter", "table", "if", "exists"]):
                # The exact sandbox has no production schema; the bounded
                # sandbox conditioner guards this explicit optional target.
                # References carried by the statement still get checked.
                continue
            found.append(
                # A bounded regex may begin at an earlier keyword (for example
                # an unrelated GRANT before a CREATE FUNCTION).  The catalog
                # lookup happens at the qualified target, so order by that
                # identifier rather than by the regex's broad match start.
                (match.start(1), f"{match.group(1)}.{match.group(2)}", reason)
            )
    return sorted(found, key=lambda item: item[0])


def hard_references(raw: str) -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for _position, obj, reason in hard_reference_events(raw):
        key = (obj, reason)
        if key not in seen:
            seen.add(key)
            found.append(key)
    return found


RETIRED_OBJECT_RESTORATION_RE = re.compile(
    r"^\s*--\s*restores-retired-object:\s*"
    r"([a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*)\s+"
    r"dropped-by:\s*(\d{14})\s*$",
    re.IGNORECASE | re.MULTILINE,
)


def retired_object_restorations(raw: str) -> dict[str, str]:
    """Return exact declarations for intentional restoration of retired objects."""
    declarations: dict[str, str] = {}
    for match in RETIRED_OBJECT_RESTORATION_RE.finditer(raw):
        obj, dropped_by = match.group(1).lower(), match.group(2)
        if obj in declarations:
            raise GuardError(f"duplicate retired-object restoration declaration for {obj}")
        declarations[obj] = dropped_by
    return declarations


def validate_retired_object_restorations(
    version: str, raw: str, removed_by: dict[str, str]
) -> set[str]:
    """Require each declaration to match both a real create and the exact remover."""
    created = created_objects(raw)
    valid: set[str] = set()
    for obj, declared_drop in retired_object_restorations(raw).items():
        if obj not in created:
            raise GuardError(
                f"{version} declares restoration of {obj} but does not create it"
            )
        actual_drop = removed_by.get(obj)
        if actual_drop != declared_drop:
            actual = actual_drop or "no recorded prior drop"
            raise GuardError(
                f"{version} declares {obj} was dropped by {declared_drop}, "
                f"but history shows {actual}"
            )
        valid.add(obj)
    return valid


def _created_by_applied_dynamic_ddl(
    obj: str, migrations: dict[str, Path], remote: set[str]
) -> bool:
    """True when an APPLIED migration creates `obj` inside a dollar-quoted body.

    Only the remote-applied prefix is consulted, so no PENDING file can feed
    this path. It reads a widened body, so a dollar-quoted block that is not
    executed DDL could still contradict a refusal wrongly -- the same residual
    the module header already owns: this check may REJECT, never APPROVE, and
    the rehearsal against a production-shaped database stays the real gate. See
    the call site in `preflight_batch` for why it is not a widening of
    `available`.
    """
    for version in sorted(remote):
        path = migrations.get(version)
        if path is None:
            continue
        raw = path.read_text(encoding="utf-8")
        text = strip_sql(raw, keep_regclass=False, keep_dollar=True)
        for pattern in CREATE_RES:
            for match in pattern.finditer(text):
                if f"{match.group(1)}.{match.group(2)}" == obj:
                    return True
    return False


def preflight_batch(
    migrations: dict[str, Path], allowlist: list[str], remote: set[str],
    existing_relations: frozenset[str] = frozenset(),
    *, sandbox_dflow_prod_absent: bool = False,
) -> None:
    """Reject a batch that cannot run end to end. Never an approval."""
    creators: dict[str, list[str]] = {}
    for version, path in migrations.items():
        for obj in created_objects(path.read_text(encoding="utf-8")):
            creators.setdefault(obj, []).append(version)

    # #609 F5. `available` now SHRINKS on a drop/rename, so the ledger prefix has
    # to be walked in version order -- an unordered union would let a create in a
    # later applied file be cancelled by a drop in an earlier one, or vice versa.
    # `removed_by` remembers WHICH version removed an object, so the refusal can
    # say "dropped by X" instead of the misleading "created by X, which is not
    # applied" the creation-only model would have printed.
    available: set[str] = set(existing_relations)
    removed_by: dict[str, str] = {}
    for version in sorted(remote):
        path = migrations.get(version)
        if path is None:
            continue
        raw = path.read_text(encoding="utf-8")
        created = created_objects(raw)
        dropped = dropped_objects(raw)
        available |= created
        available -= dropped
        for obj in created:
            removed_by.pop(obj, None)
        for obj in dropped:
            removed_by[obj] = version

    problems: list[str] = []
    for version in allowlist:
        path = migrations[version]
        raw = path.read_text(encoding="utf-8")
        # Refuse a body this scanner cannot read, rather than passing it
        # silently. Collected rather than raised so a file with BOTH an archaic
        # body and a real missing dependency reports both at once.
        try:
            assert_no_archaic_function_body(version, raw)
        except GuardError as exc:
            problems.append(str(exc))
        try:
            validate_retired_object_restorations(version, raw, removed_by)
        except GuardError as exc:
            problems.append(str(exc))
        # Judge references against the catalog state at their exact statement
        # position.  The old final-state shortcut falsely rejected a valid
        # `drop trigger ... on table; drop table ... restrict` because the
        # table was (correctly) absent at end-of-file.
        ordered_events = [
            (position, 0, obj, created, "")
            for position, obj, created in object_events(raw)
        ] + [
            (position, 1, obj, False, reason)
            for position, obj, reason in hard_reference_events(
                raw, sandbox_dflow_prod_absent=sandbox_dflow_prod_absent,
            )
        ]
        for _position, kind, obj, created, reason in sorted(ordered_events):
            if kind == 0:
                if created:
                    available.add(obj)
                    removed_by.pop(obj, None)
                else:
                    available.discard(obj)
                    removed_by[obj] = version
                continue
            if obj in available:
                continue
            # #609 F5. A POSITIVE, RECORDED REMOVAL. This is the one case the
            # creation-only model could not see at all, and it is reported
            # separately because the advice is the opposite: the object is not
            # "coming later", it is GONE, and no amount of adding versions to the
            # allowlist will bring it back.
            if obj in removed_by:
                problems.append(
                    f"{version} references missing {obj} ({reason}); it was "
                    f"DROPPED (or renamed away) by {removed_by[obj]} and not "
                    f"re-created -- would abort the batch (42P01 undefined_table "
                    f"/ 42883 undefined_function). Adding versions to the "
                    f"allowlist cannot fix this: either {version} is referencing "
                    f"the wrong name, or {removed_by[obj]} should not be in this "
                    f"batch."
                )
                continue
            known = sorted(creators.get(obj, []))
            if not known:
                # No local file creates it -- it predates the tracked history or
                # is not ours. Stay silent: this check may reject, never approve.
                continue
            # #1645. THE EVIDENCE CAN BE CONTRADICTED BY AN APPLIED FILE.
            #
            # `created_objects` reads a stripped body, so an object created by
            # an ALREADY-APPLIED migration through a dollar-quoted DDL literal
            # (20260825082910 creates public.style_group_tags inside
            # `pg_temp.popdam_1479_apply_final_ddl($ddl$create table ...$ddl$)`)
            # never enters `available`. The scanner then blamed the object on
            # the OLDEST file that creates it in plain text -- here the
            # permanently HARD_BLOCKED 20260825010603 -- and refused a batch
            # whose dependency production has satisfied since 2026-08-25. That
            # is a false REJECT with no legal remedy: the named prerequisite may
            # never be promoted.
            #
            # This is deliberately a RESCUE, not a widening of `available`. The
            # strict scan still decides what is available to UNAPPLIED files, so
            # no false ACCEPT is introduced: the widened read is consulted only
            # against the remote-applied prefix, and only to decide whether the
            # positive evidence for a refusal survives. When it is contradicted
            # the check falls back to the module's standing policy for an
            # unknown creator -- stay silent. It may still REJECT; it is still
            # never an APPROVAL.
            if _created_by_applied_dynamic_ddl(obj, migrations, remote):
                continue
            problems.append(
                f"{version} references missing {obj} ({reason}); "
                f"created by {', '.join(known)} which is not applied and not "
                f"earlier in the batch -- would abort the batch "
                f"(42P01 undefined_table / 42883 undefined_function)"
            )
    if problems:
        raise GuardError(
            "whole-batch preflight failed; the batch cannot run end to end:\n  "
            + "\n  ".join(problems)
        )


def preflight(
    repo: Path,
    raw_allowlist: str,
    ledger: Path,
    derivation_overrides: dict[tuple[str, str], str] | None = None,
    ledger_name: str = "production",
    existing_relations: frozenset[str] = frozenset(),
    *, sandbox_dflow_prod_absent: bool = False,
) -> None:
    remote = parse_remote_versions(ledger)
    allowlist = parse_allowlist(raw_allowlist, remote, migration_target_for_ledger(ledger_name))
    migrations = local_migrations(repo)
    validate_candidates(migrations, allowlist, remote, derivation_overrides, ledger_name)
    if (existing_relations or sandbox_dflow_prod_absent) and ledger_name != "sandbox":
        raise GuardError("live dependency catalog is supported only for sandbox")
    preflight_batch(
        migrations, allowlist, remote, existing_relations,
        sandbox_dflow_prod_absent=sandbox_dflow_prod_absent,
    )
    print(
        f"PREFLIGHT OK: {len(allowlist)} migrations, no missing non-deferrable "
        "dependency. This is a pre-filter, NOT an approval -- the rehearsal "
        "against a production-shaped database remains the authoritative gate."
    )


def prepare(
    repo: Path,
    output: Path,
    commit_sha: str,
    raw_allowlist: str,
    ledger: Path,
    derivation_overrides: dict[tuple[str, str], str] | None = None,
    ledger_name: str = "production",
    existing_relations: frozenset[str] = frozenset(),
    *, sandbox_dflow_prod_absent: bool = False,
) -> None:
    remote = parse_remote_versions(ledger)
    allowlist = parse_allowlist(raw_allowlist, remote, migration_target_for_ledger(ledger_name))
    migrations = local_migrations(repo)
    validate_candidates(migrations, allowlist, remote, derivation_overrides, ledger_name)
    # AGENTS.md section 6.8: the whole batch must be proven runnable end to end
    # before anything is applied, never one migration at a time.
    if (existing_relations or sandbox_dflow_prod_absent) and ledger_name != "sandbox":
        raise GuardError("live dependency catalog is supported only for sandbox")
    preflight_batch(
        migrations, allowlist, remote, existing_relations,
        sandbox_dflow_prod_absent=sandbox_dflow_prod_absent,
    )
    if output.exists():
        raise GuardError(f"bounded checkout already exists: {output}")
    subprocess.run(
        ["git", "worktree", "add", "--detach", str(output), commit_sha],
        cwd=repo,
        check=True,
    )
    keep = remote | set(allowlist)
    for version, path in local_migrations(output).items():
        if version not in keep:
            path.unlink()
    remaining = set(local_migrations(output))
    expected = set(migrations) & keep
    if remaining != expected:
        raise GuardError("bounded checkout does not match the approved file set")
    # Pin the exact byte content of every file that survived pruning, so the
    # later `assert_bounded` can refuse any drift between this step and the
    # push. Written last, after the file-set check, so it reflects the final
    # bounded state and nothing after it mutates the checkout.
    write_content_manifest(output)


def assert_bounded(
    directory: Path,
    raw_allowlist: str,
    ledger: Path,
    derivation_overrides: dict[tuple[str, str], str] | None = None,
    ledger_name: str = "production",
) -> None:
    """Re-prove that a checkout is still bounded, immediately before it is pushed.

    ``prepare`` prunes the checkout to exactly ``remote | allowlist`` and that
    pruning is the ONLY thing that makes ``--include-all`` safe: the bound is the
    filesystem, not the flag. ``prepare`` and the push happen in separate steps,
    so this re-checks the invariant at the point of use rather than trusting a
    result computed earlier in the job.
    """
    remote = parse_remote_versions(ledger)
    allowlist = parse_allowlist(raw_allowlist, remote, migration_target_for_ledger(ledger_name))
    # Re-prove atomicity at the point of use too, for the same reason this
    # function re-proves boundedness: `prepare` and the push are separate steps.
    assert_atomic_batches(allowlist, remote)
    # Re-prove the declared derivation bases here too, and against the files
    # ACTUALLY IN THE CHECKOUT about to be pushed rather than the ones `prepare`
    # read. This is the last step before the push, and a declaration that changed
    # in between must not be taken on trust (issue #1608).
    assert_declared_bases_present(
        local_migrations(directory), allowlist, remote, derivation_overrides
    )
    keep = remote | set(allowlist)
    on_disk = set(local_migrations(directory))
    if not on_disk:
        raise GuardError(f"no migrations found in bounded checkout: {directory}")
    extra = sorted(on_disk - keep)
    if extra:
        raise GuardError(
            "bounded checkout is NOT bounded -- --include-all would sweep "
            f"unapproved migrations: {extra}"
        )
    # Re-prove the BYTE CONTENT too, not just the file set. The membership check
    # above cannot see a file whose contents drifted (or whose pinned digest was
    # hand-edited) between `prepare` and this push; this comparison can, and it
    # fails closed on every form of divergence. Run AFTER the file-set checks so
    # an added file still produces the existing, named-membership message.
    assert_content_manifest(directory)
    print(
        f"BOUNDED OK: {len(on_disk)} migration files on disk, all within "
        f"remote-ledger | allowlist ({len(allowlist)} allowlisted), content "
        "manifest verified."
    )


def verify_dry_run(path: Path, raw_allowlist: str, ledger: Path | None = None, ledger_name: str = "production") -> None:
    # `ledger` is OPTIONAL and only feeds the ledger-aware co-presence rule.
    # Omitting it keeps the stricter ledger-blind behaviour, which fails closed.
    # The lane workflow passes it so an already-applied required fix does not
    # deadlock this step after `prepare` and `preflight` have already accepted
    # the same allowlist.
    remote = parse_remote_versions(ledger) if ledger is not None else frozenset()
    allowlist = parse_allowlist(raw_allowlist, remote, migration_target_for_ledger(ledger_name))
    raw = path.read_text(encoding="utf-8")
    marker = "Would push these migrations:"
    if marker not in raw:
        raise GuardError("dry run did not contain the expected migration list")
    actual = [
        match.group(1)
        for line in raw.split(marker, 1)[1].splitlines()
        if (match := MIGRATION_LINE_RE.match(line))
    ]
    if actual != allowlist:
        raise GuardError(
            f"dry run did not exactly match: expected {allowlist}, got {actual}"
        )


def _add_derivation_override(sub: argparse.ArgumentParser) -> None:
    """The recorded escape hatch for the issue #1608 derivation gate.

    Repeatable, and each value must name the resulting state -- see
    `migration_derivation.parse_overrides`. Accepted overrides are PRINTED into
    the run log rather than merely honoured, so the decision survives the run.
    """
    sub.add_argument(
        "--derivation-override",
        action="append",
        default=[],
        metavar="VERSION:BASE=NOTE",
        help=(
            "Promote VERSION even though its declared base BASE is absent from the "
            "target ledger. NOTE must state what the database will actually hold "
            "afterwards and is recorded verbatim in the run log."
        ),
    )


def read_sandbox_dependencies(
    ledger_name, project_ref, token, query=None, fetch=None,
) -> tuple[frozenset[str], bool]:
    """Read current relations and whether the conditioned production schema is absent."""
    if ledger_name != "sandbox" or project_ref != "xupnyeifmpsacrqahwwm":
        raise GuardError("live dependency reads require the exact DesignFlow sandbox target")
    if not token:
        raise GuardError("sandbox live dependency read requires SUPABASE_ACCESS_TOKEN")
    # This reader uses only stdlib so sandbox-only inspection cannot expand
    # the production preview producer's pinned executable/data closure.
    def read_api(suffix, payload=None):
        request = urllib.request.Request(
            f"https://api.supabase.com/v1/projects/{project_ref}{suffix}",
            data=None if payload is None else json.dumps(payload).encode(),
            headers={"Authorization": f"Bearer {token}",
                     "User-Agent": "shared-db-sandbox-dependency-proof/1",
                     "Content-Type": "application/json"})
        with urllib.request.urlopen(request, timeout=60) as response:
            body = response.read()
        try:
            return json.loads(body.decode("utf-8"))
        except ValueError as exc:
            raise GuardError(f"sandbox Management API returned unreadable JSON: {exc}") from exc
    if fetch:
        project = fetch(project_ref, token)
    else:
        project = read_api("")
    if not isinstance(project, dict) or (project.get("id") or project.get("ref")) != project_ref:
        raise GuardError("Management API returned a different sandbox project identity")
    statement = """
            WITH dependencies AS (
                SELECT n.nspname || '.' || c.relname AS name
                FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                WHERE n.nspname IN ('dflow','core','plm','app','pim','crm','ingest','api','dam','hts_rag','archive','public') AND c.relkind IN ('r','p','v','m','f')
                UNION
                SELECT n.nspname || '.' || p.proname
                FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                WHERE n.nspname IN ('dflow','core','plm','app','pim','crm','ingest','api','dam','hts_rag','archive','public') AND p.prokind IN ('f','p')
            )
            SELECT name, NULL::boolean AS dflow_prod_present FROM dependencies
            UNION ALL
            SELECT NULL::text, EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='dflow_prod')
            ORDER BY 1
        """
    # api, dam, hts_rag, archive and public joined the sandbox on owner approval (#6356, 2026-11-16).
    rows = query(project_ref, token, statement) if query else read_api(
        "/database/query", {"query": statement, "read_only": True})
    if not isinstance(rows, list) or not rows:
        raise GuardError("sandbox dependency catalog is missing or empty")
    names = []
    dflow_prod_presence = []
    for row in rows:
        name = row.get("name") if isinstance(row, dict) else None
        if isinstance(row, dict) and "name" in row and name is None and type(row.get("dflow_prod_present")) is bool:
            dflow_prod_presence.append(row["dflow_prod_present"])
            continue
        if not isinstance(name, str) or not re.fullmatch(r"(?:dflow|core|plm|app|pim|crm|ingest|api|dam|hts_rag|archive|public)\.[A-Za-z_][A-Za-z_0-9]*", name):
            raise GuardError("sandbox dependency catalog contains an invalid relation")
        names.append(name)
    if len(dflow_prod_presence) != 1 or not names:
        raise GuardError("sandbox dependency catalog lacks exact production schema presence evidence")
    if len(names) != len(set(names)):
        raise GuardError("sandbox dependency catalog contains duplicate relations")
    print(f"LIVE SANDBOX DEPENDENCIES: {len(names)} relations, sha256=" +
          hashlib.sha256(json.dumps(sorted(names)).encode()).hexdigest())
    return frozenset(names), not dflow_prod_presence[0]


def main() -> int:
    parser = argparse.ArgumentParser()
    subs = parser.add_subparsers(dest="command", required=True)
    prep = subs.add_parser("prepare")
    prep.add_argument("--repo", type=Path, required=True)
    prep.add_argument("--output", type=Path, required=True)
    prep.add_argument("--commit-sha", required=True)
    prep.add_argument("--allowlist", required=True)
    prep.add_argument("--remote-ledger", type=Path, required=True)
    prep.add_argument("--ledger-name", choices=LEDGER_NAMES, default="production")
    prep.add_argument("--sandbox-live-dependencies", action="store_true")
    _add_derivation_override(prep)
    pre = subs.add_parser("preflight")
    pre.add_argument("--repo", type=Path, required=True)
    pre.add_argument("--allowlist", required=True)
    pre.add_argument("--remote-ledger", type=Path, required=True)
    pre.add_argument("--ledger-name", choices=LEDGER_NAMES, default="production")
    pre.add_argument("--sandbox-live-dependencies", action="store_true")
    _add_derivation_override(pre)
    bounded = subs.add_parser("assert-bounded")
    bounded.add_argument("--dir", dest="directory", type=Path, required=True)
    bounded.add_argument("--allowlist", required=True)
    bounded.add_argument("--remote-ledger", type=Path, required=True)
    bounded.add_argument("--ledger-name", choices=LEDGER_NAMES, default="production")
    _add_derivation_override(bounded)
    verify = subs.add_parser("verify-dry-run")
    verify.add_argument("--dry-run-output", type=Path, required=True)
    # REQUIRED on the CLI even though the Python function's `ledger` is
    # optional. The function stays optional for `production_catalog_verification`
    # and other direct callers; the LANE must never be able to omit it, because
    # an omitted ledger silently restores the exact B9 deadlock this flag exists
    # to remove (a loud refusal, but at the last gate, after everything else has
    # already passed). All four workflow call sites pass it; there is a test
    # asserting they always will.
    verify.add_argument("--remote-ledger", type=Path, required=True)
    verify.add_argument("--allowlist", required=True)
    verify.add_argument("--ledger-name", choices=LEDGER_NAMES, default="production")
    args = parser.parse_args()
    try:
        overrides = parse_overrides(getattr(args, "derivation_override", []))
        existing_relations = frozenset()
        sandbox_dflow_prod_absent = False
        if getattr(args, "sandbox_live_dependencies", False):
            existing_relations, sandbox_dflow_prod_absent = read_sandbox_dependencies(
                args.ledger_name, os.environ.get("SANDBOX_PROJECT_REF", ""),
                os.environ.get("SUPABASE_ACCESS_TOKEN", ""))
        if args.command == "prepare":
            prepare(
                args.repo.resolve(),
                args.output.resolve(),
                args.commit_sha,
                args.allowlist,
                args.remote_ledger,
                overrides,
                args.ledger_name,
                existing_relations,
                sandbox_dflow_prod_absent=sandbox_dflow_prod_absent,
            )
        elif args.command == "preflight":
            preflight(
                args.repo.resolve(), args.allowlist, args.remote_ledger, overrides,
                args.ledger_name,
                existing_relations,
                sandbox_dflow_prod_absent=sandbox_dflow_prod_absent,
            )
        elif args.command == "assert-bounded":
            assert_bounded(
                args.directory.resolve(), args.allowlist, args.remote_ledger, overrides, args.ledger_name
            )
        else:
            verify_dry_run(args.dry_run_output, args.allowlist, args.remote_ledger, args.ledger_name)
    except (GuardError, DerivationError, OSError, subprocess.CalledProcessError) as exc:
        print(f"BLOCKED: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
