---
summary: "POP standard terms (owner, 2026-12-21): the exact word for each set business term, its meaning, words not to use, and the rule that settles it."
kind: living
status: current
read-when: naming a POP business term such as Core Product Type in any reply, issue, document, screen or brief, or checking which word is the standard one
---

# Standard terms

**Status:** Settled

## Use only the standard term

<!-- kb-decision {"id":"shared-db.standard-terms-only","kind":"rule","scope":"standard-terms-only","authority":"owner","date":"2026-12-21","status":"settled","source":"docs/business-rules/standard-terms.md#use-only-the-standard-term","terms":["standard term","terminology","wording","synonym","Core Product Type","label"],"bindings":[],"includes":["Replies, issue comments, documents and briefs to other sessions use the exact standard term"],"excludes":["Synonyms or shortened forms of a term POP has already set","Exact quotations, code names and another company's own name for a thing"],"exception_to":[],"supersedes":[]} -->

**Settled, owner ruling by Albert Hazan, 2026-12-21.** His exact words:

> "it's incredibly difficult to work with you when you keep changing the wording for something that we've already set a term for."

He asked that every session "only refer to it as that. and all other terms for which we have set a standard."

- Once POP has set a term, use exactly that term every time. A synonym is wrong even when the reader could guess it.
- Quotations, code and field names, and another company's own name for a thing stay as they are. Give the standard term beside them.
- This page lists terms. The linked section owns each rule. If the two disagree, the linked section wins and this page is corrected.
- A term missing here is not settled by this page. Look for it in the linked topics. Do not invent one.

## Products and descriptions

