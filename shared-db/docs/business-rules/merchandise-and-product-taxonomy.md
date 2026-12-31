---
summary: Settled merchandise-group hierarchy MG01-MG03 and beyond, seven product categories, and what each division (POP, Spruce Licensed, Spruce Generic) produces.
kind: living
status: current
read-when: working with merchandise groups, product types or division-specific taxonomy meaning
---

# Merchandise groups and product taxonomy

**Status:** Settled

## DesignFlow never contradicts ColdLion on MG values — Settled, owner ruling by Albert Hazan, 2026-12-21
<!-- kb-decision {"id":"shared-db.mg-values-match-coldlion","kind":"rule","scope":"mg-values-match-coldlion","authority":"owner","date":"2026-12-21","status":"settled","source":"docs/business-rules/merchandise-and-product-taxonomy.md#designflow-never-contradicts-coldlion-on-mg-values--settled-owner-ruling-by-albert-hazan-2026-12-21","terms":["MG code","MG value","merchandise group","ColdLion","DesignFlow","nightly copy","switch off"],"bindings":[],"includes":["MG codes, names, categories and active flags change in ColdLion first and then flow down to DesignFlow","MG values ColdLion does not have are switched off in DesignFlow when no item carries them"],"excludes":["Changing an MG code in DesignFlow to fix it","The parent tree, which DesignFlow owns"],"exception_to":[],"supersedes":[]} -->

Albert's exact words, 2026-12-21, 4:51 PM EST:

> "MG codes can't be changed in our system, they have to be changed in coldlion and then flow down to us as coldlion is the authoritative source and nothing we change in our system will flow up to coldlion."

And 4:58 PM EST:

> "why does anything in our system contradict anything in coldlion's system. i've said no less than 100 times that the nightly syncs should be updating our system. why is it not?"

**The rule: after every nightly copy, our MG list matches ColdLion's.** Same codes, names, categories, on and off. Any difference the copy does not explain is a fault in the copy. The session that finds it fixes the copy; it does not leave the difference, correct single rows by hand, or bring it to Albert as a question.

