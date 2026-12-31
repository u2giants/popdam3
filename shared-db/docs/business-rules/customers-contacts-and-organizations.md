---
summary: Business rules for Customer, Potential Customer, Factory/Vendor, Licensor, Contact and email-domain identities, customer lifecycle, ColdLion list meaning.
kind: living
status: current
read-when: changing customer, contact or email-domain linking and identity rules
---

# Customers, contacts, and organizations

**Status:** Proposed

## Business identities

POP does not use one generic Company category. The kind of relationship matters:

- A **Customer** is an organization POP may sell to or has sold to.
- A **Potential Customer** is deliberately being tracked but has not yet done business with POP.
- An **Active Customer** is a Customer the CRM records as currently worth selling to and working. ERP invoicing history supports that judgement but does not make it; see "What the ColdLion customer list is and is not" below.
- A **Factory/Vendor** supplies products or services and is not a Customer merely because it is a company.
- A **Licensor** owns or controls licensed intellectual property and is not a Customer merely because it is a company.
- An **ingested email domain** is evidence that an email was received. It is not a business relationship.
- A **Contact** is a person. The person's relationship to a Customer, Factory, Licensor, or department must be recorded separately from the person's identity.
- A **Department** exists only as part of an organization. It is not an independent company.

## Customer lifecycle

A Potential Customer and the Active Customer it later becomes are the same business identity. Activation adds authoritative ERP/PLM evidence to the existing Customer; it must not create a duplicate Customer and repoint every relationship.

An ingested email domain has no promotion path into Customer Master Data. Email workers and triage screens must never create, source-reference, or silently promote a Customer from domain noise.

An ingested email domain is linked to an **existing** Customer when its domain equals that Customer's domain or is a subdomain of it, and exactly one Customer matches (Albert Hazan, 2026-10-27: "they need to be linked", issue #4936). The link never changes the domain's triage status and never creates a Customer.

Customer status has two separate meanings that must not be conflated:

- **Business relationship:** potential or active, based on whether POP has done business with the Customer.
- **CRM workflow:** the sales team's current classification or follow-up state.

Changing a CRM workflow label does not establish that POP has done business with the Customer.

## Contacts and departments
<!-- kb-decision {"id":"shared-db.buyer-eligibility","kind":"rule","scope":"buyer-eligibility","authority":"owner","date":"2026-12-17","status":"settled","source":"docs/business-rules/customers-contacts-and-organizations.md#contacts-and-departments","terms":["buyer","Excel","export","import","department mapping","contact"],"bindings":["src/features/crm/buyerEligibility.ts","src/features/crm/buyerExcel.ts"],"includes":["Company relationships currently labeled Active Customer or Potential Customer","Eligibility rechecked before import","Department belongs to the qualifying company"],"excludes":["Other, missing or unknown company status","Unlinked contacts","Legacy Buyer type, title, department or domain as proof","Cross-company department mapping"],"exception_to":[],"supersedes":[]} -->

**Buyer eligibility — Settled by Albert Hazan, 2026-12-17.** Who belongs in a buyer workflow? A contact qualifies only through a relationship with a company currently labeled Active Customer or Potential Customer. Evaluate each company relationship separately. A department, job title or email domain cannot establish eligibility. Exclude missing, unknown and other statuses. Apply the same rule to exports and recheck before imports. A buyer mapping must stay within the qualifying company.

A Contact may participate in more than one organizational relationship. Department, role/type, and scope describe a particular Contact-to-organization relationship, not the person globally.

Customer-facing contact views include Contacts linked to Active or Potential Customers. A Contact linked only to a reviewed non-customer or to no Customer belongs in triage, not in customer-contact counts.

Changing a Contact's Customer must clear or reselect any Department that does not belong to the newly selected Customer.

## ERP vs CRM customer scope

**Status:** Settled (Albert Hazan, chat, 2026-12-17)

> "Coldlion is our ERP (transactional system). They will only have customers we've actually done business with (received POs from, Invoiced). CRM is a relationship system. It will have the customers from the ERP that we still do business with, as well as customers we're pitching and hope to do business with."

