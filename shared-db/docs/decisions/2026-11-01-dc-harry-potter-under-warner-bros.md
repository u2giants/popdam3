---
summary: "DC and Harry Potter are properties under Warner Bros, not standalone licensors."
kind: decision
status: current
read-when: mapping DC, Harry Potter, or Warner Bros in licensor/property tables
---

# DC and Harry Potter are properties under Warner Bros (§6.34)

**Decided by:** Albert Hazan, 2026-11-01

Settled decision: DC and Harry Potter are properties under Warner Bros, not standalone licensors.

Evidence: docs/decisions/2026-11-01-dc-harry-potter-under-warner-bros.md

<!-- kb-decision {"id":"shared-db.dc-harry-potter-under-warner-bros-dc-and-harry-potter-are-properties-under-warner-bros-6-34","kind":"rule","scope":"dc-harry-potter-under-warner-bros","authority":"application","date":"2026-12-19","status":"settled","source":"docs/decisions/2026-11-01-dc-harry-potter-under-warner-bros.md#dc-and-harry-potter-are-properties-under-warner-bros-634","terms":["dc harry potter under warner bros","mapping DC, Harry Potter, or Warner Bros in licensor/property tables"],"bindings":["docs/decisions/2026-11-01-dc-harry-potter-under-warner-bros.md"],"includes":["DC and Harry Potter are properties under Warner Bros, not standalone licensors."],"excludes":["Do not override this settled decision without a newer equal-or-higher authority ruling."],"exception_to":[],"supersedes":[]} -->

## Decision

DC and Harry Potter are properties belonging to licensor Warner Bros, not separate licensors.

> "DC and Harry Potter were not left out. they used to (Wrongly) be listed as their own licensors. that was wrong, they are properties under Warner Bros, which is how it is now."

## Why

Corrects legacy misclassifications where major Warner Bros franchises were modeled as top-level licensors.

## Where the link must hold

Both `core.property.licensor_id` and DesignFlow's `merchGroup.parent_id` (CW001 and SP001) must point these properties at Warner Bros. ColdLion sends no licensor-to-property link, so no nightly sync repairs a wrong one. On 2026-12-18, 25 properties (50 rows) were found back under the retired DC / HP rows in `dflow_prod."merchGroup"`, which blocked a style review. Albert, 2026-12-18 12:02 PM EST: "yes, move them back under Warner Bros". Migration `20261226013300` (#7838) moved them the same day.

## Rejected

Creating or restoring standalone `DC` or `Harry Potter` rows in `core.licensor`.

## Source

Original record (left in place): [`docs/owner-rulings-part-4.md` §6.34](../owner-rulings-part-4.md#634-owner-ruling--dc-and-harry-potter-are-properties-under-warner-bros-albert-hazan-2026-11-01)
