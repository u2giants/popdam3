---
issue: 977
status: OPEN
repo: u2giants/popdam3
owner: unassigned; each item names the issue or event that picks it up
---

# Carryover from the October and November 2026 handoffs

Twenty-five handoffs dated 2026-10-25 to 2026-11-23 were retired on 2026-12-24 under the documentation
keeper's successor rule (issue #977). Their code is on `main`. This file holds the obligations that were
still open. The rulings and dead ends they held are in
[docs/operational-lessons.md](../docs/operational-lessons.md). The retired files stay readable at
[commit 293e959ec](https://github.com/u2giants/popdam3/tree/293e959ec27a17f9efab6c272590235e43d2dc66/HANDOFF.d).

## 1. Burlington buy sheet: prove the official-order outcome (waits on ColdLion)

Expected about December 2026 to January 2027. When ColdLion shows Burlington sales orders for references
D3722 to D3726, D3728 to D3730 and D3733 to D3736 (the others are not Burlington), read each one back. Expect one of two outcomes and zero duplicates:

- distribution-center lines under the D-number, with the buy-sheet line voided and linked
  (`metadata.orderlist_replaced_by_distro`); or
- the ColdLion references on the same line (one to one).

If neither happens, look at the pairing filter in `order-intake-distro.mjs` and `order-intake-write.mjs`.

```sql
select o.production_order_number, l.sku, l.start_ship_date, l.quantity_ordered
from plm.production_order_line l
join plm.production_order o on o.id = l.production_order_id
join plm.production_order_line_source_ref r on r.production_order_line_id = l.id
 and r.source_system = 'popdam_buy_sheet'
order by 1, 3, 2;
```

On 2026-11-10 this returned 54 rows, 14,400 / 11,400 / 4,800 units by ship date.

Also open from the same work:

- "Held: needs an order number" has run only in local and CI tests. The first time a sheet holds a pack
  with no OrderList order, check that the preview keeps it held until a D-number is typed, then shows "New".
- The suggested assortment description (`src/lib/assortment-description.ts`) waits on the merchandiser
  accepting its wording. Change it only if a different format is asked for.
- The sandbox site opened without a login for Albert's test. Albert: "don't set automatic removal. i will
  come to you when i'm ready to remove". Issue #952 and `docs/deployment.md` → Sandbox site hold the
  current state and the removal steps.

## 2. AI tagging leftovers (issue #680)

Plan: [issue-680-full-ai-tagging-run.md](../docs/plans/issue-680-full-ai-tagging-run.md).

- 433 leftover records (207 + 226) need retire-or-keep with a reason, after #681. The list is
  `outcomes.csv` in `/volume1/docker/popdam/manual-scans/pdf-index-20261104-rescan-failures/` on edgesynology1.
- Check descriptions for text misread from the artwork (known samples: "aMEo", "BUYER").
- The 31-name list and the character relink still need an owner.

## 3. Stale-record retirement (issue #681)

Plan: [issue-681-stale-retirement-activation.md](../docs/plans/issue-681-stale-retirement-activation.md).
Read its STATUS for what remains; the proof that a moved file keeps its record was still open.

## 4. Database slowness and search (issue #804)

Plan: [issue-804-database-slowness-closeout.md](../docs/plans/issue-804-database-slowness-closeout.md).

- Keyword embedding time varies from 100 to 1500 ms per call (`popsg-query-embedding.ts`), the main
  remaining lever on search time when the handoffs were written.
- After new licensors or properties are added, re-run `scripts/popsg-name-vectors.mjs`.
- Watch that widening names does not flood results.
- Confirm that scheduled job 12 skips a rebuild when nothing changed.
- Live delivery of the four published tables was not proven in PopDAM or PopCRM.

## 5. Scanning

- `trigger-scan` called with the service key fails with "invalid input syntax for type uuid" because the
  caller is recorded as "system". See `docs/KNOWN_QUIRKS.md` #82. Start scans as a signed-in admin.
- A scan sometimes ends with the same small number of errors (four). Watch item; no cause proven.

## 6. Master Data Size and Depth (issue #1858 and the cutover plan)

- Remove the legacy writers only after parity: `plan_master_data_designflow_reference_cutover.md` Step 11.
- Conflict and failed-transfer cases were not confirmed as covered.
- 20,478 stored Depth values have no agreed meaning, 16,655 of them zero. Keep them as they are; never
  backfill from a number or label.

## 7. Plan housekeeping

- `plan_shared_data_no_copies.md`: check the deletion step in its STATUS before calling it finished.
- 82 of 98 plans for closed issues still say `status: open`. Correct a plan when its issue is next touched.

## Retention

Delete an item when its issue or event is proven. Delete this file when none remain.