Plain restatement:

- **ColdLion (ERP, transactional system):** includes only customers POP has actually done business with (received POs from or invoiced), plus the operational ship-to and historical records detailed below. Prospects POP has not transacted with will not appear in ColdLion.
- **CRM (relationship system):** includes ERP customers POP still does business with, plus customers POP is pitching and hopes to do business with. Having CRM customers with no ColdLion record is expected, and having historical or inactive ColdLion accounts outside the active CRM list is also expected.

## Switching a Potential Customer on or off

**Status:** Settled (Albert Hazan, chat, 2026-12-20)

> "is a salesperson or sales assistant allowed to reactivate a potential customer/prospect in CRM? if not give them the ability so you can leave it off until we have genuine interest."

- A Potential Customer stays off, and out of every app's customer picker, until there is genuine interest.
- Salespeople and sales assistants can switch it on or off in CRM. No administrator is needed.
- The switch applies only to Potential Customers. It never makes one an Active Customer and never changes an Active Customer or a company marked as not a customer.
- DesignFlow uses the shared customer list, so a Potential Customer that is on can go on an RFQ (Albert Hazan, 2026-12-20: "DesignFlow should use the shared customer list, so prospects can go on RFQs").

## Who may add and change customers and contacts in CRM

**Settled by Albert Hazan, 2026-12-24 (Questions for Albert, Q70):** "Admins, sales, and sales assistants"

- People with the administrator, sales or sales assistant role may add and change
  customers and contacts in POP CRM.
- Everyone else with CRM access, licensing included, may see them but not add or
  change them.
- Switching a Potential Customer on or off follows the section above, which names
  the same people.

**Updated by Albert Hazan, 2026-12-28 (Questions for Albert, Q14):** "Allow Sales Assistants to merge, and mark contacts defunct in POP CRM"

- Administrators, sales, and sales assistants may merge duplicate contacts and
  mark or unmark contacts defunct in POP CRM.
- Archiving (deleting) a contact stays limited to administrators and sales only.
- Archiving a customer keeps its own limits.

**Updated by Albert Hazan, 2026-12-28 (Questions for Albert, Q167):** "sales
assistants should be able to" Create or change a department; Create programs,
archive them or change their stage

- Administrators, sales, sales assistants and licensing may create or change a
  department, create a program, archive it, and change its stage in POP CRM.
- Everyone needs CRM access as well as the role.
- Deleting a department and renaming a division stay with administrators (next
  section).
- He was also shown removing a contact from CRM lists and removing or merging
  customers, and did not name them. Sales assistants may not do those.
- Changing anything else on a program was not part of the question. It keeps its
  own limits.

## Who may use Data Admin and the admin settings in CRM

**Settled by Albert Hazan, 2026-11-18:** "Yes, admins only"

- The whole Data Admin page in POP CRM is for administrators. That includes
  deleting departments and renaming divisions.
- The not-customer email rules and the AI model settings are for administrators
  too. Others with CRM access may see the AI model settings.
- Adding or editing a department on other CRM screens is not part of this ruling.

## Who gets CRM access automatically

**Settled by Albert Hazan, 2026-12-24 (Questions for Albert, Q69):** he chose "A":
only popcre.com addresses get CRM automatically.

- An administrator may let in anyone else by hand.
- An invitation to another POP application, such as PopDAM, is not permission to
  use CRM. It does not change that person's access to the other application.
- **One approved exception (Albert Hazan, 2026-12-25, Q84, "A"):** the AI's own
  test login, used to check changes on the live CRM, keeps its CRM access. It is
  the only one. Any other test login outside popcre.com needs its own approval.

## Named customers stated by the owner

**Status:** Settled (Albert Hazan, chat, 2026-12-22)

> "Homegoods, Urban Outfitters, and Dollar Tree are potential customers."

> "99 Cents Only is bankrupt."

- Homegoods, Urban Outfitters and Dollar Tree were set as Potential Customers in the CRM the same evening.

**Unknown (open question, 2026-12-22):** Albert Hazan also asked what Yankee Toy Box and UPD are, as customers that are neither active nor potential. No answer is recorded. Do not infer a status for either.