- **A value ColdLion does not have is wrong in DesignFlow,** even if someone chose it here on purpose. The nightly copy switches it off once no item carries it. It is never deleted, and it comes back in its place if ColdLion adds it.
- **When items in ColdLion still carry such a code,** the value stays until JamieLynn corrects the items or adds the code in ColdLion.
- **A new value waits for ColdLion.** Staff cannot choose it in DesignFlow before JamieLynn has added it, even when Carlos's sheet lists it.
- **How far the copy goes today:** codes, names and on/off are copied at every level. Switching off a value ColdLion does not have covers MG01 to MG03.
- **DesignFlow still decides the place:** which MG02 sits under which MG01, and which MG03 under which MG02.
- **This replaces, for values ColdLion does not have,** the 2026-12-17 answer that an unused value is not switched off. For values ColdLion has on, that answer still stands.
- The one exception is EH001 Tabletop "Plain" ([A used MG value that ColdLion has on is always active](#a-used-mg-value-that-coldlion-has-on-is-always-active--settled-owner-ruling-by-albert-hazan-2026-12-20)).

## Business hierarchy

Product classification is a real business hierarchy:

1. MG01 Product Type
2. MG02 Product Sub-Type
3. MG03 Product Sub-Sub-Type

Beyond MG01 through MG03, a merchandise-group slot can describe another business dimension. Its meaning depends on the Division, as defined below. A code from one dimension must not be treated as a substitute for another.

## Product categories we produce

**Settled — owner ruling by Albert Hazan, 2026-08-19.**

We produce seven product categories today:

1. Wall Art
2. Tabletop Decor
3. Clocks
4. Storage
5. Workspace
6. Floor Coverings
7. Garden

An eighth category, **Stationery**, is in development. Nothing has been sold in
Stationery yet, so Stationery will **not** appear in ColdLion. Its absence from
ColdLion is expected and is not a data gap.

Note: these seven are the same seven as the `mgCategory` groupings below
(`Wall`, `Tabletop`, `Clock`, `Storage`, `Workspace`, `Floor`, `Garden`).
"Workspace" already contains an MG01 Product Type named `S Stationery org`
(stationery organizers). That is a Workspace product type, **not** the new
Stationery category. Do not treat the two as the same thing.

## What each division produces
<!-- kb-decision {"id":"shared-db.mg-division-category","kind":"rule","scope":"mg-division-category","authority":"owner","date":"2026-12-17","status":"settled","source":"docs/business-rules/merchandise-and-product-taxonomy.md#what-each-division-produces","terms":["MG01","merchandise group","ColdLion","Product Type","category","division","code request"],"bindings":["services/product_type.service.js"],"includes":["Division-approved category scope governs which MG01 branches may be used"],"excludes":["Taxonomy row existence as permission","Actions under an out-of-scope branch","Sales to date as the category permission test"],"exception_to":[],"supersedes":[]} -->

**Category scope versus actual sales.** For questions about what each division
sells, distinguish category coverage from sales to date. Stationery is in
development with no sales yet (see [Product categories we produce](#product-categories-we-produce)).
Spruce Generic covers **all eight categories** in non-licensed designs.
The seven categories in production and the eighth in development together
make up that range.

**Settled — owner ruling by Albert Hazan, 2026-08-19.** Three divisions apply
to this system.

| Division | Code | Licensed? | Categories produced |
|---|---|---|---|
| POP | `CW001` | Licensed designs only | Wall Art, Tabletop Decor, Clocks |
| Spruce Licensed | `SP001` | Licensed designs only | Storage, Workspace, Stationery, Floor Coverings, Garden |
| Edge (older text: "Spruce Generic") | `EH001` | Generic (non-licensed) designs only | All eight categories |

**Restated — owner ruling by Albert Hazan, 2026-11-29 8:53 PM EST**, in his words:

> CW001: all licensed wall art, tabletop decor, and clocks. no non-licensed (generic) product.
> SP001: all licensed floor coverings, workspace, stationery, storage and garden products. no non-licensed (generic) product.
> EH001: all non-licensed (generic) product. No licensed product.

Also 2026-11-29: Spruce Licensed is the inverse of POP — it "cannot contain any wall art,
tabletop decor or clocks". The Product Types screen marks a type unavailable in a
division whose categories exclude it. "Canvas growth chart" is not a product type: it is
printed canvas wall art whose artwork is a growth chart (POP). Its exact Core Product Type is
[Printed canvas art](#canvas-growth-charts-are-printed-canvas-art--settled-owner-ruling-by-albert-hazan-2026-12-21) (2026-12-21).

So licensed-versus-generic is decided by the division, and the two licensed
divisions split the categories between them with no overlap: POP takes the
three wall/tabletop/clock categories, Spruce Licensed takes the rest.

### Division names staff see: POP, Spruce or Edge

**Settled — owner ruling by Albert Hazan, 2026-12-23, 2:10 PM EST:**

> "we don't have a division named 'Lic'. It has to be either POP, Spruce, or Edge (or any combination of them)"

- Anything staff read names a division POP, Spruce or Edge. Never "Lic", "POP Lic", "Spruce Lic" or "Spruce non-Lic". Those are DesignFlow's old stored labels.
- POP is `CW001`, Spruce is `SP001` and Edge is `EH001`. The names match ColdLion's own list in [The divisions: four exist, three are ours](erp-orders-and-source-meaning-part-2.md#the-divisions-four-exist-three-are-ours). The pairing with codes is our reading, not Albert's words.
- The letter code stays the division's identity in data. This rule is about the name shown to people.

### Countdown and perpetual calendars

**Settled — owner ruling by Albert Hazan, 2026-12-22, 8:57 PM EST.** The exact words:

> countdown calendars should be POP, tabletop
> perpetual calendars should be Spruce, Desk acc (workspace)

| Calendar | Division | Category | MG01 / MG02 / MG03 for the MDF block kind |
|---|---|---|---|
| Countdown | POP `CW001` | Tabletop | F Block / C1 Calendar / M1 MDF |
| Perpetual | Spruce Licensed `SP001` | Workspace | T Desk acc / C1 Perpetual calendar / M2 MDF |

**How to tell them apart (our reading of the ruling, not Albert's words).** Go by what the
front shows, not by the word in the description. A countdown calendar shows the days left
until a holiday ("days until Christmas"). A perpetual calendar shows the weekday, date and
month. Fifteen holiday items checked on 2026-12-22 are called "perpetual calendar" in ColdLion
but count down (`MTP46DYWP01`, `MTP46PNUT05` and thirteen `MTP78…` items); they are countdown calendars.

Generic (non-licensed) calendars stay in `EH001`, which makes every category.

Source record: [designflow-data-syncing#371](https://github.com/popcre/designflow-data-syncing/issues/371).

Licensed countdown calendars are POP CW001, Tabletop; licensed perpetual calendars are Spruce SP001, Workspace, Desk acc.

Evidence: docs/business-rules/merchandise-and-product-taxonomy.md#countdown-and-perpetual-calendars

<!-- kb-decision {"id":"shared-db.calendar-division-countdown-and-perpetual-calendars","kind":"rule","scope":"calendar-division","authority":"owner","date":"2026-12-22","status":"settled","source":"docs/business-rules/merchandise-and-product-taxonomy.md#countdown-and-perpetual-calendars","terms":["countdown calendar","perpetual calendar","days until Christmas","block calendar","Desk acc","tabletop","workspace"],"bindings":[],"includes":["Licensed countdown calendars are POP CW001, Tabletop; licensed perpetual calendars are Spruce SP001, Workspace, Desk acc."],"excludes":[],"exception_to":[],"supersedes":[]} -->

### A non-licensed division with no Licensor is not a data gap

**Settled — owner ruling by Albert Hazan, 2026-09-06:** "EH001 and EP001 have no
licensed product, correct".

Divisions `EH001` and `EP001` contain no licensed product. Being 100%
unresolved for Licensor and Property is their **expected state**, not a failure,
and blank is the correct final answer for them. Any population being assessed
for a missing Licensor or Property must exclude them.

**Break the population by division before counting it.** A whole-company count
mixes non-licensed divisions into what is supposed to be a licensed-item
measurement. On 2026-09-06 this single mistake turned a real gap of 2,016 items
into a reported 6,350: `EH001` contributed 3,883 rows and `EP001` 451, all of
them correctly blank. The worked example is in
[`unmapped-licensor-population.md`](unmapped-licensor-population.md).

**Resolved — owner ruling by Albert Hazan, 2026-12-17.** The division table above
decides which MG01 branches a division may use. A branch that exists in a division's
taxonomy rows but whose category that division does not produce (for example MG01
`J Object`, category Tabletop, under `SP001`) is **not valid**: never propose, request,
map, or code anything under it. "Division scope of a Product Type" below only records
which rows exist. Before using any code, check the division's categories first.

### Division identity is the letter code, never a number
<!-- kb-decision {"id":"shared-db.mg-division-identity","kind":"rule","scope":"mg-division-identity","authority":"owner","date":"2026-08-19","status":"settled","source":"docs/business-rules/merchandise-and-product-taxonomy.md#division-identity-is-the-letter-code-never-a-number","terms":["ColdLion","division","division code","MG","DesignFlow"],"bindings":[],"includes":["ColdLion letter code as division identity, with EP001 retained as retired"],"excludes":["Legacy numeric division keys as identity","Silent reassignment of historical items"],"exception_to":[],"supersedes":[]} -->

**Settled — owner ruling by Albert Hazan, 2026-08-19.** A division is identified
by its ColdLion letter code — `CW001`, `SP001`, `EH001` (and retired `EP001`) —
and by nothing else. ColdLion itself keys divisions this way, and we follow it.

**Numeric division identifiers are not to be used as identity anywhere new.**
DesignFlow carries its own numeric division ids (`div_code_fk` = 1, 2, ...) and
some existing tables carry a numeric `divisionCode_id_fk`. Those are legacy
internal keys of the older system. They must not be introduced into new tables,
new feeds, or new contracts, and must not be treated as the division's real
identity.

Why this matters: the numeric ids do not survive the trip between systems. The
same division answers to different numbers in different places, and DesignFlow's
numeric division `2` is a mixed historical bucket that does not correspond to any
one current ColdLion division at all. The letter code is the only identifier that
means the same thing on both sides.

Applies to: the `coldlion` landing schema (already compliant — it stores
`division_code text`), every new ColdLion feed table, and any new cross-system
contract. Existing legacy columns are not retired by this ruling; they are simply
not the identity, and nothing new depends on them.

## Who may request an MG code, and the product photo

**Settled — owner rulings by Albert Hazan, 2026-12-15 and 2026-12-23.**

> 2026-12-15, 2:46 PM EST, asked whether licensing staff should be able to open Request MG Code: "no, only Carlos can request an MG Code"

> 2026-12-23, 2:10 PM EST: "when someone sends me a DesignFlow MG code request, i need it accompanied by a photo of the product they need it for."

- Only Carlos requests a new product code. Admins review the request.
- Every request carries a photo of the product the code is for. A request without one is not ready for review.
- **Different rule for Properties:** more people may request a licensor Property, see [Requesting a Property that is off or missing](licensing-master-data.md#requesting-a-property-that-is-off-or-missing). That ruling did not change who requests product codes.
- Changes in ColdLion itself still go through Jamielynn, never through DesignFlow.

## Division changes the meaning
<!-- kb-decision {"id":"shared-db.mg-licensed-slot-scope","kind":"rule","scope":"mg-licensed-slot-scope","authority":"owner","date":"2026-11-16","status":"settled","source":"docs/business-rules/merchandise-and-product-taxonomy.md#division-changes-the-meaning","terms":["ColdLion","MG05","MG06","Licensor","Property","division"],"bindings":[],"includes":["MG05 Licensor and MG06 Property in CW001 and SP001","Same-division parent resolution","Code field as the fact"],"excludes":["Licensor and Property meanings in EH001 or EP001","Cross-division parent links","Display name or royalty code as Licensor evidence"],"exception_to":[],"supersedes":[]} -->

For the owner-directed replacement of licensed MG06 choices with the exact submission Property vocabulary, legacy Item mapping, and new Item selection, see [Submission Property identity and the ColdLion cutover](licensing-master-data.md#submission-property-identity-and-the-coldlion-cutover). That October 11, 2026 ruling does not change the slot meanings below.

`mgTypeCode` has no meaning by itself. Always interpret the pair of Division and `mgTypeCode`.

- In licensed divisions `CW001` and `SP001`, MG05 and MG06 mean Licensor and Property.
- The CW001/SP001 MG05 list is the only Licensor list (owner ruling 6.41, 2026-11-15). `core.licensor` is its nightly copy; there is no hand-maintained licensor list to consult.
- Merchandise groups are division-specific (owner ruling 6.42, 2026-11-16): the same MG slot means different things per division (EH001 MG05 values are art themes such as Abstract and Animal). Only CW001/SP001 MG05 values are Licensors; always filter by division and resolve parents within the same division.
- Nothing sits under MG01 codes N–Z in division `CW001` (owner ruling by Albert Hazan, 2026-11-18). Those MG01 codes are not used in CW001; CW001 items or MG02/MG03 entries under them are wrong and are re-coded or deleted in ColdLion through Jamielynn, never in DesignFlow.
- In Spruce non-licensed division `EH001`, those same slots mean Big Theme and Little Theme.
- In retired book and education division `EP001`, those same slots mean Product Line and Product Type.

A merchandise-group slot carries a code and a separate display name. The code is the fact; the name is a convenience label that may be absent even when the code is present. An item whose Licensor code is filled has a Licensor, regardless of whether the Licensor name is populated. Never test a slot's display name to decide whether the underlying fact is missing, and never report an item as unlicensed on that basis.

`EP001` is a real retired division, not a mistaken spelling of `EH001`. DesignFlow also has older numeric division identifiers. Most historical item headers are in numeric division `2`; that history must not be silently reassigned to a current ColdLion division.

**Read the field this page already names.** The 2026-09-06/07 unmapped-Licensor
analysis was invalidated twice over, and both times the correct field was
already written down here and had simply not been read. The first run read
`royaltyCode` as the Licensor; the second read `merchGroup05Desc`, the display
name, instead of `merchGroup05`, the code. Before measuring a Licensor or
Property population, check which field this rule names, then read that one. See
[`unmapped-licensor-population.md`](unmapped-licensor-population.md).

For general merchandise-group entity resolution, codes are scoped by Division and
merchandise-group type. `FR`, for example, has represented different kinds of object in
different contexts and must never be resolved from the letters alone. **For the newer
MG01–MG03 product hierarchy, JamieLynn confirmed 2026-09-10 that `mgCategory` is an
additional scope:** values may recur across categories, but should be unique within the
applicable division/category branch.

MG10 means Demographic, also called Age Group, in the three current divisions. It is a flat attribute, not a level in the Product Type hierarchy. This library does not yet define the approved Age Group vocabulary; that vocabulary is **Unknown** until confirmed.

## Which older items get missing merchandise codes

**Status:** Settled (Albert Hazan, chat, 2026-12-23)

> "yes"

He was asked: "May we stop trying to fill in merchandise codes on all the older items, and do only the ones still in use?" The recommended choice read: "Yes, do only the 130 or so in use. The rest get codes when they are stocked or ordered again."

- An older active item without a valid MG01, MG02 and MG03 combination gets codes when it is in use: invoiced in 2026, in stock, or on a 2026 order.
- Other older items without a valid combination wait until they are stocked or ordered again. A missing code on one of them is accepted, not a fault.
- This is about **missing** codes only. An older item that has a code belonging to another parent also moves to its proper value, even when it is not in use ([rule](#older-items-on-another-parents-value-move-in-two-waves--settled-owner-ruling-by-albert-hazan-2026-12-31)).
- The codes are still entered in ColdLion, never in DesignFlow.

Older items without valid merchandise codes get them only when in use; the rest wait until stocked or ordered again.

Evidence: docs/business-rules/merchandise-and-product-taxonomy.md

<!-- kb-decision {"id":"shared-db.older-items-missing-mg-codes-which-older-items-get-missing-merchandise-codes","kind":"rule","scope":"older-items-missing-mg-codes","authority":"owner","date":"2026-12-24","status":"settled","source":"docs/business-rules/merchandise-and-product-taxonomy.md#which-older-items-get-missing-merchandise-codes","terms":["older items","missing merchandise codes"],"bindings":[],"includes":["Items invoiced in 2026, in stock or on a 2026 order"],"excludes":["Older items that are not in use"],"exception_to":[],"supersedes":[]} -->

### Older items on another parent's value move in two waves — Settled, owner ruling by Albert Hazan, 2026-12-31

He was asked whether older items that are no longer in use should also move to their proper merchandise-group value in ColdLion (Q249). Exact words: "Yes, move them too, but after the items in use and not in the same spreadsheet. so as not to overwhelm her."

- **Applies to** older items that have a code, but on a value that belongs to a different parent. "In use" is defined above.
- **First wave:** the items in use.
- **Second wave:** the items not in use, afterwards and in a separate spreadsheet. Never put the two waves in one spreadsheet.
- Removing the repeated parent links, and then making the database refuse a second parent, still come after both waves ([repair order](#mg02--mg03-parent-child-tree--settled-owner-ruling-by-albert-hazan-2026-11-19)).

Older items coded on an MG value of another parent move to their proper value in two waves: items in use first, items not in use afterwards in a separate spreadsheet.

Evidence: docs/business-rules/merchandise-and-product-taxonomy.md

<!-- kb-decision {"id":"shared-db.older-items-two-waves-older-items-move-in-two-waves","kind":"incident","scope":"older-items-two-waves","authority":"owner","date":"2026-12-31","status":"settled","source":"docs/business-rules/merchandise-and-product-taxonomy.md#older-items-on-another-parents-value-move-in-two-waves--settled-owner-ruling-by-albert-hazan-2026-12-31","terms":["older items","not in use","repeated parent","second wave","separate spreadsheet"],"bindings":[],"includes":["Older items coded on an MG value of another parent move to their proper value in two waves: items in use first, items not in use afterwards in a separate spreadsheet."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## `mgCategory`

`mgCategory` is a hidden broad grouping of real MG01 Product Types. It is not another MG hierarchy level and does not replace MG01.

**Settled — owner ruling by Albert Hazan, 2026-08-27.** An item's `mgCategory`
is resolved only from its division-qualified MG01 definition. MG02 and MG03 never
affect the category. Items created on or before May 13, 2025 return no category;
items created May 14, 2025 or later may resolve one. This date restriction is
temporary and obsolete only after a separately verified project has reclassified
**every** historical item under the new MG01+MG02+MG03 methodology. Retire it only
through a later governed migration carrying that complete-reclassification
evidence. Partial analysis, proposed workbook values, or elapsed time do not prove
completion. Categories are resolved at read time and are not written onto item rows.

**Settled — owner ruling by Albert Hazan, 2026-09-25 (issue #3024 review).**
Prepack parent items (sets) never get `mgCategory` or MG01–MG04 derived from
their own description; they inherit both from their child items. How to
identify parents (and the children-vs-parents trap) is documented in
[`product-items-and-identifiers.md`](product-items-and-identifiers.md)
§ *Prepack parents*.

| Category | MG01 Product Types |
|---|---|
| Wall | A Stretched/Box; B Framed; C Plaque; D Functional; E Other Wall |
| Tabletop | F Block; G Box; H Photo Frames; J Object; K Other Tabletop |
| Clock | M Clocks |
| Storage | N Soft Storage; P Hard Storage; R Other storage; Q TBD storage |
| Workspace | S Stationery org; T Desk Acc; U Other workspace |
| Floor | V Floor coverings |
| Garden | W Garden |

Seven categories cover **twenty** MG01 Product Types. Category constrains dependent choices such as valid sizes. A Product Type may not belong to two categories unless the business explicitly changes this rule.

### ColdLion merchandise-group detail identity — Settled vendor rule

The settled POP rule above defines how POP resolves an item's `mgCategory`. JamieLynn
confirmed on 2026-09-10 that the same category dimension is also part of ColdLion's
`/merchGroupDetails` record identity. **`mgCategory` must be included.** Rows that share
company, division, merchandise-group type and code but differ by category are separate
ColdLion records; they are not rows for POP to merge or choose between. The business
grain is therefore `(company, division, mgType, mgCategory, mgCode)`.

JamieLynn also explained the business meaning: MG01–MG03 are the new codes and standards
POP had ColdLion implement in early 2025. Some code values intentionally recur across
categories, but they should be unique within the applicable division and category. The
division and `mgCategory`, with the MG01 choice, determine which MG02 and MG03 values are
valid. In plain terms, the same-looking code can mean different things in different
category branches; category is a scope for the hierarchy, not a cosmetic label.

This explains the live shape measured 2026-09-09/10: explicit `active=Y` and `active=N`
requests for `companyCode=EDGEHOME` returned 1,384 rows (1,376 active and 8 inactive),
while the old four-field projection produced only 1,038 combinations. Adding
`mgCategory` produced 1,384 distinct five-field identities. No source payload is stored
in this public repository.

**Still Unknown:** JamieLynn asked for clarification on the exact `mgCode` reuse question,
and said the possible placeholder rows came from a sheet provided to Brian but she does
not believe they are used. That recollection does not establish a current loader rule.
Her note that Uma helped make DesignFlow and ColdLion consistent confirms shared
cross-system standards and reduced redundancy, but does not authorize collapsing any
category-specific ColdLion rows or settle blank-description/placeholder semantics.

**Historical evidence:** an older 2026-07-23 sample found `mgCategory` empty on the
sampled detail rows. That observation is retained as historical and does not override the
current live result.

The category names shown above are migration-authoritative display labels. A governed
rewording ships in a new `shared-db` migration; replay intentionally restores the declared
label instead of preserving an out-of-band database edit. Application logic must continue
to use the stable category code, not the display label.

**Q TBD storage — Settled, owner ruling by Albert Hazan on 2026-08-18.** `Q TBD storage` is a real Product Type and its category is **Storage**. This replaces the earlier statement that a twentieth Product Type existed in every division with an **Unknown** category; that statement was wrong on both counts. `MerchGroup_Rework.xlsx` carries only the other nineteen, so the workbook still needs updating by the business to match the ruling. Until it does, **this recorded ruling is the authority for `Q`, not the workbook.**

### MG02 → MG03 parent-child tree — Settled, owner ruling by Albert Hazan, 2026-11-19
<!-- kb-decision {"id":"shared-db.mg-ancestry","kind":"rule","scope":"mg-ancestry","authority":"owner","date":"2026-12-17","status":"settled","source":"docs/business-rules/merchandise-and-product-taxonomy.md#mg02--mg03-parent-child-tree--settled-owner-ruling-by-albert-hazan-2026-11-19","terms":["MG01","MG02","MG03","MG05","MG06","ColdLion","DesignFlow","parent","tree","duplicate"],"bindings":["services/product_type.service.js"],"includes":["Full division and parent path for MG01 to MG03 and MG05 to MG06","One same-division parent for each child","DesignFlow governs MG01 to MG03 links","ColdLion live read governs MG code values"],"excludes":["Shared identity from repeated codes or names","Reuse across parents based only on matching code and category","ColdLion flat inventory as MG01 to MG03 ancestry"],"exception_to":[],"supersedes":[]} -->
<!-- kb-decision {"id":"shared-db.mg-change-delivery","kind":"delivery","scope":"mg-change-delivery","authority":"owner","date":"2026-12-14","status":"settled","source":"docs/business-rules/merchandise-and-product-taxonomy.md#mg02--mg03-parent-child-tree--settled-owner-ruling-by-albert-hazan-2026-11-19","terms":["ColdLion","MG code","change request","workbook","sheet","item active status"],"bindings":[],"includes":["MG code change sheet goes to the ColdLion operator","ColdLion operator applies MG code and item active status changes"],"excludes":["MG code and item active status changes written in DesignFlow or shared database"],"exception_to":[],"supersedes":[]} -->

- **Strict tree, no shared codes (owner ruling by Albert Hazan, 2026-12-17).** Every MG02 has exactly one MG01 parent and every MG03 exactly one MG02 parent, inside one division; MG06 likewise has exactly one MG05 parent. The same code text or name under two parents, or in two divisions, is two separate codes, never one "shared" code. Always name a code by its full division + parent path.
- **MG03 is a child of one specific MG02**, which is itself a child of one MG01. A code is valid for an item only if it is listed under that item's exact MG01 > MG02. Being active in the same Division and `mgCategory` is not enough.
- **MG03 is not always a material.** Depending on the branch, it can be a material (MDF, Glass), an embellishment (Foil, Glitter), or a finer sub-type (Vintage alarm). Call it the Product Sub-Sub-Type, not "material".
- **Every MG value has only one parent. DesignFlow never creates an MG value; it links a ColdLion value that has none (owner ruling by Albert Hazan, 2026-12-30).** Exact words: "we don't create MG values on our side. we only use what coldlion gives us. the only thing we can do on our side is set an MG value's parent-child relationship once it comes in on the coldlion API and is not linked to any parent". A value is one Division + MG type + `mgCategory` + code.
  - **The actual code is the value; the display name and display code are only labels (owner ruling by Albert Hazan, 2026-12-30).** Exact words: "None under one MG02 is not the same as None under a different MG02. The display name and display code are not what's central to an MG value, it's the 2-digit MG code". So "None" is no exception to the one-parent rule: None under each MG02 is its own value with its own actual code. Never match, merge or share values because their names or display codes are the same.
  - **The same name may exist under different parents, at MG02 and at MG03 (owner ruling by Albert Hazan, 2026-12-31).** Exact words: "it's not just MG02. allow the same MG02 name under another MG01 and same MG03 name under another MG02." Each one is a separate value with its own actual code and one parent. A repeated name under a different parent is never a reason to refuse a new code. This ruling does not cover the same name twice under one parent; that is still checked as a duplicate.
  - **Allowed:** ColdLion sends a value that has no parent in DesignFlow. Link it once, under the MG01 > MG02 it was requested for.
  - **Not allowed: a second parent.** Asked about values that already have one (Q200), Albert answered the same day: "if an mg value is needed we must have coldlion add that missing MG value and on our side we record the parent child relationship so that when the value comes over the coldlion API in it's automatically linked. every MG value can have only 1 parent."
  - **When a value is needed under another MG02,** ColdLion adds a new value for that exact MG01 > MG02, even when a value with the same name already exists under a different parent. Example: Storage Nonwoven is under Cube-Collapsible, so nonwoven toy chests need a new ColdLion value for Chest. Record its parent when it is requested, and link it when it arrives. If no real product needs the value there, request nothing.
  - **Automatic linking is the required behavior, not yet what every request does** (checked 2026-12-30). Until it is, link the arrived value to its recorded parent.
  - **Older values with several parents are existing exceptions, not a precedent** (127 active MG03 values on live on 2026-12-30, mostly from the original list). Twelve active MG02 values have the same fault, under more than one MG01. Order of repair (owner answer to Q219, 2026-12-30): "before you do this you have to reconcile the items that use the 2nd, 3rd, 4th parent relationships. check if a proper MG03 exists under each item's correct MG01+MG02." So move the items first ([in use, then not in use](#older-items-on-another-parents-value-move-in-two-waves--settled-owner-ruling-by-albert-hazan-2026-12-31)), then remove the repeats, then make the database refuse a second parent.
  - This replaces the 2026-11-19 sentence that told readers to link an existing code under another MG02. An AI wrote that sentence; no record of Albert saying it was found.
- **When nothing under the MG02 fits, don't force the nearest existing child.** A value ColdLion does not have goes through the new-code request, for that exact MG01 > MG02. That also applies when the same name exists under another parent.
- **Frame material is not coded on framed prints.** A framed print (MG01 B Framed > MG02 R1 Print) codes the print and any embellishment, not what the frame is made of.
- **We do not make canvas clocks.** A canvas whose description says "with clock" is canvas wall art with a clock in the picture (A Stretched/Box > A2 Canvas), not an MG01 M Clock.
- **ColdLion is the only place MG codes and item active status change.** POP never writes MG codes or item active status in DesignFlow or the shared database. Every MG code change goes to JamieLynn as a sheet, and she makes it in ColdLion; DesignFlow only pulls. (Owner ruling, repeated 2026-11-18; clarified 2026-12-14 below for the parent-child tree.) The nightly copy making an item inactive because ColdLion deleted it is pulling, not a POP change ([rule](product-items-and-identifiers.md#an-item-coldlion-deleted-is-made-inactive-never-deleted--settled-owner-ruling-by-albert-hazan-2026-12-22)).
- **The MG01–MG02–MG03 parent-child tree lives only in DesignFlow, not ColdLion (Settled — owner ruling by Albert Hazan, 2026-12-14).** ColdLion stores flat MG codes without parent-child links. DesignFlow is the sole home of the MG01 → MG02 → MG03 parent-child hierarchy.

**Where the tree lives (implementation evidence).** ColdLion's `/merchGroupDetails` feed has no parent field; each row carries only Division, type, `mgCategory` and code. DesignFlow holds the parent-child tree (MG03 → MG02 → MG01). Some code strings in DesignFlow's copy have differed from ColdLion's (on 2026-11-19, "Emb Greyboard" was `Q5` in the copy and `Q` in ColdLion), so take allowed parent-child relationships from DesignFlow's tree and take the authoritative MG code from ColdLion's live read.

### A used MG value that ColdLion has on is always active — Settled, owner ruling by Albert Hazan, 2026-12-20
<!-- kb-decision {"id":"shared-db.mg-used-values-active","kind":"rule","scope":"mg-used-values-active","authority":"owner","date":"2026-12-20","status":"settled","source":"docs/business-rules/merchandise-and-product-taxonomy.md#a-used-mg-value-that-coldlion-has-on-is-always-active--settled-owner-ruling-by-albert-hazan-2026-12-20","terms":["MG value","merchandise group","active","inactive","switch on","switch off","ColdLion","DesignFlow"],"bindings":[],"includes":["MG values active in ColdLion with at least one DesignFlow item tied to them are active in DesignFlow"],"excludes":["MG values inactive or absent in ColdLion","Switching a value off in DesignFlow to remove it"],"exception_to":[],"supersedes":[]} -->

Albert's exact words, 2026-12-20 8:44 PM EST:

> "document this so i never have to say it again: if a Merchgroup (MG) value exists and is turned on in coldlion, and we have items tied to it, it is always active in our system."

- **On in ColdLion and used by at least one item: active in DesignFlow.** Nobody asks Albert again. The nightly copy switches it on.
- **Off in ColdLion: off in DesignFlow,** even when items use it (owner ruling 2026-12-17).
- **On in ColdLion but used by no item:** this rule says nothing. An unused value is not switched off for being unused (owner ruling 2026-12-17).
- **Not in ColdLion at all:** off in DesignFlow ([rule](#designflow-never-contradicts-coldlion-on-mg-values--settled-owner-ruling-by-albert-hazan-2026-12-21)).
- **To get rid of a value, change ColdLion, not DesignFlow.** Albert, same day, about two values with the same meaning: "we don't decide that. Coldlion is authoritative for MG values and in 99.9% of cases if we want to get rid of a value, we have to have jamielynn do it in Coldlion." The items move to the value that stays, then JamieLynn removes the other in ColdLion.

**Settled by Albert, 2026-12-21 2:57 PM EST ("yes to all three"):**
- **Inactive items count** as "items tied to it".
- **The rule wins over an earlier switch-off after an answer from Carlos.** EH001 "Plain", "Handpaint" and "PU" under Framed > Stretched in Floating are on again. CW001 "PU" there stays off because no item uses it.
- **An older value with several parents can be on under one and off under another.** (Every MG value now has only one parent; see [the tree rule](#mg02--mg03-parent-child-tree--settled-owner-ruling-by-albert-hazan-2026-11-19).) The switched-off place comes on too when items use it there. All 17 such values were switched on that day, even where ColdLion has a second active value with the same name. JamieLynn merges those in ColdLion; they are not hidden in DesignFlow.
- **One exception:** EH001 Tabletop "Plain" (MG02 A1) stays off in DesignFlow while its 7 items move to other values in ColdLion. JamieLynn then switches it off there.

### Division scope of a Product Type

**Settled — verified against the live taxonomy on 2026-08-18.** The nineteen workbook Product Types each exist once in each of the three current divisions `CW001`, `EH001` and `SP001`. `Q TBD storage` exists in `CW001` only.

These rows existing does **not** make them valid: a division may use only the MG01 branches whose category it produces (see "What each division produces"; owner ruling 2026-12-17).

Therefore an MG01 code alone never identifies a Product Type. **Division is always required** to resolve one, and a Product Type is not guaranteed to be offered in every division.

### Known trap: capitalisation

The live Product Type descriptions do not match the workbook's capitalisation — the live taxonomy reads `Other tabletop`, `Soft storage` and `Desk acc` where the workbook reads `Other Tabletop`, `Soft Storage` and `Desk Acc`. Any comparison between the two must ignore case and surrounding spaces. Treating them as different names has already caused one near-miss.

### Historical: retired Product Type rows

**Historical.** The Product Type list has been rebuilt at least once, and the pre-rebuild rows still exist in an inactive state rather than being deleted. The same letter has meant different things in different eras: a 2019 `A` meant `LEATHER/COWHIDE`, while the live `A` means `Stretched/Box`.

These inactive rows are **not** a live taxonomy conflict. The workbook and the live active set agree. Never cite a retired row as evidence that the current taxonomy disagrees with itself.

## Description classification

Historical item descriptions must be interpreted into separate facts: Product Type, size, Licensor, Property, and artwork wording. Matching starts with the most specific supported combination and falls back carefully. Failure of a full multi-level match is not evidence that MG01 failed.

The categorization method changed after business closed on May 13, 2025. Items created before May 14, 2025 are historical. Items created May 14, 2025 or later are the trusted learning population. Moving that boundary requires written business approval.

**Two different dates — do not confuse them. Settled, verified live on 2026-08-18.** The May 14, 2025 boundary above is the **item** boundary and applies to items only. Separately, the merchandise-group Product Type rows themselves were rebuilt in a single batch that carries a stored creation date of **2025-04-07**, and every Product Type row predating that rebuild is now inactive. Anyone reconciling the taxonomy against stored dates must not expect the May 14 boundary to appear on merchandise-group rows. The two dates answer different questions: one asks which items can be trusted for learning, the other asks when the Product Type list was last rebuilt.

Do not infer current product meaning from historical single-letter ERP values without the approved remediation method.

## Product description per merchandise-group combination ("Core Product Type")

**Settled — owner answers by Albert Hazan, 2026-10-29 (DesignFlow work issue
`popcre/designflow-item-master#150`).**

Every item created on or after **2025-05-01** carries one written product description,
generated **once per MG01+MG02+MG03 combination** from **all** of that combination's item
descriptions (no sampling): it states the physical product the items have in common and
omits Licensor, Property/character, size, and artwork wording. The bar is **≥95% correct
per item overall, and each combination must also pass on its own**; a combination that
cannot reach the bar is not published — its items stay **blank** and go to a review list.
A wrong description is worse than none.

- A person may override the description on an item; a machine never overwrites a human
  correction.
- The screen label is **"Core Product Type"**, the only term to use for it
  ([standard terms](standard-terms.md)) — distinct from MG01, which this topic also
  calls Product Type (§ Business hierarchy). The code name is `product_description`.
- Items created before 2025-05-01 receive their combination's *published* description
  later, under the same verification; their wording is not used to regenerate anything.
- A combination of one or two items is published only if every item in it passes.
- Where it shows: on each item's detail screen and as a column (with filter) in the Item
  Library, beside MG01 "Product Type", never replacing it. A blank shows as needing review.
  A person's override always wins over the generated name, until that person (or another
  staff member) reverts it to automatic.

**Settled — later owner rulings by Albert Hazan:**

- 2026-11-09 10:03 PM EST: hold every name until the whole set passes the bar (met
  2026-11-11; names written in sandbox 2026-11-11 and production 2026-11-12).
- 2026-11-09 11:16 PM EST: the 95% bar counts only items whose own description states the
  material and product needed to name them; the rest get no name and stay for review.
- 2026-11-12 2:14 PM EST: "it should be done at the time an item is created going forward
  for all new items created" — every new item is named at creation, not by a later batch.
  Until that is built, a new item gets a name only when its combination already has a
  published one.

The 2025-05-01 boundary above is the product-description population boundary. It is a
different date and purpose from the May 14, 2025 item-learning boundary in this topic.

### Canvas growth charts are "Printed canvas art" — Settled, owner ruling by Albert Hazan, 2026-12-21
<!-- kb-decision {"id":"shared-db.canvas-growth-chart-core-product-type","kind":"rule","scope":"canvas-growth-chart-core-product-type","authority":"owner","date":"2026-12-21","status":"settled","source":"docs/business-rules/merchandise-and-product-taxonomy.md#canvas-growth-charts-are-printed-canvas-art--settled-owner-ruling-by-albert-hazan-2026-12-21","terms":["Core Product Type","growth chart","canvas","Printed canvas art","artwork"],"bindings":[],"includes":["Canvas growth charts have the Core Product Type Printed canvas art"],"excludes":["Growth chart as a Core Product Type for canvas","Treating Printed canvas art as incomplete because the artwork is a growth chart"],"exception_to":[],"supersedes":[]} -->

Albert's exact words, about 5:16 PM EST:

> "canvas growth charts are "Printed canvas art". Growth Chart only describes the artwork printed on the canvas"

- "Printed canvas art" is the complete, correct Core Product Type for a canvas growth chart, even when the item's spec page says "Printed canvas growth chart".
- "Growth chart" belongs in the description of the artwork, never in the Core Product Type.
- The ruling covers canvas only. It does not say what a growth chart on another material is.

Source record: [shared-db#7926](https://github.com/popcre/shared-db/issues/7926).

### Short internal names are not customs names — Settled, owner ruling by Albert Hazan, 2026-12-25

Albert was asked whether short names made by ScaleDown could fill the blank customs search phrases on live items. His exact words:

> "no. scaledown's shortened name works for us internally, but is not customs-friendly. "glass shadowbox" is how we refer to a framed piece of art in shadowbox (as opposed to flat) frame. but for customs purposes it is "framed wall art with lithographic print"."

- ScaleDown's short names do not bulk-fill the customs search phrases on live items. The later answer below does not authorize that fill either.
- Some internal names are still enough for customs: see [when a Customs name is needed](#internal-customs-and-licensor-core-product-type--settled-owner-ruling-by-albert-hazan-2026-12-25).
- This overrides the 2026-11-27 and 2026-12-10 lines below only where they treat one Core Product Type wording as enough for customs. Everything else in them stands.
- "Framed wall art with lithographic print" is his example for a glass shadowbox. It does not prove how every glass shadowbox is printed.

### Internal, Customs and Licensor Core Product Type — Settled, owner ruling by Albert Hazan, 2026-12-25

Albert raised the idea in the same message:

> "maybe we should have an Internal Core Product Type (like this, a Customs Core Product Type (like "framed wall art with lithographic print"), and a Licensor Core Product Type where necessary (it wouldn't be necessary here because wall art is explicitly in the contract but for a Trinket Tray we'd need to call it 'Jewelry Storage' in licensor submissions and royalty reports)."

He then adopted it, about 9:01 AM EST, as answer A to question 134:

> "Q134: A. but know that sometimes a customs name is not needed. what we internally call a "nonwoven storage cube" is (probably) enough for our HTS ai classification to make it's determination. what we call "molded shadowbox" is definitely not usable for customs purposes."

Answer A, as he was shown it: "Yes. Each item keeps one real product type, with a Customs name and, only where a contract needs it, a Licensor name linked to it. Sourcing approves Customs names. The licensor names also go into submissions and royalty reports. You see a short plan before anything is built, and it covers the app's automatic short names."

| Name | Used for | When it is blank |
|---|---|---|
| **Internal Core Product Type** | The item's one real product type, today's Core Product Type. Internal grouping, reporting and merchandise groups. Example: glass shadowbox. | Follows today's Core Product Type rules |
| **Customs Core Product Type** | Customs purposes, where the internal name is not usable. Approved by Sourcing. Example: framed wall art with lithographic print. | Either **not needed** or **needed but missing**; the two must be told apart |
| **Licensor Core Product Type** | Item Descriptions, licensor submissions and royalty reports, only where a contract needs it. Example: a Trinket Tray called "Jewelry Storage". | Normal: the internal name is used |

**The "POP internal product name" is the Core Product Type, not a separate field (Settled, Albert Hazan, December 25, 2026, about 2:45 PM EST, answer to question 160):** "i guess you're right, Core Product Type is POP's internal name for it". No sixth name field is added.

#### The Core Product Type includes the embellishment — Settled, owner ruling by Albert Hazan, 2026-12-25

Albert's words, about 3:42 PM EST, answering question 159:

> "we need to change the strategy and this needs to be documented. since we're separating customs product type from core product type, we need to include embellishment in the (pop internal) Core Product Type. so for example "Framed Flush Mount MDF W High Gloss One Piece Group Image Map Background 6x36"" (BRG631P1P01)"" needs to be "Flush mount framed MDF wall art Hi Gloss", not "Flush mount framed MDF wall art". The Customs Product Type would be "framed MDF wall art" - because those are the details that are relevant for customs purposes."

| Name | His example for item BRG631P1P01 |
|---|---|
| Core Product Type (internal) | Flush mount framed MDF wall art Hi Gloss |
| Customs Core Product Type | framed MDF wall art |

- The embellishment is part of the internal Core Product Type name. This replaces the 2026-11-27 line that kept finishes and embellishments out of it.
- The Customs name keeps only the details that matter for customs. In his example both the embellishment and "flush mount" drop out.
- His example shows the wording he wants. It does not change who approves: Sourcing approves Customs names, and the named approvers approve Core Product Types.
- **Not settled yet:** how existing approved plain types without an embellishment are adjusted. A separate session works on this.
- **Embellished Core Product Types inherit the plain Customs Core Product Type by default — Settled, owner ruling by Albert Hazan, 2026-12-28 (Q19):** `"Inherit the plain type's Customs Core Product Type by default — decorative finishes rarely change tariff classification, avoiding repeat reviews while keeping manual overrides for exceptions like LED."` Embellished Core Product Types inherit their plain Core Product Type's Customs Core Product Type by default until Sourcing manually overrides exceptions (such as LED lighting) that affect tariff classification.
- **Which embellishments split a Core Product Type — Settled, owner ruling by Albert Hazan, 2026-12-26 (6:28 PM EST, answer to Q6):** `"option A."` Only standard coded Product Sub-Sub-Type (MG03) embellishments split into their own Core Product Type (each mapping to one exact MG01 › MG02 › MG03 path). Secondary or rare un-coded finishes do not create separate Core Product Types; they go in the Description Builder's optional extra embellishment / free-form detail field.

**When a Customs name is needed:** only where the internal name is not usable for customs.

- **Not needed:** the internal name is enough for the HTS AI classification. Albert's example is "nonwoven storage cube", which he said is "(probably)" enough.
- **Needed:** "molded shadowbox" is "definitely not usable for customs purposes". Until Sourcing approves a Customs name, it is missing, and the internal name does not stand in for it.
- **Needed:** "faux book" (Settled, Albert Hazan, December 25, 2026, about 11:09 AM EST): "\"mdf faux books\" is an internal Core Product Type. definitely not for customs. \"faux book\" means it's book-shaped, but it's certainly not a book. it is a storage box." This settles what the product is. It does not approve a finished Customs name; Sourcing still does that.

The Licensor name uses the existing per-Licensor exceptions in [Licensor-compatible product description](#licensor-compatible-product-description-for-licensed-products--settled-owner-ruling-by-albert-hazan-2026-12-10), now also in submissions and royalty reports.

**Building it, who decides, and one shared list (Settled, Albert Hazan, December 25, 2026, about 10:24 AM EST, answer to question 142):**

> "Q142: A. and there should be a way to map it to an existing Customs Product Type. And during HTS classification, if there is trouble classifying or the HTS system as questions to ask, the user gets to choose a customs product type or create a new one."

Answer A, as he was shown it: "Yes, build it. Sourcing decides when a Customs name is needed and approves it. This also approves the live database changes in this plan, including clearing the automatic short names. Each is first rehearsed on the sandbox and checked by a second AI."

- **Who decides:** Sourcing decides, once per Core Product Type, whether a Customs name is needed, and approves the name.
- **One list, reused:** Customs names form a list. Several Core Product Types can map to the same Customs Product Type.
- **Checked facts only:** every fact in a Customs name comes from the tech pack or signed spec sheet, the factory in writing, or POP staff who examined the real sample. AI may suggest, never approve.
- **During HTS classification:** when the system has trouble or has questions, the user can choose a Customs Product Type from the list or create a new one there. Since December 26, 2026 this means only the users named in the next rule.
- **Automatic short names stop** for new items and quote lines. Those already stored are no longer used and are cleared. Names typed by staff stay.

**Who may see and edit Customs Product Types (Settled, Albert Hazan, December 26, 2026, 7:23 PM EST):**

> "Customs Product Types is only visible/editable by admins and production/sourcing users."

- **Allowed:** admins, Production and Sourcing.
- **Everyone else** (Design, Sales, Licensing, factories) does not see the list, an item's Customs name, or the Customs name in an HTS lookup, and cannot choose or create one.
- This narrows "the user gets to choose" in question 142 to these users.

**Settled — owner ruling by Albert Hazan, 2026-12-28 (Q20):** `"Keep Sourcing and administrators as the only approvers"`. Production stays limited to viewing and editing draft Customs Core Product Types (choosing, creating, renaming, and retiring), while only Sourcing and administrators decide whether a name is needed and approve it.

**One list, separate customs and licensor fields, and who fills in each (Settled, Albert Hazan, December 30, 2026, 12:28 PM EST, answer to question 98):** asked "Should one list hold the special product wording for both licensors and customs, and who fills it in?", his exact words:

> "one list, but different fields for customs and for licensor. licensor filled in by licensing or design team members and admins. customs filled in by production team members and admins."

- **One list:** the Core Product Type list. Each Core Product Type has its own Customs field and its own Licensor field. The wording in one never stands in for the other.
- **Licensor field, what changes:** any licensing or design team member, and admins, may now fill it in. Before, it was the licensing team and named people only.
- **Customs field, unchanged:** Production and admins fill it in. Read with the two rulings above, which this answer did not withdraw: Sourcing keeps its access, and only Sourcing and admins approve. Design and Licensing still do not see customs names.
- **Nobody loses access:** Carlos, Marcel and Maria keep the licensor access they were given on December 10, 2026.

**Assumption, not Albert's words:** a Customs Product Type created during a classification awaits Sourcing's approval, and no other item can use it until then. These rules do not say whether it may count for that one classification meanwhile, so that result is shown as provisional.

**Proposed, advice from Claude and Codex, not an owner ruling:** a Customs name is never chosen to reach a duty rate, and one Customs name serves a whole Core Product Type only when it is true of every item of that type.

Source record: [designflow-item-master#564](https://github.com/popcre/designflow-item-master/issues/564).

## Assembled item descriptions (designers pick parts)

Work issue: popcre/designflow-item-master#194. Built and running on the sandbox (switched off in production until the approval pass); these are the business rules it follows.

**Settled — Albert Hazan, 2026-12-10 (licensor-compatible product descriptions for licensed products):**

### Licensor-compatible product description for licensed products — Settled, owner ruling by Albert Hazan, 2026-12-10

- **Business reason:** POP's licensor agreements license POP only for specific product types. Some products are ambiguous, so for licensor purposes POP must name them with contract-compliant wording that may differ from how POP describes the product internally (Core Product Type) or how U.S. Customs describes it for HTS classification.
- **Scope:** Applies to **licensed products only**. Non-licensed products continue using the Core Product Type wording directly in the Item Description.
- **Mapping and builder rule:** Each Core Product Type maps to a licensor-compatible product description for licensed products. The designer and/or Carlos chooses the actual Core Product Type (the real internal and customs product description), and the product description builder uses the mapped licensor-compatible product description in the Item Description.
- **Per-licensor, many-to-one mapping (Settled, 2026-12-10):** The mapping is **per licensor** — each `(Core Product Type, Licensor)` pair maps to that licensor's contract-compliant product description. Multiple Core Product Types may map to the **same** licensor-compatible product description.
- **Mapping list and maintainers (Settled, 2026-12-10):** **Carlos**, **the licensing team**, **Marcel**, and **Maria** (in addition to admins) can all view and maintain the Core Product Type → licensor-compatible product description mapping list. This section identifies its maintainers but gives no storage location for the mapping list. Since December 30, 2026, any design team member may also maintain it: [one list, separate fields](#internal-customs-and-licensor-core-product-type--settled-owner-ruling-by-albert-hazan-2026-12-25).
- **Contract-specific product lists:** Confidential contract-specific product lists stay in approved private repositories and never enter this public library. This instruction concerns the contract lists. It does not say where the description mapping is stored.
- **Unmapped licensed types are explicitly licensed (Settled, 2026-12-11):** Most licensed Core Product Types should **not** have a mapping — that is expected and desirable because it means POP is explicitly licensed for that item under the contract and does not need to substitute a closest contract-worded product type. Mappings are **per-licensor exception overrides** added only for ambiguous products requiring contract-compliant wording. When no mapping exists for a licensed `(Core Product Type, Licensor)` pair, the product description builder uses the actual Core Product Type wording directly with **no error, no block, and no warning**, and an unmapped pair is never flagged as a defect.

#### What this changes

- Clarifies the 2026-11-09..12 and 2026-11-27 assembled-description rules below: the actual Core Product Type continues to govern internal grouping/reporting, MG01–MG03 resolution, and U.S. Customs (HTS) classification, while on **licensed products** the Item Description's product-type slot uses the mapped contract-compliant licensor-compatible wording when an exception override exists, and otherwise uses the actual Core Product Type wording directly.
- Connects this taxonomy to [`licensing-master-data.md`](licensing-master-data.md) (licensor contract compliance) and [`tariff-and-hts-classification.md`](tariff-and-hts-classification.md) (HTS classification continues reading the actual Core Product Type, never the licensor-facing wording).

**Settled — owner ruling by Albert Hazan, 2026-12-26 (6:00 PM EST):**
- **Second free-form detail field in the Description Builder:** in addition to the free-form artwork field, the Description Builder includes a second optional free-form field placed directly after the embellishment dropdown to capture a second embellishment or rare product detail that does not need a dropdown value. Albert's exact words:
  > "i think we need a 2nd free-form field (in addition to the one for describing the artwork) right after embellishment dropdown in order to capture a detail that may not be in the dropdowns (a 2nd embellishment or some other rare detail that doesn't need a dropdown value)"
- This supersedes the 2026-11-26 pick-list-only restriction that cleared typed free text from the extra embellishment slot.
- **Dynamic character budget for free-form fields (Settled, owner ruling by Albert Hazan, 2026-12-26, 6:28 PM EST):** `"the free-form fields have to be limited with the full description character limit in mind. if a designer chooses a primary embellishment then they have less rooom for the free-form one."` Both free-form fields (extra detail and artwork description) share the remaining space inside the 100-character Item Description limit and shrink dynamically as the Core Product Type (including any primary embellishment), optional embellishment dropdown, Licensor/Property, and Size consume characters.
- **Settled character ceilings (owner ruling by Albert Hazan, 2026-12-26, 6:50 PM EST — rejecting 50-char artwork cap after 1,500-item / 1,167-clean-item study):** `"50 characters for Artwork description is way overkill. and our past data doesn't support it"` → `"Looks good."` Ceilings inside the 100-character Item Description limit: **Core Product Type ≤ 45 chars** (target ≤ 36 for licensed divisions), **Extra Detail ≤ 22 pure chars** (prints as `"with <text>"` when alone or `"and <text>"` beside a printed main embellishment), **Artwork Description ≤ 35 chars max with a 15-character protected floor** (uniform 35 default; 30 licensed / 40 generic split optional later).

**Settled later (Albert, 2026-11-25 to 2026-11-27):**
- Every item-creation path uses the builder, including the PDF item-sheet upload (2026-11-26); the signed-sheet exemption was withdrawn.
- In a description the product type is one unbroken span and the artwork is one unbroken span; a type is never pieced together from two places (2026-11-25).
- Core product types serve two purposes: internal grouping and reporting, and customs (HTS) lookup. ~~Finishes and embellishments stay out of the type name (2026-11-27).~~ Replaced on 2026-12-25: [the Core Product Type includes the embellishment](#the-core-product-type-includes-the-embellishment--settled-owner-ruling-by-albert-hazan-2026-12-25).
- No core product type exists without a material. When the description leaves it out, the item's tech pack is read; if that does not state it either, the item is held, never given a material-less type (2026-11-27).

**Settled (Albert, 2026-11-09 to 2026-11-12):**

- The Item Description is built from parts, not typed: core product type (material included; for licensed products, substituted with the mapped licensor-compatible product description per the 2026-12-10 ruling above), embellishment if any, licensor, property, a free-text description of the artwork, and the size.
- Order, licensed divisions `CW001` and `SP001` (2026-11-10 11:28 AM EST): "Product type ( + embellishment if applicable) - Licensor - Property - Description of artwork - Dimensions". Example: `Canvas with Foil Disney Cars McQueen on racetrack 12x16"`.
- Non-licensed division `EH001` (2026-11-10 1:01 PM EST): "we don't put MG05 and MG06 into the item description on non-licensed items". MG05/MG06 are still chosen and stored.
- Designers find the core product type by meaning, "even if they didn't remember the exact wording". A missing type is requested; "they have to request it from someone who approves it". Approvers: "i (albert, admin), carlos (project manager), or jessica (project manager)". While a request is pending, the item cannot be created: "half-filled item is kept as a draft".
- The system sets MG01, MG02 and MG03 from the chosen product type and embellishment; designers do not pick them. "one product type should only sit under one MG01+MG02"; many product types may share one MG01+MG02. Material is part of the product type.
- The embellishment choices "follow its parent-child relationship with MG01 and MG02" (MG03 children of the type's MG02). Carlos spot-checks the system-built list per product type; that spot-check is the acceptance. An optional free-text extra embellishment goes into the name only and is never reviewed.
- Size: "the exact size typed, with depth"; the system picks MG04.
- Licensor and property wording: our own display name and short form, kept by Marcel for licensed divisions (Carlos for non-licensed). A licensor is left out of the name when it is obvious, has only one or two properties, or shares the property's name. Viacom is shown as "Paramount" everywhere. Star Wars is a licensor; WB/HP and DC are properties, not licensors. Property groups never print in the name (2026-11-12).
- ColdLion stays authoritative for every MG code; none of this writes merchandise groups.

**Proposed (planner, awaiting Albert):** depth is printed only when greater than zero; when the parts exceed 100 characters the designer shortens the artwork text (never cut automatically); existing item descriptions are not rewritten.

## Authority boundary

This taxonomy governs product and merchandise meaning only. Licensing names, ownership, Characters, Style Guides, Assets, Franchises, and Property Active/Inactive status follow [`licensing-master-data.md`](licensing-master-data.md).

## Implementation and evidence

The full schema history, code mappings, workbook evidence, and historical-remediation procedure remain in [`../merch-group-taxonomy-architecture.md`](../merch-group-taxonomy-architecture.md) and [`../item-description-mg-classification-process.md`](../item-description-mg-classification-process.md).

Before proposing any MG code change to ColdLion (Jamielynn workbook, Carlos code request, switching a code on or off, re-coding items), load the `coldlion-mg-changes` skill. It reads the lessons log of past MG mistakes and findings (private: `popcre/designflow-data-syncing` `docs/coldlion-mg-lessons.md`) and runs a live ColdLion duplicate and already-done check on every row. The log is evidence; the rules above win.
