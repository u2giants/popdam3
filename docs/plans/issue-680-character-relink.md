---
summary: Issue #680 plan: relink existing AI character tags to the licensor master list; read its STATUS section first.
kind: plan
status: open
read-when: implementing or planning issue work for issue-680
---

# Issue 680: relink existing AI character tags

Owning application issue: https://github.com/u2giants/popdam3/issues/680

## STATUS

**December 24, 2026: the relink scripts described below are retired and deleted (#797).** They predate the shared-character cutover of November 24, 2026. Every packet made before the cutover is void and must never be applied. What remains is moving the November full run's links from `asset_licensor_characters` to `asset_characters` and removing legacy links to another licensor's character; read the latest comments on #680. The rest of this section is history.

November 5, 2026: only the first narrow repair phase is delivered. The coordinator released ten assets/thirteen associations; the native runner committed eight assets/eleven associations and abstained on two assets. Every original row and association was independently preserved. Ordinary authenticated file access proves Chucky and Michael Myers; the other three named examples and whole historical coverage remain unfinished. The full tagging run and scan must continue unchanged. Resume from the latest signed Track T2 comment on the owning issue; protected manifests, journals and recovery material are never committed.

- [x] Track T1 source-backed character records and alias resolver delivered.
- [x] Native atomic runner merged in [PR796](https://github.com/u2giants/popdam3/pull/796), with reproducible concurrency/custody proofs and actual-schema read-only smoke.
- [x] Account for all 2,194 initial admitted snapshots, including unknown models; preserve their immutable packet.
- [x] Both independent BEFORE evaluation partitions completed and preserved before the first repair phase.
- [x] First released phase: eight assets/eleven associations committed; two abstentions preserved without retry or overwrite.
- [x] Independent full original-row/group preservation and authenticated Chucky/Michael Myers proofs retained privately.
- [ ] Complete normalized historical coverage, including the separate new-character go-live/cache/inflight tail.
- [ ] Deliver the two missing source-backed characters through their governed canonical successor and prove the catalog/parents live.
- [ ] Fresh reviewed packets and separate exact releases for every remaining repair, including earlier abstentions.
- [ ] All five requested examples through ordinary authenticated file access.
- [ ] live proof

## Scope and authority

Relink genuine existing active AI tags to newly delivered source-backed character identities. This is application row repair; it creates no canonical licensing records, schemas, migrations, models, configuration or worker deployment. The company licensing authority remains [Licensing Master Data](https://github.com/popcre/shared-db/blob/main/docs/business-rules/licensing-master-data.md).

The full tagging run remains running unchanged. This task never stops, restarts, requeues or retags it. Existing accepted and inflight provider receipts, in every operation status, exclude their assets. Track T1's already delivered sample remains preserved and is skipped when its link already exists.

## Repair contract

The read-only planner imports the delivered application resolver and licensing scope rules. It independently requires one active exact canonical/alias identity within the current licensor; ambiguity and failed reads abstain. Group licensing takes precedence under the application contract. Private snapshots include the complete asset, tags, current and legacy links, relevant group and source-backed character. No source path, licensed row or recovery image belongs in the public repository or issue.

Execution defaults to read-only. The initial REST write design is not released and must never be used to apply a packet. The delivered native transactional runner passed isolated PostgreSQL 17 concurrency and custody proofs; this does not release any additional packet. A released native apply names the exact private manifest hash, rechecks original rows, current scope, character identity and all-status receipt ownership, and appends only missing canonical associations. An unknown original model stays NULL. The original AI tag timestamp is retained; a deterministic relink never claims a fresh AI assessment. Existing tags, descriptions, model attribution, manual and legacy evidence, history, checkpoints and operation controls remain intact. Changed candidates abstain rather than overwrite concurrent work.

## Evidence and verification

The first model-recorded population contained 4,738 candidate assets. Independent bounded reads confirmed 45 deleted assets, leaving 4,693 live snapshots. The initial immutable planner packet held 136 missing pairs on 118 assets. A concurrent outcome-label bug affected only labels, never the pairs; a new version corrected its accounting to 118 append candidates, 2,962 without a missing unambiguous new identity, 1,607 scope abstentions and six receipt exclusions. Both versions remain private.

A controlled overlapping resolver regression proves an asset with no match cannot inherit another asset's append outcome. Additional tests cover every receipt status, exact preimages, preservation of manual/legacy evidence and NULL-model/original-timestamp attribution. A fresh read-only rehearsal checked all 118 first-packet assets: 117 ready and one transient resolver abstention; a separate fresh diagnostic resolved that asset successfully. This is preparation, not delivery.

Discovery including unknown models initially found 47,510 exact-name candidate assets before current licensing qualification. Its initial qualification/accounting is recorded below; broader normalized historical coverage remains incomplete. Whole-task completion requires every admitted candidate's outcome and genuine live proof of all five requested examples. The same issue remains open for the full tagging run and other independently owned tasks.

## Current bounded packet and atomic proofs

The expanded 47,510-asset population partitions into 2,194 current-licensor candidates, 39,874 without an exact current-licensor match, 4,402 deleted/missing assets and 1,040 explicitly unlicensed assets. All 35 initially failed candidate reads were recovered within the original bounded budgets. The latest immutable private packet has SHA-256 `a53f21a968f9ef575a7c9cff87ceed62cfbedcb0349d3406c9b4a6573e05ba43`: 3,009 missing pairs on 2,188 assets, including 2,873 unknown-model pairs, plus six no-op outcomes. Earlier packets remain preserved. This is preparation only; broader punctuation/normalization discovery still requires a coverage check.

The native runner uses SERIALIZABLE per-asset transactions, existing bulk-operation advisory/config locks, asset and existing child-row locks, group share locks and brief core-taxonomy share locks. It never locks all child tables. A separate fresh READ COMMITTED read-only connection, under those held locks and before insertion, compares the entire guarded input set and actual resolver trace with both reviewed preimage and owning snapshot. This catches the reproduced snapshot-before-asset-lock phantom. Lock/statement/transaction budgets remain 500 ms / 2,500 ms / 3 seconds. UTC and microseconds are preserved, as is JSON array order.

Reproducible tests are committed at `scripts/tests/atomic-ai-character-relink.pg17.test.mjs`; run with a dedicated disposable localhost PostgreSQL 17 database using `T2_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:PORT/postgres tsx --test scripts/tests/atomic-ai-character-relink.pg17.test.mjs`. The test refuses remote databases. All 24 cases passed, including genuine READ COMMITTED receipt/tag/link/group/taxonomy races, lock/statement/transaction timeouts, rollback, disk/post-read failures, reader cleanup and lost COMMIT responses before and after server commit. Phantom rejection checks require the exact changed-input reason and prove the competing rows survive unchanged; a source mutant removing the fresh-read guard wrongly commits the same reproduced race. Nine additional pure safety/adapter tests passed. Unknown commit outcomes require fresh point-read reconciliation; no blind retry or automatic restore exists.

Chase and Cheer Bear are not yet delivered to the admitted canonical catalog. Their governed need remains [shared-db #5683](https://github.com/popcre/shared-db/issues/5683). Source [PR5686](https://github.com/popcre/shared-db/pull/5686), version `20261105142616`, merged but native preview `42060060160` correctly refused target-specific complete source-reference witness differences and rolled back. Preserve that immutable SQL and failure; do not replay it. Separate nonmigration retirement [PR5714](https://github.com/popcre/shared-db/pull/5714) proposes blocking both automatic classification and explicit replay; installation remains pending its merge. Target-bound successor [draft PR5720](https://github.com/popcre/shared-db/pull/5720), reserved `20261105160717`, retains complete target-specific parent/source witnesses, primary publisher identities and the unchanged four-table barrier/budgets. It inserts only two characters/two provenance rows, with no aliases, property edges, parents or matched updates. Source preparation and passing local proofs are not catalog delivery; native checks, ordered preview/automatic production and live preservation proof remain pending.

The immutable full packet remains held except for its independently released child phase. An additional normalized packet has 207 pairs on 184 assets; it also remains held. Broader source-bound inventory is checkpointed and unfinished. The historical cutoff for the initial admitted catalog must not exclude later Chase/Cheer Bear tags: their finite cutoff must cover actual catalog go-live plus the existing five-minute prompt-cache lifetime and a genuinely drained subsequent batch. Prove the actual running worker path/settings and strict batch cursor advances; never reset the cache or tagging run. Every-status provider ownership exclusions and complete per-asset revalidation continue to apply.

The first released phase ran November 5, 2026, 9:55:19–9:55:32 AM EST. Eight native COMMIT outcomes were confirmed and none were unknown. The other two assets abstained for a bounded timeout and a concurrent change. Neither was retried, forced or restored. Any future attempt requires a fresh manifest/preimages and separate exact release. Full independent preservation checks covered all ten original assets and nine groups. The ordinary viewer showed the new Chucky and Michael Myers character associations; this is two of five required named examples, not whole-task completion. The repair window remains an explicit observational confound for later search evaluation.

A bounded native production READ ONLY smoke checked three existing assets/four pairs (three unknown models) against the actual PostgreSQL 17 schema: all three were ready with no abstentions. This used the unchanged TS resolver through the native adapter and preserved exact timestamp semantics, without row/table/advisory locks, inserts, search calls or model calls. The full reviewed packet was unchanged and a create-only private journal retains the evidence.

## Retired tooling

The scripts are in git history at `b3f1c79f`. Lessons worth keeping for any later row repair:

- One short SERIALIZABLE transaction per asset, with 500 ms lock, 2.5 s statement and 3 s transaction limits.
- Under the locks, re-read the inputs on a separate READ COMMITTED connection just before writing. This catches a row that changed after the snapshot.
- Skip every asset named in a bulk-operation receipt, whatever the receipt's status.
- When a COMMIT response is lost, read the row back; never retry blindly.
- An AI tag that matches a character's name is weak evidence. Many character records are franchise names or plain words.