## Sister stores: combined or separate

**Status:** Settled (Albert Hazan, chat, 2026-12-20)

> "Homesense Canada should be separate from TJX. Shoppers World Forman Mills should be combined"

- Shoppers World and Forman Mills are one customer, Forman Mills. Customer rates are kept in the shared customer list, not here.
- HomeSense Canada is separate from TJX. It belongs to TJX Canada, which also covers Winners (his earlier customer-list decisions, `docs/coldlion-customer-dedupe-review.md`).
- Homegoods is its own customer, separate from TJX (Albert Hazan, 2026-12-25, Questions for Albert Q138: "A", which linked every PopDAM file in a Homegoods folder to Homegoods). The spellings "Homegoods" and "Home Goods" mean Homegoods. TJ Maxx and Marshalls stay under TJX.
- Every app, including the DesignFlow RFQ customer list, follows this.

## What the ColdLion customer list is and is not

**Status:** Settled (Albert Hazan, 2026-08-25)

ColdLion's customer table is an **accounting and shipping master, not a list of
POP's customers**. Three kinds of records in it are not CRM customers:

1. **Ship-to records.** Anything POP ships from its warehouse — including to a
   Licensor — must exist in ColdLion as a customer before a pick ticket can be
   issued. Those records exist to move a carton, not because the party buys
   from POP.
2. **Defunct history.** The list reaches back to the company's founding in 2006.
   Roughly 99% of those customers are dead today: out of business, or buyers of
   a line POP has discontinued (for example books).
3. **Too small to matter.** Some customers are current and genuinely active in
   ColdLion yet too small to be worth CRM attention.

Therefore presence in ColdLion is **not** evidence that a company belongs in the
CRM, is a customer, or is active. Absence from ColdLion is not evidence that a
company is not a customer.

## Linking CRM customers to ColdLion

**Status:** Settled (Albert Hazan, 2026-08-25)

The link runs **one way: from the CRM outward**. When a company appears in the
CRM, link it to its corresponding ColdLion customer record. Never walk the
ColdLion list and pull its entries into the CRM.

The two systems legitimately disagree, and neither disagreement is an error to
be repaired:

- A CRM **Active Customer may have no ColdLion record** — POP has the order but
  has not invoiced it yet.
- A CRM **Potential Customer may have a ColdLion record** — POP sold them in the
  past and no longer does business with them (for example At Home). Past
  invoices do not make a company currently active.

A ColdLion match therefore enriches a CRM customer (ERP identity, history,
shipping and billing detail). It never sets, promotes, or demotes the CRM
classification, and a missing match never blocks or downgrades one. A single CRM
customer may match more than one ColdLion customer code.

## The For Customer field on an item

**Status: Settled.** Authority: Albert Hazan, 2026-12-23 and 2026-12-24 (chat).

Albert, 2026-12-23: "'For Customer' has to be populated from the Customer Table we get from Coldlion + the customer table in CRM and Dflow. it cannot be free text"

- Staff choose For Customer on an item from the shared customer list, which combines ColdLion, CRM and DesignFlow customers. Nobody types a name.
- It holds at most 32 characters. Albert, 2026-12-24: "255 characters is a bit egregious. make it 32." A longer name is refused when the item is saved.

The item field For Customer is chosen from the shared customer list, which combines ColdLion, CRM and DesignFlow customers. It is never free text. It holds at most 32 characters.

Evidence: docs/business-rules/customers-contacts-and-organizations.md#the-for-customer-field-on-an-item

