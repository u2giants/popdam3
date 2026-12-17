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
customer receipt, also checks the relevant OPS links below.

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
| Dim Code and pack variants | [Dim Codes, pack variants, and possible EDI multipliers](erp-orders-and-source-meaning-part-2.md#dim-codes-pack-variants-and-possible-edi-multipliers) |
| CRM customer link | [Linking CRM customers to ColdLion](customers-contacts-and-organizations.md#linking-crm-customers-to-coldlion) |
| Contract royalty rate, minimum guarantee amount, CMF, sell-off or contract dates | [Licensing contract terms (royalty, FOB, CMF, term, channels)](licensing-master-data.md#licensing-contract-terms-royalty-fob-cmf-term-channels) |
| Royalty formula or RFQ royalty calculation | [Royalty rules](rfq-pricing.md#royalty-rules) |
| Disney vs Marvel or Star Wars licensor identity, minimum guarantee tracking | [Disney, Marvel, and Lucasfilm / Star Wars are three separate Licensors](licensing-master-data.md#disney-marvel-and-lucasfilm--star-wars-are-three-separate-licensors) |
| Physical sample approval, who approves samples, QC approval | [Roles](samples-inventory-and-shipping.md#roles) |
| Full lifecycle approvals (unknowns) | [Unknowns to collect](product-development-workflow.md#unknowns-to-collect) |
| Ship date vs promise date (open design question) | [Open question (not a rule)](shipping-terms-and-delivery-responsibility.md#open-question-not-a-rule) |
| Unmapped licensor count, live feed exclusions | [The authoritative chain — from the live ColdLion feed](unmapped-licensor-population.md#the-authoritative-chain--from-the-live-coldlion-feed) |
| Prepack head vs member, assortment flags | [Prepack head and prepack member are two different fields](product-items-and-identifiers.md#prepack-head-and-prepack-member-are-two-different-fields) |
| Buyer eligibility or department mapping | [Contacts and departments](customers-contacts-and-organizations.md#contacts-and-departments) |
| Asset tags and source priority | [Authority order](digital-asset-classification-and-tags.md#authority-order) |
| Whose mailboxes are captured | [Whose mail is captured](email-capture-and-program-linkage.md#whose-mail-is-captured) |
| Negative quantities | [Negative quantities are valid business data](erp-orders-and-source-meaning-part-1.md#negative-quantities-are-valid-business-data) |
| Order history quantity fields | [Quantity fields in the order-history feed](erp-orders-and-source-meaning-part-1.md#quantity-fields-in-the-order-history-feed) |
| What each division sells | [What each division produces](merchandise-and-product-taxonomy.md#what-each-division-produces) |
| Due Date vs Ship Date | [Schedule anchors](production-milestones-and-dates.md#schedule-anchors) |
| Buyer margin or buyer target | [Buyer Target and Buyer Margin](rfq-pricing.md#buyer-target-and-buyer-margin) |
| Remote inventory confirmation | [Remote-inventory confirmation](samples-inventory-and-shipping.md#remote-inventory-confirmation) |
| HTS code evidence order | [Authority and reasoning order](tariff-and-hts-classification.md#authority-and-reasoning-order) |
| Heading 9505, festive articles | [Festive articles (Heading 9505) require visual artwork review](tariff-and-hts-classification.md#festive-articles-heading-9505-require-visual-artwork-review) |
| QC report location | [OPS-8 QC reports](company-operations-and-systems-of-record.md#ops-8-qc-reports) |
| FOB China delivery responsibility | [Where POP's responsibility ends, by sales-order term](shipping-terms-and-delivery-responsibility.md#where-pops-responsibility-ends-by-sales-order-term) |
| Production stage dependencies | [Stages run concurrently, with hard and soft dependencies](production-milestones-and-dates.md#stages-run-concurrently-with-hard-and-soft-dependencies) |
| Product ideas | [OPS-4 Product ideas](company-operations-and-systems-of-record.md#ops-4-product-ideas) |
| Customer selection | [OPS-5 Customer product selection](company-operations-and-systems-of-record.md#ops-5-customer-product-selection) |
| Costing records | [OPS-6 Costing](company-operations-and-systems-of-record.md#ops-6-costing) |
| Packaging approval | [OPS-7 Licensor approval of packaging](company-operations-and-systems-of-record.md#ops-7-licensor-approval-of-packaging) |
| Submission property lists and reviewed mappings | [Scraped submission Properties are canonical](licensing-master-data.md#scraped-submission-properties-are-canonical) |
| Inventory adjustment or on-hand stock | [The inventory-transaction ledger (`/inventorytransaction`) and on-hand stock (`/inventory`)](erp-orders-and-source-meaning-part-2.md#the-inventory-transaction-ledger-inventorytransaction-and-on-hand-stock-inventory) |
| Licensor refresh frequency | [Refresh cadence and conflict handling](licensing-master-data.md#refresh-cadence-and-conflict-handling) |
| Order line zero | [Sales-order line number of zero](erp-orders-and-source-meaning-part-1.md#sales-order-line-number-of-zero) |
| Prepack parent MG codes | [Prepack parents: how to identify them, and how they get their MG codes](product-items-and-identifiers.md#prepack-parents-how-to-identify-them-and-how-they-get-their-mg-codes) |
| Licensing status rollback (retired restriction, stop before former status) | [Licensing status — backwards moves](product-development-workflow.md#licensing-status--backwards-moves) |
| Delivery, received quantity, full order, proof of delivery, POD, invoice evidence | [OPS-3 How POP learns a customer received goods](company-operations-and-systems-of-record.md#ops-3-how-pop-learns-a-customer-received-goods) |
| Who does an operation (Coldlion as BPO vs POP in-house), or where a product idea, customer selection, costing, packaging approval, QC report or customer receipt is recorded | [OPS-1 Coldlion is the ERP maker and POP's BPO provider](company-operations-and-systems-of-record.md#ops-1-coldlion-is-the-erp-maker-and-pops-bpo-provider) · [OPS-2 Functions POP does itself](company-operations-and-systems-of-record.md#ops-2-functions-pop-does-itself) · [OPS-3 How POP learns a customer received goods](company-operations-and-systems-of-record.md#ops-3-how-pop-learns-a-customer-received-goods) · [OPS-4 Product ideas](company-operations-and-systems-of-record.md#ops-4-product-ideas) · [OPS-5 Customer product selection](company-operations-and-systems-of-record.md#ops-5-customer-product-selection) · [OPS-6 Costing](company-operations-and-systems-of-record.md#ops-6-costing) · [OPS-7 Licensor approval of packaging](company-operations-and-systems-of-record.md#ops-7-licensor-approval-of-packaging) · [OPS-8 QC reports](company-operations-and-systems-of-record.md#ops-8-qc-reports) |
| Customer, potential customer, active customer, buyer eligibility, buyer lists and department mapping (including Excel), contact, department, factory/vendor, Licensor as organization, or ingested email domain | [Business identities](customers-contacts-and-organizations.md#business-identities) · [Customer lifecycle](customers-contacts-and-organizations.md#customer-lifecycle) · [Contacts and departments](customers-contacts-and-organizations.md#contacts-and-departments) · [Source authority](customers-contacts-and-organizations.md#source-authority) |
| Which emails are captured into the system, whose mailboxes are ingested, or how email links to a program | [What email belongs in the system](email-capture-and-program-linkage.md#what-email-belongs-in-the-system) · [Whose mail is captured](email-capture-and-program-linkage.md#whose-mail-is-captured) |
| Licensor identity (including Disney, Marvel, Lucasfilm and Star Wars), Property, Character, Style Guide, Franchise, licensed Asset, source authority, or Active/Inactive licensing status | [Official business objects](licensing-master-data.md#official-business-objects) · [Authority](licensing-master-data.md#authority) · [Creation and status](licensing-master-data.md#creation-and-status) · [Relationships](licensing-master-data.md#relationships) |
| MG01-MG14, `mgCategory`, Product Type, subtype, size, Age Group, merchandise-group code, division meaning, which product categories we produce, or which categories a division (POP / Spruce Licensed / Spruce Generic) sells | [Business hierarchy](merchandise-and-product-taxonomy.md#business-hierarchy) · [Product categories we produce](merchandise-and-product-taxonomy.md#product-categories-we-produce) · [What each division produces](merchandise-and-product-taxonomy.md#what-each-division-produces) · [Division changes the meaning](merchandise-and-product-taxonomy.md#division-changes-the-meaning) · [`mgCategory`](merchandise-and-product-taxonomy.md#mgcategory) |
| Licensor-compatible product description, contract-compliant product wording for licensed items, or Core Product Type → licensor wording mapping | [Licensor-compatible product description for licensed products — Settled, owner ruling by Albert Hazan, 2026-12-10](merchandise-and-product-taxonomy.md#licensor-compatible-product-description-for-licensed-products--settled-owner-ruling-by-albert-hazan-2026-12-10) · [Authority](licensing-master-data.md#authority) |
| Product, Item, SKU, style number, source identifier, reusable design, controlled item description, prepack, or assortment | [Identity](product-items-and-identifiers.md#identity) · [Style numbers](product-items-and-identifiers.md#style-numbers) · [Classification and descriptions](product-items-and-identifiers.md#classification-and-descriptions) · [Prepacks and assortments](product-items-and-identifiers.md#prepacks-and-assortments) |
| Whether an Item Master entry is a real product, a fee or charge code, a raw material or component, a store fixture, or a non-inventory placeholder | [Non-inventory items](product-items-and-identifiers.md#non-inventory-items) · [The item master mixes products with charges, and barely says which is which](erp-orders-and-source-meaning-part-2.md#the-item-master-mixes-products-with-charges-and-barely-says-which-is-which) |
| Counting items by division with a missing Licensor or Property, "unmapped" or "unresolved" item populations, which exclusions to apply before counting, or reconciling two different answers to the same count | [The authoritative chain — from the live ColdLion feed](unmapped-licensor-population.md#the-authoritative-chain--from-the-live-coldlion-feed) · [Three different starting populations, three different questions](unmapped-licensor-population.md#three-different-starting-populations-three-different-questions) · [Method rules this produced](unmapped-licensor-population.md#method-rules-this-produced) |
| Linking a CRM customer to its ColdLion record, or what ColdLion's customer list means | [Linking CRM customers to ColdLion](customers-contacts-and-organizations.md#linking-crm-customers-to-coldlion) · [What the ColdLion customer list is and is not](customers-contacts-and-organizations.md#what-the-coldlion-customer-list-is-and-is-not) |
| ColdLion sales orders and their shipping terms / `warehouseCode` routing codes | [How a new order enters the system (OrderList intake)](erp-orders-and-source-meaning-part-1.md#how-a-new-order-enters-the-system-orderlist-intake) · [Meaning of each ColdLion sales-order line warehouse value](shipping-terms-and-delivery-responsibility.md#meaning-of-each-coldlion-sales-order-line-warehouse-value) · [Where POP's responsibility ends, by sales-order term](shipping-terms-and-delivery-responsibility.md#where-pops-responsibility-ends-by-sales-order-term) |
| Burlington HFC bulk buy sheet, assortment Item Description, master SKU for a bulk order, or a revised buy sheet | [Burlington HFC (bulk) buy sheet: from final sheet to OrderList](erp-orders-and-source-meaning-part-1.md#burlington-hfc-bulk-buy-sheet-from-final-sheet-to-orderlist) |
| How a new order enters the system (OrderList intake: Adam's PDF to JamieLynn's ERP entry to the OrderList row), ColdLion order history, production history, `COS`, contractual samples, DAVID samples, or ERP code meaning | [How a new order enters the system (OrderList intake)](erp-orders-and-source-meaning-part-1.md#how-a-new-order-enters-the-system-orderlist-intake) · [What the ColdLion order-history feed actually is](erp-orders-and-source-meaning-part-1.md#what-the-coldlion-order-history-feed-actually-is) · [Samples and production indicators](erp-orders-and-source-meaning-part-1.md#samples-and-production-indicators) · [Other Settled answers from ColdLion](erp-orders-and-source-meaning-part-1.md#other-settled-answers-from-coldlion) |
| Dim Code, multiple case-pack versions of one style, inner packs, or a suspected EDI quantity multiplier | [Dim Codes, pack variants, and possible EDI multipliers](erp-orders-and-source-meaning-part-2.md#dim-codes-pack-variants-and-possible-edi-multipliers) · [Prepacks and assortments](product-items-and-identifiers.md#prepacks-and-assortments) |
| ColdLion receipts, receipt reversals, invoices, invoice reversals, adjustments, transfers, on-hand stock, net received per production order, vendor on a receipt, or customer PO on an invoice | [The inventory-transaction ledger (`/inventorytransaction`) and on-hand stock (`/inventory`)](erp-orders-and-source-meaning-part-2.md#the-inventory-transaction-ledger-inventorytransaction-and-on-hand-stock-inventory) |
| **How the ColdLion ERP itself works** - the shape of its feeds, what a row means, what it computes, why it duplicates, and any new insight into its behaviour | [ColdLion has two sides, and they mirror each other](erp-orders-and-source-meaning-part-2.md#coldlion-has-two-sides-and-they-mirror-each-other) · [The order-history feed is a report, not a table](erp-orders-and-source-meaning-part-2.md#the-order-history-feed-is-a-report-not-a-table) · [What ColdLion computes, and what it refuses to explain](erp-orders-and-source-meaning-part-2.md#what-coldlion-computes-and-what-it-refuses-to-explain) |
| Shipping terms (FOB China, POE NJ, POE L.A., Warehouse), customer PO vs sales order, production-PO terms vs sales-order terms, where POP's delivery responsibility ends, customer ship/delivery date, or production-tracking promise date | [Where POP's responsibility ends, by sales-order term](shipping-terms-and-delivery-responsibility.md#where-pops-responsibility-ends-by-sales-order-term) · [Production-PO (factory) terms](shipping-terms-and-delivery-responsibility.md#production-po-factory-terms) · [Customer start and cancel dates](shipping-terms-and-delivery-responsibility.md#customer-start-and-cancel-dates) · [Open question (not a rule)](shipping-terms-and-delivery-responsibility.md#open-question-not-a-rule) |
| RFQ cost, sell price, buyer target, buyer margin, royalty calculation, dilution, logistics, or Incoterm | [Deductions and cost bases](rfq-pricing.md#deductions-and-cost-bases) · [Buyer Target and Buyer Margin](rfq-pricing.md#buyer-target-and-buyer-margin) · [Royalty rules](rfq-pricing.md#royalty-rules) · [Pricing scenarios](rfq-pricing.md#pricing-scenarios) |
| Contract royalty rate, FOB royalty, direct-to-consumer or distributor rate, CMF, minimum guarantee, contract start or end date, sell-off, licensed channels or products, or which licensing contract is current | [Licensing contract terms (royalty, FOB, CMF, term, channels)](licensing-master-data.md#licensing-contract-terms-royalty-fob-cmf-term-channels) |
| Marvel talent likeness or the additional likeness royalty | [Talent likeness and royalty](licensing-master-data.md#talent-likeness-and-royalty) · [Royalty rules](rfq-pricing.md#royalty-rules) |
| Whether Disney, Marvel, and Lucasfilm / Star Wars are separate Licensors, Minimum Guarantee tracking, or per-Licensor royalty reporting | [Disney, Marvel, and Lucasfilm / Star Wars are three separate Licensors](licensing-master-data.md#disney-marvel-and-lucasfilm--star-wars-are-three-separate-licensors) |
| What `core.taxonomy_source_ref.source_licensor_id` means, or which Licensor a royalty or report attributes a Character or Property to | [`source_licensor_id` is attribution provenance, never current ownership](licensing-master-data.md#source_licensor_id-is-attribution-provenance-never-current-ownership) |
| CRM Opportunity, sales pursuit, or follow-up that creates product work | [Customer lifecycle](customers-contacts-and-organizations.md#customer-lifecycle) · [Consolidated proposed business model](product-development-workflow.md#consolidated-proposed-business-model) |
| Who may edit the Master Data / Styles grid | [Styles grid editing](master-data-access.md#styles-grid-editing) |
| User administration: who holds which role, app access, or user status; per-app user settings screens; user invitations | [Owner ruling §6.33](../owner-rulings-part-4.md#633-owner-ruling--user-administration-lives-in-designflow-plm-albert-hazan-2026-10-28) |
| Project, offer, SKU, design, submission, sample, revision, approval, purchase order, production stage, or next-action ownership | [Consolidated proposed business model](product-development-workflow.md#consolidated-proposed-business-model) · [Required properties of a workflow rule](product-development-workflow.md#required-properties-of-a-workflow-rule) · [Unknowns to collect](product-development-workflow.md#unknowns-to-collect) |
| BA# / Brand Assurance number, Disney Ref, Project Number, Component #, Submission # or Reference, licensor approval number, who owns it (DesignFlow pushes to ColdLion) | [Licensor approval / submission number (BA#)](product-development-workflow.md#licensor-approval--submission-number-ba) |
| Start production before licensor approval, internal approval, pre-production exception, who decides, late licensor approval, PLM Stages timelines | [Starting production before licensor approval](product-development-workflow.md#starting-production-before-licensor-approval) |
| Licensing status backwards move (retired restriction, stop before former status), status rollback, Resubmitted status, buyer requested changes after approval, or factory cannot mass-produce as approved | [Licensing status — backwards moves](product-development-workflow.md#licensing-status--backwards-moves) |
| Physical sample, inventory, Box, Shipment, custody, Factory visit, remote inventory, QC confirmation, carrier, or tracking number | [Core identities](samples-inventory-and-shipping.md#core-identities) · [Locations](samples-inventory-and-shipping.md#locations) · [Four business flows](samples-inventory-and-shipping.md#four-business-flows) · [Custody and quantity](samples-inventory-and-shipping.md#custody-and-quantity) · [Paths and route changes](samples-inventory-and-shipping.md#paths-and-route-changes) · [Shipping](samples-inventory-and-shipping.md#shipping) · [Remote-inventory confirmation](samples-inventory-and-shipping.md#remote-inventory-confirmation) · [Roles](samples-inventory-and-shipping.md#roles) |
| Stage lists (Design, Licensing, Sampling, Production, Shipping), who maintains them, stage dependencies or concurrency, conditional stages (re-sampling, re-design, linesheet), production milestone, needed date, Ship Date, Due Date, licensing schedule, Purchase-Order date, or per-SKU production date | [Schedule anchors](production-milestones-and-dates.md#schedule-anchors) · [Item-level and order-level dates](production-milestones-and-dates.md#item-level-and-order-level-dates) · [Stage lists and who maintains them](production-milestones-and-dates.md#stage-lists-and-who-maintains-them) · [Stages run concurrently, with hard and soft dependencies](production-milestones-and-dates.md#stages-run-concurrently-with-hard-and-soft-dependencies) · [Conditional stages](production-milestones-and-dates.md#conditional-stages) |
| HTS code, tariff classification, festive articles (Heading 9505), risky-item chat review, customs ruling, duty component, Section 301, reciprocal tariff, or classification confidence | [Authority and reasoning order](tariff-and-hts-classification.md#authority-and-reasoning-order) · [Confidence and questions](tariff-and-hts-classification.md#confidence-and-questions) · [Duty components](tariff-and-hts-classification.md#duty-components) · [Festive articles (Heading 9505) require visual artwork review](tariff-and-hts-classification.md#festive-articles-heading-9505-require-visual-artwork-review) · [Risky items are resolved in chat with the requester](tariff-and-hts-classification.md#risky-items-are-resolved-in-chat-with-the-requester) |
| Asset, source file, original modified date, file movement, PopSG source, or file-derived business metadata | [Source-file date rule](digital-assets-and-file-integrity.md#source-file-date-rule) |
| Asset tags, classification, aliases, tag provenance, folder/filename evidence, manual rejection, or AI tagging | [Authority order](digital-asset-classification-and-tags.md#authority-order) · [Canonicalization and provenance](digital-asset-classification-and-tags.md#canonicalization-and-provenance) · [Safety rules](digital-asset-classification-and-tags.md#safety-rules) · [Search and presentation](digital-asset-classification-and-tags.md#search-and-presentation) |

## Business data locations

| Need | Source and responsible authority | Freshness and access |
|---|---|---|
| Rule or formula | Linked topic and named authority above | Check section status and effective date, including exceptions. |
| Private agreement terms | Signed agreements, private `u2giants/pop_work`, [Licensing contract terms (royalty, FOB, CMF, term, channels)](licensing-master-data.md#licensing-contract-terms-royalty-fob-cmf-term-channels) | Follow its file register and read instructions for the applicable date and scope. |
| Private submission lists | Licensor portals, private `u2giants/licensor-source-data`, [Scraped submission Properties are canonical](licensing-master-data.md#scraped-submission-properties-are-canonical) | Check the relevant submission export date and portal for changes. |
| Current property records | Master Data, live `core.property`, [Scraped submission Properties are canonical](licensing-master-data.md#scraped-submission-properties-are-canonical) | Authorized read-only query, check last sync against source. |
| Current item counts | ColdLion, [The authoritative chain — from the live ColdLion feed](unmapped-licensor-population.md#the-authoritative-chain--from-the-live-coldlion-feed) | Re-read the feed as of the requested date. A past measurement is not a live count. |

Use only authorized private access. Keep rows, rates and credentials out of public records.
Where a custodian or refresh time is undocumented, report it as unknown.

## Reading rule

Search the task column by staff phrase before loading whole files. Select the specific matching link in
each relevant row. Read the topic status and authority, parent caveats and
linked passage up to the next heading of equal or higher rank. Check narrower
exceptions and dependencies across topics. A file status cannot promote a
proposal, open question or retired example. Audits and superseded material
are evidence only. If a phrase misses, try synonyms and topic headings.
