---
summary: Map from each application (Oracle, PopDAM, PopCRM, PIM and DesignFlow) and task to the business-rule topics it should read.
kind: living
status: current
read-when: finding applicable rules for a feature, buyer export, population count, licensing identity or proof of delivery
---

# Business-rules application and task map

Use this map to find the business topics relevant to the work. It deliberately
does not divide ownership by application. The same rule applies wherever the
same business object or process appears.

Any application that follows work across operations, from product idea to
customer receipt, also reads [`company-operations-and-systems-of-record.md`](company-operations-and-systems-of-record.md).

For ordinary requests, start with the decision, including who qualifies, what
is excluded, and what a record proves. The application list is a starting
point. Match the task below even if the app is missing. Follow all relevant
links and check authority at the specific heading. A proposed overview can
contain settled decisions. Use live evidence for individual transactions.
When adding a decision, index the words staff actually use here, and keep
the decision and its authority in one topic.

## Map by application

| Application or service | Start with these topics |
|---|---|
| Oracle / The Oracle / Company Map | [Operations and systems of record](company-operations-and-systems-of-record.md) for process ownership, handoffs and evidence, plus the topics below for the entities in the question |
| PopDAM / Master Data / PopSG | Customers/organizations; Licensing Master Data; merchandise/product taxonomy; product/item identity; ERP and OrderList meaning; digital-asset integrity; digital-asset classification/tags; product workflow when linking assets to products, samples, or orders |
| PopCRM | Customers, contacts, and organization identity; Licensing Master Data when opportunities or approvals reference Licensors or Properties; product-development workflow when CRM opportunities create or follow product work |
| PopPIM / PM | Customers/organizations; Licensing Master Data; merchandise/product taxonomy; product/item identity; product-development workflow; samples/custody; RFQ pricing when acting on pricing decisions; digital assets when linking source artwork |
| DesignFlow frontend | All topics, selected by feature: Item Library uses product identity, taxonomy, and licensing; RFQ uses RFQ pricing; Sample and Production Tracking use product workflow, samples/custody, ERP meaning, and shipping terms (promise dates depend on the sales-order term); asset/style-guide work uses licensing and digital assets |
| DesignFlow backend | The same topic as the route or service it supports. Backend status or permission logic never creates a separate business rule |
| DesignFlow Item Master | Customers and organization identity; Licensing Master Data; Merchandise groups and product taxonomy; Products, Items, SKUs, and identifiers; RFQ pricing for Item Master endpoints that supply pricing inputs; product-development workflow for item lifecycle behavior |
| DesignFlow BFF, Tracking, and Data Syncing | Select by the business object being transported or synchronized. A sync source does not become the owner of the business rule |
| DB Data Admin | Customers and organization identity; Licensing Master Data; Merchandise groups and product taxonomy; ERP meaning when reviewing source-fed data |

## Map by task or business object

