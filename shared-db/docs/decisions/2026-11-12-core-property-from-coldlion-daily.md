---
summary: "core.property is ColdLion's Property list, populated daily via ColdLion -> landing table -> app table."
kind: decision
status: current
read-when: loading, syncing, or modifying core.property
---

# core.property is ColdLion's Property list, filled daily from landing (§6.37)

**Decided by:** Albert Hazan, 2026-11-12

core.property holds ColdLion's Property list populated daily from landing rather than manual edits.

Evidence: docs/decisions/2026-11-12-core-property-from-coldlion-daily.md

<!-- kb-decision {"id":"shared-db.core-property-daily-landing-core-property-daily-coldlion-sync","kind":"rule","scope":"core-property-daily-landing","authority":"application","date":"2026-12-19","status":"settled","source":"docs/decisions/2026-11-12-core-property-from-coldlion-daily.md#coreproperty-is-coldlions-property-list-filled-daily-from-landing-637","terms":["core.property","coldlion landing"],"bindings":["docs/decisions/2026-11-12-core-property-from-coldlion-daily.md"],"includes":["core.property holds ColdLion's Property list populated daily from landing rather than manual edits."],"excludes":["Do not bypass canonical sources or modify unrelated scopes."],"exception_to":[],"supersedes":[]} -->

## Decision

`core.property` is populated daily from ColdLion through the established pipeline: ColdLion API → landing table → `core.property` used by the apps.

> "yes. all 3 should be filled from coldlion via the established path: coldlion to landing table, landing table to the table used by the apps."

## Why

Keeps the canonical property list synchronized automatically with ColdLion ERP.

## Rejected

Maintaining a separate manually-edited property list outside the ColdLion landing pipeline.

## Source

Original record (left in place): [`docs/owner-rulings-part-4.md` §6.37](../owner-rulings-part-4.md#637-owner-ruling--coreproperty-is-coldlions-property-list-filled-daily-from-the-landing-albert-hazan-2026-11-12)
