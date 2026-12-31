---
summary: Business rules for Products, Items, SKUs, style numbers, controlled descriptions, and prepacks (a manifest, not an Item; Albert 2026-09-06).
kind: living
status: current
read-when: handling item identity, style numbers, SKUs, prepacks or identifiers across systems
---

# Products, items, SKUs, and identifiers

**Status:** Proposed

## Identity

A Product or Item is the business object. A SKU, style number, ERP item number, and application row ID are identifiers for that object; none should be confused with the object itself. Separate source references must be retained when multiple systems describe the same Item.

Designs and creative concepts remain business assets even when no buyer selects them. Approved but unsold concepts and unpicked designs must remain findable and reusable rather than disappearing inside an old project.

## Every new DesignFlow item needs a picture — Settled, owner ruling by Albert Hazan, 2026-12-20

A new DesignFlow item cannot be created without a picture, however it is created (form, PDF or sheet upload, or any other route); existing items without a picture are not affected.

Asked "Must every new item have a picture?", Albert Hazan answered on 2026-12-20: "yes, every new item must have a picture." Application checks, screens and routes are implementation evidence and stay in the applications.

## Style numbers

A ColdLion style number is required only when a user requests ColdLion numbering. Draft or earlier-stage Items may exist without one. When supplied, each merchandise-group component used to request the number must exist and be active.

A failure to obtain a ColdLion style number must not destroy the Item or silently invent a number.

### ColdLion refuses codes that do not exist

**Settled 2026-11-24 (Albert, confirmed by ColdLion).** When an item sent to
ColdLion names a code that does not exist in ColdLion (for example a merchandise
group), ColdLion must refuse the whole item and say which value is wrong. It must
not create the item with that value left blank. Albert asked ColdLion for this;
ColdLion replied "We've added validations for put /items api".

DesignFlow shows that refusal to the user in plain words: which field is wrong,
that no item was created in ColdLion, and to pick an existing value (or have the
code added in ColdLion) before trying again.

Verified live 2026-11-24 1:50 PM EST: an item sent with made-up merchandise-group
codes was refused ("merchGroup01: Invalid Merch Group; …"), and no item was
created. Implementation evidence: popcre/designflow-item-master
`explainColdlionRejection` in `services/item_detail.service.js`.

## Classification and descriptions

Product classification follows [`merchandise-and-product-taxonomy.md`](merchandise-and-product-taxonomy.md). A controlled description keeps Product Type, subtype, Licensor, Property, artwork wording, and size as separate facts even when presented as one readable description.

## Prepacks and assortments

**Settled — Albert Hazan, 2026-09-06.** A prepack is not an Item. It is a manifest of the Items packed in a carton. An Item in the creative systems will never map to a prepack, so prepacks belong to the transactional ERP domain and are out of scope for creative Master Data work. Prepacks must be excluded from any population being assessed for missing Licensor or Property, not chased for attribution.

An assortment head and a prepack member are different business objects. The assortment head is the orderable carton and legitimately carries no single Licensor or Property, because it mixes several. The member is a real single-property Item and must carry its own Licensor and Property. Reporting an assortment head as an Item with missing Licensor data is a false defect.

Assortment membership is the controlling test, not the shape of the style number. Style-number length and format correlate with assortment status but misclassify in both directions and must not be used as the rule. Measured on 2026-09-07, the shape heuristic missed **41** assortments carrying normal-looking item numbers and wrongly discarded genuine components. Replacing it with the stock record's own `prepackCode` gave **1,846** prepack heads and **4,662** prepack members with only **3** items in both sets — effectively disjoint, and decidable from evidence rather than from a guess.

### Source authority: ColdLion outranks DesignFlow

**Settled — Albert Hazan, 2026-09-08, given in session and recorded here because it existed nowhere in the repository.** ColdLion is always authoritative over DesignFlow. Where the two disagree on any item fact, ColdLion wins; DesignFlow is a downstream copy and is never the reason to keep a value ColdLion contradicts.

