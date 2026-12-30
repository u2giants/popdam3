---
summary: "Ingest feeds must not silently drop records; property codes are unique only per licensor (licensor_id, code)."
kind: decision
status: current
read-when: designing or modifying ColdLion/ERP ingest feeds or property uniqueness constraints
---

# Feeds must not drop records; property codes are unique per licensor (§6.10)

**Decided by:** Albert Hazan, 2026-08-06

Settled decision: Ingest feeds must not silently drop records; property codes are unique only per licensor (licensor_id, code).

Evidence: docs/decisions/2026-08-06-feed-does-not-drop-records.md

<!-- kb-decision {"id":"shared-db.feed-does-not-drop-records-feeds-must-not-drop-records-property-codes-are-unique-per-licensor-6-10","kind":"rule","scope":"feed-does-not-drop-records","authority":"application","date":"2026-12-19","status":"settled","source":"docs/decisions/2026-08-06-feed-does-not-drop-records.md#feeds-must-not-drop-records-property-codes-are-unique-per-licensor-610","terms":["feed does not drop records","designing or modifying ColdLion/ERP ingest feeds or property uniqueness constraints"],"bindings":["docs/decisions/2026-08-06-feed-does-not-drop-records.md"],"includes":["Ingest feeds must not silently drop records; property codes are unique only per licensor (licensor_id, code)."],"excludes":["Do not override this settled decision without a newer equal-or-higher authority ruling."],"exception_to":[],"supersedes":[]} -->

## Decision

Ingest feeds must not drop records when codes collide across licensors (e.g., `CC` for DY/CC under Disney vs. Coca-Cola under Coca-Cola). Property codes are unique only per `(licensor_id, code)`.

> "If the CC is connected to a description that says DY/CC, it's Disney. If it says Coca Cola, it's under the Coca Cola licensor." — Albert Hazan, 2026-08-06

## Why

Different licensors legitimately reuse short property codes; global uniqueness on `code` causes silent data loss or ingest failures.

## Rejected

Enforcing global uniqueness on `core.property.code` or dropping unmatched/colliding rows during ingest.

## Source

Original record (left in place): [`docs/owner-rulings-part-2.md` §6.10](../owner-rulings-part-2.md#610-owner-rulings--the-licensorproperty-model-and-the-feed-should-not-drop-anything-albert-hazan-2026-08-06)