<!-- kb-decision {"id":"shared-db.for-customer-field-for-customer-on-an-item","kind":"incident","scope":"for-customer-field","authority":"owner","date":"2026-12-24","status":"settled","source":"docs/business-rules/customers-contacts-and-organizations.md#the-for-customer-field-on-an-item","terms":["For Customer","customer on an item","customer name length"],"bindings":[],"includes":["The item field For Customer is chosen from the shared customer list, which combines ColdLion, CRM and DesignFlow customers. It is never free text. It holds at most 32 characters."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## Ikonick orders are an owner exception

**Status: Settled.** Authority: Albert Hazan, 2026-09-29.

Ikonick (IKONICK) had a weird arrangement with POP. **If the customer on an order is Ikonick,
either ignore the awkward rows or squeeze them to fit our system and method. Ikonick POs do not
have to make sense.** Do not spend effort reconciling their production-order shapes to normal
rules, and do not treat their outliers as a companywide data rule.

## Factory status and sign-in lockout

**Settled by Albert Hazan, 2026-12-20:** "the live item and tracking services can read factory status." The live item service and the sample-tracking service may read a Factory's status and its factory contacts' status so that a deactivated Factory is locked out of sign-in and access. This grants read of status only. It does not grant read of factory prices or any other factory data; those follow their own rules (see [Who may see factory prices](rfq-pricing.md#who-may-see-factory-prices)).

## Factories never see each other

**Settled by Albert Hazan, 2026-12-20 (chat):** "no factory should ever see what another factory is doing."

- A factory login may see only its own activity and what POP shares with it. It
  must never see another factory's notes, quotes, prices, names, files, history
  or samples.
- It must not be able to work them out either: no count, id, error message,
  list of email recipients or export may reveal that another factory exists on
  the same RFQ, item, sample or order.
- Two people who work for the same factory are one factory and see the same
  records.
- POP staff are not affected. They see every factory's records, with the factory
  named, within their own limits (see [Who may see factory prices](rfq-pricing.md#who-may-see-factory-prices)).
- Factory notes on RFQ cells are stored separately for each factory (Albert
  Hazan, 2026-12-20: "yes, store noted separately"). An older note whose author
  cannot be proven is shown to POP staff only and is never deleted for that reason.

## What a factory may see and change on its own item

**Settled by Albert Hazan, 2026-12-24 (chat):** he chose "A" when asked which
POP-only details a factory may see and change on an item assigned to it.

- **May not see or change:** POP's selling price, retail price, price levels A to
  D and royalty code. He was offered an exception to keep the retail price
  visible for tickets and packaging and did not add it.
- **May see but not change:** the HTS number, whether the item is active, and the
  licensing statuses.
- **May not change:** the salesperson. Whether a factory may see that name was
  not asked.
- **May still change:** descriptions, dimensions, cartons, materials, pictures
  and its own comments.
- POP staff access does not change.
- This covers the item itself. A factory still sees the RFQ quote it owns (see
  [Who may see factory prices](rfq-pricing.md#who-may-see-factory-prices)).

## Source authority

- The CRM's own customer classification is authoritative for whether a company
  is a customer of interest and whether it is active or potential. That
  judgement is made by people, not derived from another system.
- ERP/PLM evidence is authoritative for invoicing and order history, and
  supports but does not decide CRM classification.
- CRM and PM may create or curate Potential Customers.
- Email ingestion is authoritative only for the fact that a message/domain was observed.
- Factories/Vendors and Licensors retain their own identities and must not be inserted into Customer lists as a shortcut.

`core.factory` is specifically for merchandise vendors that make products. Freight providers, government bodies, banks, couriers, real-estate firms, and other service providers are not Factories merely because an ERP endpoint once returned them together.

The rule that ingested email domains never promote into Customer Master Data is Settled; linking a domain to an existing matching Customer is Settled by Albert Hazan on 2026-10-27. The ERP vs CRM customer scope section above ("ERP vs CRM customer scope") is Settled by Albert Hazan on 2026-12-17, and the ColdLion sections above ("What the ColdLion customer list is and is not", "Linking CRM customers to ColdLion") are Settled by Albert Hazan on 2026-08-25. Except for the settled buyer eligibility rule, the broader organization and contact model above is a consolidated proposal until Albert confirms it as the companywide model.

## Implementation and evidence

Detailed identity architecture and migration evidence remain in [`../shared-database-vision.md`](../shared-database-vision.md). Application files may explain their own screens and data contracts but do not own a different definition of Customer, Contact, Factory, Licensor, Department, or ingested domain.