| If the work touches... | Read |
|---|---|
| Delivery, received quantity, full order, proof of delivery, POD, invoice evidence | [Operations, OPS-3](company-operations-and-systems-of-record.md#ops-3-how-pop-learns-a-customer-received-goods) |
| Who does an operation (Coldlion as BPO vs POP in-house), or where a product idea, customer selection, costing, packaging approval, QC report or customer receipt is recorded | [`company-operations-and-systems-of-record.md`](company-operations-and-systems-of-record.md) |
| Customer, potential customer, active customer, buyer eligibility, buyer lists and department mapping (including Excel), contact, department, factory/vendor, Licensor as organization, or ingested email domain | [Customer and organization identity](customers-contacts-and-organizations.md), including [Contacts and departments](customers-contacts-and-organizations.md#contacts-and-departments) |
| Which emails are captured into the system, whose mailboxes are ingested, or how email links to a program | [`email-capture-and-program-linkage.md`](email-capture-and-program-linkage.md) |
| Licensor identity (including Disney, Marvel, Lucasfilm and Star Wars), Property, Character, Style Guide, Franchise, licensed Asset, source authority, or Active/Inactive licensing status | [`licensing-master-data.md`](licensing-master-data.md) |
| MG01-MG14, `mgCategory`, Product Type, subtype, size, Age Group, merchandise-group code, division meaning, which product categories we produce, or which categories a division (POP / Spruce Licensed / Spruce Generic) sells | [`merchandise-and-product-taxonomy.md`](merchandise-and-product-taxonomy.md) |
| Licensor-compatible product description, contract-compliant product wording for licensed items, or Core Product Type → licensor wording mapping | [`merchandise-and-product-taxonomy.md`](merchandise-and-product-taxonomy.md) (section *Licensor-compatible product description for licensed products*) and [`licensing-master-data.md`](licensing-master-data.md) |
| Product, Item, SKU, style number, source identifier, reusable design, controlled item description, prepack, or assortment | [`product-items-and-identifiers.md`](product-items-and-identifiers.md) |
| Whether an Item Master entry is a real product, a fee or charge code, a raw material or component, a store fixture, or a non-inventory placeholder | [`product-items-and-identifiers.md`](product-items-and-identifiers.md), section *Non-inventory items*, and [`erp-orders-and-source-meaning.md`](erp-orders-and-source-meaning.md) for how reliable the ERP flag is |
| Counting items by division with a missing Licensor or Property, "unmapped" or "unresolved" item populations, which exclusions to apply before counting, or reconciling two different answers to the same count | [`unmapped-licensor-population.md`](unmapped-licensor-population.md) |
| Linking a CRM customer to its ColdLion record, or what ColdLion's customer list means | [`customers-contacts-and-organizations.md`](customers-contacts-and-organizations.md) |
| ColdLion sales orders and their shipping terms / `warehouseCode` routing codes | [`erp-orders-and-source-meaning.md`](erp-orders-and-source-meaning.md) for the code vocabulary, and [`shipping-terms-and-delivery-responsibility.md`](shipping-terms-and-delivery-responsibility.md) for what each term means for POP |
| Burlington HFC bulk buy sheet, assortment Item Description, master SKU for a bulk order, or a revised buy sheet | [`erp-orders-and-source-meaning.md`](erp-orders-and-source-meaning.md), section *Burlington HFC (bulk) buy sheet* |
| How a new order enters the system (OrderList intake: Adam's PDF to JamieLynn's ERP entry to the OrderList row), ColdLion order history, production history, `COS`, contractual samples, DAVID samples, or ERP code meaning | [`erp-orders-and-source-meaning.md`](erp-orders-and-source-meaning.md) |
| Dim Code, multiple case-pack versions of one style, inner packs, or a suspected EDI quantity multiplier | [`erp-orders-and-source-meaning.md`](erp-orders-and-source-meaning.md), section *Dim Codes, pack variants, and possible EDI multipliers*; [`product-items-and-identifiers.md`](product-items-and-identifiers.md) for item/prepack identity |
| ColdLion receipts, receipt reversals, invoices, invoice reversals, adjustments, transfers, on-hand stock, net received per production order, vendor on a receipt, or customer PO on an invoice | [`erp-orders-and-source-meaning-part-2.md`](erp-orders-and-source-meaning-part-2.md), section *The inventory-transaction ledger* |
| **How the ColdLion ERP itself works** - the shape of its feeds, what a row means, what it computes, why it duplicates, and any new insight into its behaviour | [`erp-orders-and-source-meaning.md`](erp-orders-and-source-meaning.md), section *How ColdLion works* |
| Shipping terms (FOB China, POE NJ, POE L.A., Warehouse), customer PO vs sales order, production-PO terms vs sales-order terms, where POP's delivery responsibility ends, customer ship/delivery date, or production-tracking promise date | [`shipping-terms-and-delivery-responsibility.md`](shipping-terms-and-delivery-responsibility.md) |
| RFQ cost, sell price, buyer target, buyer margin, royalty, dilution, logistics, or Incoterm | [`rfq-pricing.md`](rfq-pricing.md) |
| Marvel talent likeness or the additional likeness royalty | [`licensing-master-data.md`](licensing-master-data.md) and [`rfq-pricing.md`](rfq-pricing.md) |
| Whether Disney, Marvel, and Lucasfilm / Star Wars are separate Licensors, Minimum Guarantee tracking, or per-Licensor royalty reporting | [`licensing-master-data.md`](licensing-master-data.md) |
| What `core.taxonomy_source_ref.source_licensor_id` means, or which Licensor a royalty or report attributes a Character or Property to | [`licensing-master-data.md`](licensing-master-data.md), section *`source_licensor_id` is attribution provenance, never current ownership* |
| CRM Opportunity, sales pursuit, or follow-up that creates product work | [`customers-contacts-and-organizations.md`](customers-contacts-and-organizations.md) and [`product-development-workflow.md`](product-development-workflow.md) |
| Who may edit the Master Data / Styles grid | [`master-data-access.md`](master-data-access.md) |
| User administration: who holds which role, app access, or user status; per-app user settings screens; user invitations | User administration lives in DesignFlow PLM — [`owner-rulings.md`](../owner-rulings.md) §6.33 (2026-10-28). Each app's Settings user card is only a frontend to it |
| Project, offer, SKU, design, submission, sample, revision, approval, purchase order, production stage, or next-action ownership | [`product-development-workflow.md`](product-development-workflow.md) |
| BA# / Brand Assurance number, Disney Ref, Project Number, Component #, Submission # or Reference, licensor approval number, who owns it (DesignFlow pushes to ColdLion) | [`product-development-workflow.md`](product-development-workflow.md), section *Licensor approval / submission number (BA#)* |
| Licensing status backwards move, status rollback, Resubmitted status, buyer requested changes after approval, or factory cannot mass-produce as approved | [`product-development-workflow.md`](product-development-workflow.md), section *Licensing status — backwards moves* |
| Physical sample, inventory, Box, Shipment, custody, Factory visit, remote inventory, QC confirmation, carrier, or tracking number | [`samples-inventory-and-shipping.md`](samples-inventory-and-shipping.md) |
| Stage lists (Design, Licensing, Sampling, Production, Shipping), who maintains them, stage dependencies or concurrency, conditional stages (re-sampling, re-design, linesheet), production milestone, needed date, Ship Date, Due Date, licensing schedule, Purchase-Order date, or per-SKU production date | [`production-milestones-and-dates.md`](production-milestones-and-dates.md) |
| HTS code, tariff classification, festive articles (Heading 9505), risky-item chat review, customs ruling, duty component, Section 301, reciprocal tariff, or classification confidence | [`tariff-and-hts-classification.md`](tariff-and-hts-classification.md) |
| Asset, source file, original modified date, file movement, PopSG source, or file-derived business metadata | [`digital-assets-and-file-integrity.md`](digital-assets-and-file-integrity.md) |
| Asset tags, classification, aliases, tag provenance, folder/filename evidence, manual rejection, or AI tagging | [`digital-asset-classification-and-tags.md`](digital-asset-classification-and-tags.md) |

## Reading rule

Read only the topics the task touches, then follow their links to evidence or
implementation documentation as needed. Do not ingest every topic by default.
When a task crosses topics, read every applicable topic. The application column
is a starting point, not a limit.