| Standard term | Meaning | Do not use | Settled in |
|---|---|---|---|
| **Core Product Type** | What the physical product is, material and embellishment included, without Licensor, Property, size or artwork. | "label", "name", "naming", "wording", "published type"; "Product Type", which is MG01 | [Core Product Type](merchandise-and-product-taxonomy.md#product-description-per-merchandise-group-combination-core-product-type) |
| **Internal Core Product Type** | The Core Product Type, when it must be told apart from the Customs or Licensor one. | None set | [Three names](merchandise-and-product-taxonomy.md#internal-customs-and-licensor-core-product-type--settled-owner-ruling-by-albert-hazan-2026-12-25) |
| **Customs Core Product Type** | The customs-relevant product name used for customs where the internal name is not usable (such as without non-customs embellishments), approved by Sourcing. | The internal name, where a Customs name is needed | [Three names](merchandise-and-product-taxonomy.md#internal-customs-and-licensor-core-product-type--settled-owner-ruling-by-albert-hazan-2026-12-25) |
| **Licensor Core Product Type** | The name used where a licensor contract needs different wording. In an Item Description it is the Licensor-compatible product description. | "licensor wording" | [Three names](merchandise-and-product-taxonomy.md#internal-customs-and-licensor-core-product-type--settled-owner-ruling-by-albert-hazan-2026-12-25) |
| **Printed canvas art** | The Core Product Type of a canvas growth chart. | "growth chart" as a Core Product Type: it describes only the artwork | [Canvas growth charts](merchandise-and-product-taxonomy.md#canvas-growth-charts-are-printed-canvas-art--settled-owner-ruling-by-albert-hazan-2026-12-21) |
| **Item Description** | The item's full description, built from parts: product type, any embellishment, Licensor and Property on licensed items, artwork and size. | "Core Product Type", which is only one of its parts | [Assembled item descriptions](merchandise-and-product-taxonomy.md#assembled-item-descriptions-designers-pick-parts) |
| **Licensor-compatible product description** | The contract-compliant product wording used in a licensed item's Item Description when one is mapped for that Core Product Type and Licensor. | "licensor wording"; "Core Product Type", which stays the real product | [Licensor-compatible product description](merchandise-and-product-taxonomy.md#licensor-compatible-product-description-for-licensed-products--settled-owner-ruling-by-albert-hazan-2026-12-10) |
| **Product Type** | MG01, the top level of the product hierarchy. | "Core Product Type"; "product category" | [Business hierarchy](merchandise-and-product-taxonomy.md#business-hierarchy) |
| **Product Sub-Type** | MG02, the level under one Product Type. | "Product Type" | [Business hierarchy](merchandise-and-product-taxonomy.md#business-hierarchy) |
| **Product Sub-Sub-Type** | MG03, the level under one Product Sub-Type. | "material": it can also be an embellishment or a finer sub-type | [MG02 → MG03 parent-child tree](merchandise-and-product-taxonomy.md#mg02--mg03-parent-child-tree--settled-owner-ruling-by-albert-hazan-2026-11-19) |
| **Product category** | One of the broad groups POP produces, such as Wall Art or Storage, that Product Types belong to. | "Product Type"; an MG level | [Product categories we produce](merchandise-and-product-taxonomy.md#product-categories-we-produce) |
| **Division code** | The ColdLion letter code that identifies a division: `CW001`, `SP001`, `EH001`, and the retired `EP001`. | DesignFlow's numeric division ids | [Division identity](merchandise-and-product-taxonomy.md#division-identity-is-the-letter-code-never-a-number) |
| **Big Theme** and **Little Theme** | MG05 and MG06 in division `EH001`. | "Licensor" and "Property", which are MG05 and MG06 only in `CW001` and `SP001` | [Division changes the meaning](merchandise-and-product-taxonomy.md#division-changes-the-meaning) |
| **Prepack** | A manifest of the Items packed in one carton. | "Item" | [Prepacks and assortments](product-items-and-identifiers.md#prepacks-and-assortments) |
| **Non-inventory item** | An Item Master row that is not held and counted as stock, such as a fee, a consumed material or a placeholder. | "product" | [Non-inventory items](product-items-and-identifiers.md#non-inventory-items) |

## Licensing and approvals

| Standard term | Meaning | Do not use | Settled in |
|---|---|---|---|
| **Licensor** | A company on ColdLion's MG05 list for `CW001` and `SP001`. | "Property": DC and Harry Potter are Properties, not Licensors | [Division changes the meaning](merchandise-and-product-taxonomy.md#division-changes-the-meaning) · [Authority](licensing-master-data.md#authority) |
| **Property** | A licensed title owned by one Licensor, under the exact name in that Licensor's submission system where one is captured. | "Licensor"; a creative or art-library spelling | [Scraped submission Properties are canonical](licensing-master-data.md#scraped-submission-properties-are-canonical) · [Relationships](licensing-master-data.md#relationships) |
| **Paramount** | The name shown for the one Licensor that ColdLion records as `VM`, "Viacom Multi". | "Viacom" as the shown name; "Viacom" or "Nickelodeon" as a separate Licensor | [Assembled item descriptions](merchandise-and-product-taxonomy.md#assembled-item-descriptions-designers-pick-parts) · [Licensor naming aliases](licensing-master-data.md#licensor-naming-aliases) |
| **BA#** | The approval or submission number a Licensor gives one of our styles (Brand Assurance number). | "Disney Ref", "Project Number", "Component #" or "Submission #" as POP's term: each is one Licensor's own name for it | [BA#](product-development-workflow.md#licensor-approval--submission-number-ba) |
| **Approval** | A yes from whoever holds the decision, for example the Licensor's approval. | "sign-off" | [Starting production before licensor approval](product-development-workflow.md#starting-production-before-licensor-approval) |

## Orders and shipping terms

| Standard term | Meaning | Do not use | Settled in |
|---|---|---|---|
| **Sales order** | The customer's order to POP. The customer calls the same thing its customer PO. | "production PO" | [Where POP's responsibility ends](shipping-terms-and-delivery-responsibility.md#where-pops-responsibility-ends-by-sales-order-term) |
| **Customer PO number** | The customer's own purchase-order number, which links a production order to its sales order. | "sales-order number", which is ColdLion's number and never the link | [How a new order enters the system](erp-orders-and-source-meaning-part-1.md#how-a-new-order-enters-the-system-orderlist-intake) |
| **Production PO** | The order POP issues to a factory, with its own shipping terms. | "sales order", "customer PO" | [Where POP's responsibility ends](shipping-terms-and-delivery-responsibility.md#where-pops-responsibility-ends-by-sales-order-term) |
| **Case Pack** | On an assortment, the total pieces in the whole physical carton, the same for every component. | The piece count of one design in the carton | [How a new order enters the system](erp-orders-and-source-meaning-part-1.md#how-a-new-order-enters-the-system-orderlist-intake) |
| **Contractual samples** | Extra pieces of a customer's item made for the Licensor. | "`COS`", a production PO ending that also covers DAVID samples | [Samples and production indicators](erp-orders-and-source-meaning-part-1.md#samples-and-production-indicators) |
| **DAVID samples** | Extra pieces of a customer's item made for POP's internal purposes. | "`COS`"; "contractual samples" | [Samples and production indicators](erp-orders-and-source-meaning-part-1.md#samples-and-production-indicators) |
| **FOB China** | Sales-order term: POP's responsibility ends at the customer's freight forwarder's facility in China. | "FOB" alone when the production PO's FOB term could be meant | [Where POP's responsibility ends](shipping-terms-and-delivery-responsibility.md#where-pops-responsibility-ends-by-sales-order-term) |
| **POE NJ** and **POE L.A.** | Sales-order terms: POP clears customs, pays duty, and has the goods ready for pickup at that US port. | "DDP" | [Where POP's responsibility ends](shipping-terms-and-delivery-responsibility.md#where-pops-responsibility-ends-by-sales-order-term) |
| **Warehouse** | Sales-order term: as POE, plus trucking to POP's own L.A. or NJ warehouse for pickup there. | "DDP", which goes to the customer's warehouse. "LDP" means this term: write Warehouse | [Warehouse term: L.A. or NJ](shipping-terms-and-delivery-responsibility.md#warehouse-term-la-or-nj) |
| **DDP** | On a sales order, POP also trucks to the customer's warehouse. On a production PO, the factory pays freight, customs and duty to the US port. | "POE", "mDDP"; "DDP" without saying which order it is on | [POE vs DDP](erp-orders-and-source-meaning-part-1.md#how-a-new-order-enters-the-system-orderlist-intake) · [Production-PO terms](shipping-terms-and-delivery-responsibility.md#production-po-factory-terms) |
| **Delivery date** (to the customer) | The day of the event that the sales-order term sets: handover in China (FOB China, mDDP); container cleared, invoices paid and D.O. issued (POE); available for pickup at POP's domestic warehouse (Warehouse). | "ship date", "sailing date", "arrival date" | [What counts as the delivery date](shipping-terms-and-delivery-responsibility.md#what-counts-as-the-delivery-date-by-sales-order-term) |
| **Delivery Order (D.O.)** | The document the carriers issue for a POE order. The delivery is not complete without it. | "delivery receipt", "POD" | [What counts as the delivery date](shipping-terms-and-delivery-responsibility.md#what-counts-as-the-delivery-date-by-sales-order-term) |
| **mDDP** | Sales-order term: the customer arranges and pays freight, and POP clears US customs and pays duty. | "DDP" | [mDDP](shipping-terms-and-delivery-responsibility.md#mddp-sales-order-term-rarely-if-ever-used-now) |

## Samples

All are settled in [Core identities](samples-inventory-and-shipping.md#core-identities).
**Sample Vendor** in Master Data means the factory, and Albert Hazan chooses it
([The factory for a sample](product-development-workflow.md#the-factory-for-a-sample)).

| Standard term | Meaning | Do not use |
|---|---|---|
| **Sample** | One physical piece, which keeps its identity wherever it moves. | A quantity of pieces with no separate identities |
| **Group of Samples** | A set of Samples assembled for one business action. | "Box" |
| **Box** | A physical shipping container holding Samples. | "Group of Samples", "Shipment" |
| **Inventory** (of samples) | Physical custody at a specific location. | A request, offer, planned route or listing |
| **Flow** | Why the Sample is moving, and what each party is expected to do. | "Path" |
| **Path** | The planned ordered route. | "Flow"; the actual custody history |
| **Shipment** | The record of an actual send: sender, recipient, carrier, tracking number, time and contents. | "Box" |
| **Check-in** | The confirmation of physical receipt that adds a Sample to a location's Inventory. | Carrier-reported delivery |

## RFQ and customs

| Standard term | Meaning | Do not use | Settled in |
|---|---|---|---|
| **Sourcing personnel** | The POP staff responsible for all product costs. | "buyers": POP Creations does not have buyers | [Deductions and cost bases](rfq-pricing.md#deductions-and-cost-bases) |
| **Buyer** | A contact who qualifies through a company labeled Active Customer or Potential Customer. | Any POP employee | [Contacts and departments](customers-contacts-and-organizations.md#contacts-and-departments) |
| **Festive article** | A Heading 9505 product whose actual artwork explicitly invokes the holiday. | "spooky", "fall", "harvest" or seasonal art treated as festive | [Festive articles](tariff-and-hts-classification.md#festive-articles-heading-9505-require-visual-artwork-review) |

## Adding or changing a term

Add a row only for a term that a Settled section, a dated owner ruling or a live screen name already sets. Settle the rule in its own topic first, then link it here. If sources use two words for one thing, leave it out until Albert or the topic's named authority picks one.
