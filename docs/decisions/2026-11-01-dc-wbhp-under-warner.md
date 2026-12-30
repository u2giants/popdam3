---
summary: DC and WB/HP are properties under the Warner Bros licensor, never licensors of their own (owner ruling 2026-11-01).
kind: decision
status: current
read-when: resolving licensor or property for DC or WB/HP, or touching core.licensor DC/HP rows
---

# DC and WB/HP belong to Warner Bros

**Decided by:** Albert Hazan, owner ruling, 2026-11-01.

> "DC and WB/HP were not left out. they used to (Wrongly) be listed as their own licensors. that was wrong, they are properties under Warner Bros, which is how it is now."

**Decision:** DC and WB/HP are properties under the Warner Bros licensor (`WB`). Character and property work resolves them through the Warner scrape. A `DC` or `HP` SKU code, or a `DC`/`HP` row in `core.licensor`, does not make either one a licensor.

**Why:** they were wrongly listed as separate licensors. As of 2026-11-01 the live `core.licensor` table still held active `DC` and `HP` rows with no characters, so data had not caught up. Re-measure before relying on those rows.

**Rejected:** treating them as excluded, or as separate licensors.

Settled decision: DC and WB/HP are properties under the Warner Bros licensor, never licensors of their own (owner ruling 2026-11-01).

Evidence: docs/decisions/2026-11-01-dc-wbhp-under-warner.md

<!-- kb-decision {"id":"popdam3.dc-wbhp-under-warner-dc-and-wbhp-belong-to-warner-bros","kind":"rule","scope":"dc-wbhp-under-warner","authority":"application","date":"2026-12-19","status":"settled","source":"docs/decisions/2026-11-01-dc-wbhp-under-warner.md#dc-and-wbhp-belong-to-warner-bros","terms":["dc WB/HP under warner","resolving licensor or property for DC or WB/HP, or touching core.licensor DC/HP rows"],"bindings":["docs/decisions/2026-11-01-dc-wbhp-under-warner.md"],"includes":["DC and WB/HP are properties under the Warner Bros licensor, never licensors of their own (owner ruling 2026-11-01)."],"excludes":["Do not override this settled decision without a newer equal-or-higher authority ruling."],"exception_to":[],"supersedes":[]} -->

## Source

- [docs/idiosyncrasies.md, DC and WB/HP belong to Warner Bros](../idiosyncrasies.md#dc-and-wbhp-belong-to-warner-bros)