**What "authoritative" covers. Settled — Albert Hazan, 2026-12-19:** "ColdLion is always authoritative when it has something our database doesn't have or it has something that conflicts with what we have." A blank or zero in ColdLion is neither, so it never erases a value DesignFlow holds (first ruled the same day for width, depth, weight, carton measurements and units: "Keep typed measurements"). Merchandise-group codes, including the MG04 size, must always come from ColdLion (Albert Hazan, 2026-12-18: "any merchgroup values must come from coldlion, they are authoritative").

**A field's length follows ColdLion too. Settled — Albert Hazan, 2026-12-21:** "for any field where coldlion is authoritative, we can't change the field length." The Item Description, for example, stays at 100 characters. Text too long for such a field is refused with the field and its limit named, never cut and never solved by widening our own field ([designflow-item-master conventions](https://github.com/popcre/designflow-item-master/blob/develop/docs/conventions.md)). The ruling does not cover a field that only our own systems hold, which ColdLion does not own.

This settles how prepack codes are sourced. The 1,454 prepack codes visible today on the frozen item-master snapshot reached us through DesignFlow, which had itself taken them from ColdLion's own nightly prepack association sync — so the apparent conflict was never ColdLion missing the data, only our reading it at second hand. ColdLion's stock feed carries roughly 7,161 prepack-bearing rows, about five times more. The correct move is therefore to cut over to ColdLion and build the missing loader, not to hold the cutover to protect the stale copy. The loader is tracked at u2giants/popdam3#114; the destination column already exists and is empty.

Do not write placeholder text into a prepack code field to mark rows for later. A placeholder is indistinguishable from a real code to every consumer that reads the column, and an empty column with a tracked loader is the honest state.

### An item ColdLion deleted is made inactive, never deleted — Settled, owner ruling by Albert Hazan, 2026-12-22

Albert's exact words, 2026-12-22, about 11:49 AM EST ([his decisions that day](https://github.com/popcre/designflow-frontend/issues/939#issuecomment-7959562760)):

> "our systems should be inactivating (not deleting) items that ColdLion deletes."

He said this after hearing that three SKUs had been removed in ColdLion and stayed active in DesignFlow.

- **Applies to** an item that was in ColdLion and is no longer there. Every POP system that keeps its own item list makes it inactive. The row, its history, files and orders stay.
- **Does not apply to** an item that was never in ColdLion: a new item waiting for its SKU, a reference number, a DesignFlow-only library entry. Being absent from ColdLion is not proof of deletion; the item must be shown to have been there before.
- **Only a complete ColdLion list proves absence.** A partial or failed read changes nothing.
- **If ColdLion has the item again, ColdLion's own active flag decides again,** without anyone asking.
- **An item with open work is still made inactive.** The open order, quote, sample or licensing step is reported, not hidden. The last two points are how the rule is applied, following "ColdLion wins" above; Albert's words do not address them.
- **This is following ColdLion, not a POP decision about an item.** Nobody at POP switches an item off by hand; to retire an item, it is changed in ColdLion.

An item that was in ColdLion and is no longer there is made inactive in every POP system that keeps an item list, and is never deleted.

Evidence: docs/business-rules/product-items-and-identifiers.md

<!-- kb-decision {"id":"shared-db.coldlion-deleted-items-an-item-coldlion-deleted-is-made-inactive-never-deleted","kind":"incident","scope":"coldlion-deleted-items","authority":"owner","date":"2026-12-22","status":"settled","source":"docs/business-rules/product-items-and-identifiers.md#an-item-coldlion-deleted-is-made-inactive-never-deleted--settled-owner-ruling-by-albert-hazan-2026-12-22","terms":["ColdLion","deleted item","inactive","DesignFlow","PopDAM"],"bindings":[],"includes":["An item that was in ColdLion and is no longer there is made inactive in every POP system that keeps an item list, and is never deleted."],"excludes":[],"exception_to":[],"supersedes":[]} -->

### Tests and placeholders ColdLion deleted may be fully deleted — Settled, owner ruling by Albert Hazan, 2026-12-22

This is the exception to the section above. Albert's exact words, evening of 2026-12-22 EST ([recorded with the item list](https://github.com/popcre/designflow-data-syncing/issues/371#issuecomment-7973866080)):

> "tests and placeholders can be fully deleted (not just inactivated)."

At 8:57 PM EST the same day, after seeing the exact list, he approved it ([recorded here](https://github.com/popcre/designflow-data-syncing/issues/371#issuecomment-7975698808)):

> "18. delete the 33"

- **Applies to** a test or placeholder item that ColdLion deleted.
- **Does not apply to** any other item ColdLion deleted. It is made inactive and never deleted, as above.
- **The 33:** Albert approved them as a list of item numbers. An item with an order, quote or sample is stopped and reported, not deleted. His words do not say whether a later list needs his approval; ask him.

Exception: a test or placeholder item that ColdLion deleted may be fully deleted, not just made inactive. Every other item ColdLion deleted is still made inactive and never deleted.

Evidence: docs/business-rules/product-items-and-identifiers.md

<!-- kb-decision {"id":"shared-db.coldlion-deleted-test-items-tests-and-placeholders-coldlion-deleted-may-be-fully-deleted","kind":"incident","scope":"coldlion-deleted-test-items","authority":"owner","date":"2026-12-22","status":"settled","source":"docs/business-rules/product-items-and-identifiers.md#tests-and-placeholders-coldlion-deleted-may-be-fully-deleted--settled-owner-ruling-by-albert-hazan-2026-12-22","terms":["ColdLion","deleted item","test item","placeholder","delete","inactive"],"bindings":[],"includes":["Exception: a test or placeholder item that ColdLion deleted may be fully deleted, not just made inactive. Every other item ColdLion deleted is still made inactive and never deleted."],"excludes":[],"exception_to":[],"supersedes":[]} -->

### Prepack head and prepack member are two different fields

**Verified 2026-09-07. Head/member labelling corrected 2026-09-11 (issue #2611).**

A head and a member are genuinely different business objects, and reading one
where the other was meant inverts the answer. That part stands. What was wrong
was which field marks which.

**Correction.** This section previously said `public.erp_items_current.prepack_code`
marks prepack **heads**. Re-derived against production on 2026-09-11, it does
not: `erp_items_current` is a frozen DesignFlow snapshot (last synced
2026-05-21) and almost every one of its prepack rows is a live prepack
**member**, with essentially none being a head. The low Property-resolution rate
that made it look like a head field is explained by the age of the snapshot, not
by the role of the rows. `public.erp_items_current` is being retired by issue
#2482 and must not be used for this test at all.

For **exclusion** use `plm.prepack_role` without reimplementing it. Both
roles are excluded. For **identification**, read the corrected source table
below. The item-detail marker identifies a head even where the function
labels it a member. Look up the components under that head in
`coldlion.prepack_detail`.

| Source | Marks |
|---|---|
| `coldlion.prod_history_component.prepack_item_no` | prepack **heads** — the orderable assortment carton, transaction-attested |
| `coldlion.item_detail.pre_pack_code` | prepack **heads/parents** — the orderable set itself; its components are enumerated in `coldlion.prepack_detail` under that code (verified on live data 2026-10-28, issue #4956: BRG6206 → PPK2943 with its four single-brand components in `prepack_detail` and no marker on the components; 2,542 marked items, effectively disjoint from the component list). The earlier reading of this row as a member marker is superseded by the 2026-09-28 `/itemDetails → prePackCode` correction below. Note `plm.prepack_role` (issue #2611) still labels `item_detail`-marked items `member`; for its exclusion purpose that is harmless (both roles are excluded from missing-attribution counting) but the label is inverted. |

Head codes and member codes are disjoint. Note the grain of the component
table: rows carrying a head are self-referencing (`sub_item_no =
prepack_item_no`), so it records *that* an ordered item is a prepack head and
does **not** enumerate that head's members.

For today's resolution rates, count `plm.item_missing_attribution` and group by
`plm.prepack_role` rather than quoting the figures that used to sit here.

### Exclusions to apply before counting a "missing Licensor" population

**Settled — owner ruling by Albert Hazan, 2026-09-06:** "take out of this list
anything from 2021 and before. take out anything that is clearly not a product
and probably an ERP artifact (EXTRA COST, GLITTER FEE, REPRINT FEE)."

Items created in 2021 or earlier, and obvious ERP artifacts — extra cost,
glitter fee, reprint fee and similar charge lines — are excluded from any
population being assessed for a missing Licensor or Property.

The exclusions that get forgotten, in the order they bite: **non-licensed
divisions, prepack heads, prepack members, ERP charge lines, uncleaned test
rows.** Missing any one of them inflates the answer by an order of magnitude;
the full worked example, from a headline of thousands down to a single real
product, is in
[`unmapped-licensor-population.md`](unmapped-licensor-population.md).

## Non-inventory items

**Settled - Albert Hazan, 2026-09-07.** Not every row in the Item Master is a
product. Some rows exist only so that a charge, a placeholder, or a consumed
input can be put on an order or a cost record. Those rows are non-inventory
items and must be marked accordingly.

An entry is a non-inventory item when it is any of:

- a **fee or charge** - extra cost, glitter fee, reprint fee, colour corners,
  handling, foil stamp fee, tooling or machine-tool charge, labelling fee,
  sample charge, port charge, repackaging, plate cost, ticketing, discount,
  commission, freight or shipping charge, small-order fee;
- a **raw material or component** consumed into a finished product - lenticular
  material, felt pieces, clear hang tabs, PVC window film. These are physically
  held, but they are inputs, not sellable goods;
- a **sample or test placeholder** that exists to carry a transaction rather
  than to be sold;
- a **digital or downloadable good** that is never stocked.

An entry is an inventory item, and must not be marked non-inventory, when it is
a finished good we sell, **or a store fixture we physically own and hold** -
display racks, rack signage, PDQ units, spinners, brackets, card attachments.
A fixture is not sold, but it is real stock and is counted as such.

The controlling test is whether the entry represents something held and counted
as stock, not whether it is sold. A physical thing we hold is inventory even
when it never reaches a customer; a charge or a consumed input is not inventory
even when it appears on the same order.

### Non-inventory items do not belong in the served product data

**Settled - Albert Hazan, 2026-09-07.** Entries flagged as non-inventory must
not be carried forward into the item data our applications read. They are
bookkeeping entries, not products, and every downstream count, catalogue,
search result, and report that treats them as products is wrong.

This rule governs the served result, not the raw landing copy. The raw copy
from the source system stays complete, because production order lines do
reference charge and material entries and those references must still resolve;
the exclusion is applied when the item data is published for applications to
use. Dropping the rows from the landing copy instead would orphan real order
lines.

The flag is only as good as its maintenance. Until the source data is corrected,
excluding on the flag alone removes far fewer entries than it should - see the
evidence note at the end of this topic.

Flag census, 2026-09-25: `coldlion.item_header.non_inventory_item` is `Y` on
36 of 18,990 current items and `N` on the rest — still heavily under-used (only
one of the two HANG TAB items is flagged, for example). **Settled — Albert
Hazan, 2026-09-25 (issue #3024 review):** items flagged non-inventory are also
ignored for product-type reading; no product type is stored for them.

## Prepack parents: how to identify them, and how they get their MG codes

**Settled — Albert Hazan, 2026-09-25 (issue #3024 review).** An item that is a
prepack parent (a set sold as one item) does **not** get its `mgCategory` or
MG01–MG04 codes derived from its own description. It inherits them from its
child items. Parent descriptions typically name several products at once
("Mixed Pack …", "… Asst") and must never drive code derivation.

The live `/items` feed carries no prepack marker on the item row — but the
SKU-level endpoint does. **Correction, 2026-09-28 (owner-prompted
re-investigation): the authoritative live parent marker is
`GET /itemDetails` → `prePackCode`** (one row per item; pull with
`companyCode=EDGEHOME` only — the endpoint refuses `page`/`size` and returns
a plain JSON array). Measured live 2026-09-28: **2,513 distinct items carry a
prePackCode; 2,516 rows' items are current** in `coldlion.item_header`. Do
not use these fallbacks as primary sources:

- `archive.erp_items_current.prepack_code IS NOT NULL` finds only ~1,454
  sets (1,437 current) — the archive **undercounts by ~1,000** because it is
  a DesignFlow-era snapshot.
- `coldlion.prepack_detail.item_no` lists the **component** items inside
  prepack recipes (6,515 distinct, 2026-09-25) — real single products, NOT
  the parents. Excluding `prepack_detail` item numbers from a catalogue
  would remove real products, not sets.

The item-master mirror tables (`coldlion.item_header`,
`plm.item_import`) do not carry `prePackCode`; a database-resident parent
flag requires reading `/itemDetails` in the sync.

**Assortment-worded items — same treatment.** Owner ruling, Albert Hazan
2026-09-25 (issue #3024 review): items whose description says assortment
("Asst", "Assorted", e.g. "ASST LIC MDF WALL PLAQUES") are assortments even
when they carry no prepack code. (Corrected census, 2026-09-28: **661 of
714** assortment-worded live items DO carry a live `prePackCode`; only 53
rely on the wording rule alone.) They are excluded from product-type review
lists exactly like prepack parents — no independently derived product type.

## What is left after the exclusions is still not a catalogue

**Unknown, measured 2026-09-07.** It is tempting to define the product
catalogue as the Item Master minus prepacks and assortments, minus
non-inventory entries. That subtraction does not produce a catalogue today, for
two reasons, and neither is fixed by correcting the non-inventory flag.

First, there is no marker on the item header that says an entry is a prepack or
an assortment head. The pack-type field carries a single value across every row
and the item-type field is empty on every row, so assortment membership has to
be established from a separate source, not read off the item. The exclusion is
therefore a join against other data, not a filter.

Second, a large body of entries is neither a product, a prepack, nor a
non-inventory charge: entries with no description at all, entries whose
description is keyboard noise, entries named as tests, and entries with no item
number that look like abandoned drafts. Roughly 450 such entries were counted on
2026-09-07. Correcting the non-inventory flag will not touch them, because they
are not charges - they are unfinished or abandoned records.

A defensible catalogue therefore needs a third exclusion for junk and draft
records, and a prepack join, in addition to the non-inventory rule. Until all
three exist, the item list minus the two exclusions is a smaller item list, not
a product catalogue.

## Lifecycle

Stage, lifecycle, next action, owner, blocker, and required evidence are different facts. A single status label must not be made to carry all of them. Every transition that becomes Settled must identify the object, starting and ending state, permitted role, required evidence, next owner, rejection/reversal behavior, and related notifications.

## Implementation and evidence

Application plans and Item Master validation notes may describe screens, endpoints, fields, and proposed transitions. They must link here and to [`product-development-workflow.md`](product-development-workflow.md) instead of becoming separate business authorities.

The item record itself carries no assortment flag, so assortment status is read from the transactional feeds. **Corrected 2026-09-11 (issue #2611):** this paragraph previously said an inventory row carrying a prepack code identifies that item as the assortment head. It does not — `coldlion.inventory.prepack_code` is empty on every row in production, so it identifies nothing. Heads come from the production-history components feed and from the item-detail marker, and members are listed in `coldlion.prepack_detail` (corrected 2026-10-28, issue #4956; see [the source table](#prepack-head-and-prepack-member-are-two-different-fields)). `plm.prepack_role` still labels item-detail heads `member`, so use it only to exclude both. The two populations are effectively disjoint. An Item that appears in neither feed carries no assortment evidence either way and must be reported as unconfirmed rather than assumed.

The ColdLion ERP carries this distinction as a single-character flag on the item
record, mirrored into our systems as the Item Master's non-inventory field. The
flag is not maintained: as measured on 2026-09-07 only 15 of roughly 19,600 item
records carried it, while at least 35 further entries - including glitter fee,
reprint fee and colour corners - were recorded as ordinary products, and around
4,700 records had the field left blank rather than set either way. A blank or
"not non-inventory" value is therefore evidence of nothing, and this field must
not be used on its own to decide whether a row is a real product until it has
been corrected at source and kept current.
