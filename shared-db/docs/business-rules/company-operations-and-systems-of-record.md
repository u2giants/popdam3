---
summary: "Who does what at POP (Coldlion ERP and BPO vs in-house), and where ideas, selections, costing, packaging approval, QC and customer receipt are recorded."
kind: living
status: current
read-when: modelling POP operations from product idea to customer receipt, or deciding who does or records a step
---

# Company operations and where they are recorded

**Status:** Settled

**Authority:** owner statement, Albert Hazan, chat, 2026-12-13. It applies to
every section below unless a section states a later dated authority. Quotation
marks show his exact words; everything else is a plain restatement. A detail
the statement did not give is marked Unknown.

## OPS-1 Coldlion is the ERP maker and POP's BPO provider

Coldlion is one company with two relationships to POP: it makes POP's ERP
software, and it is POP's business process outsourcing (BPO) provider. As BPO
provider, the Coldlion company does this operations work for POP:

- accounting;
- inventory;
- outbound merchandise shipments;
- everything warehouse-related, including merchandise receiving and pick tickets;
- EDI;
- licensing royalty reports.

So "Coldlion did it" can mean a person at Coldlion doing POP's work, not only
the software. Inventory here is merchandise; physical sample custody stays
governed by [`samples-inventory-and-shipping.md`](samples-inventory-and-shipping.md).

## OPS-2 Functions POP does itself

POP handles internally: creative, product costing, product production,
logistics, sales, and licensing (except royalty reports, which are Coldlion's
under OPS-1).

**Unknown:** where POP's internal logistics ends and Coldlion's outbound
merchandise shipments begin.

## OPS-3 How POP learns a customer received goods
<!-- kb-decision {"id":"shared-db.invoice-delivery-evidence","kind":"rule","scope":"invoice-delivery-evidence","authority":"owner","date":"2026-12-13","status":"settled","source":"docs/business-rules/company-operations-and-systems-of-record.md#ops-3-how-pop-learns-a-customer-received-goods","terms":["invoice","POD","delivery","received quantity","full order","ColdLion"],"bindings":[],"includes":["ColdLion invoice implies proof of delivery for its billed goods by the invoice date","Handoff party supplies customer receipt evidence"],"excludes":["Partial invoice as proof of complete delivery","Exact customer receipt date inferred from invoice date","Warehouse receiving as proof of customer receipt"],"exception_to":[],"supersedes":[]} -->

POP learns of receipt "from whoever hands it off to them, could be a trucker,
the ocean carrier, a warehouse, etc. It's then logged in Coldlion ERP." A
Coldlion team member (JamieLynn) logs it in the Coldlion software.

**Settled (Albert, 2026-12-13 10:01 PM EST):** "Coldlion bills customers only
after proof of delivery arrives." A Coldlion customer invoice therefore shows that
proof of delivery had arrived for the goods it bills, dated no later than the
invoice. The invoice quantity is the billed quantity; it is not by itself proof
that the full ordered quantity was received.

**Historical (Albert, 2026-12-13 ~8:13 PM EST, superseded by the settled rule
above):** "when coldlion BPO gets the POD, i think they upload it into coldlion
software." The current Coldlion API (v1.5.1, checked 2026-12-13) exposes no
proof-of-delivery document; `/receiving` lists warehouse receiving (EDI 943),
not customer receipt.

Where POP's delivery responsibility ends is a separate question, set by the
shipping term in
[`shipping-terms-and-delivery-responsibility.md`](shipping-terms-and-delivery-responsibility.md).

**Expected, not yet delivered:** a new Coldlion API endpoint with Receivings,
expected roughly 2-3 weeks from 2026-12-13. Until it delivers data, software
must not infer customer receipt from a shipment or carrier estimate. An invoice
proves proof of delivery arrived (above), not the full received quantity.

### ColdLion billing ownership and billing granularity

**Status: Settled.**
**Authority:** owner statement, Albert Hazan, chat, 2026-12-18 (11:27 AM EST — ownership); JamieLynn (ColdLion), relayed by Albert Hazan, chat, 2026-12-18 (11:47 AM EST — billing granularity). Effective: 2026-12-18.

**Exact business question:** "Does ColdLion bill each order line after that
line's delivery proof, or the whole order at once?"

**Owner's exact words on authority (Albert Hazan, 2026-12-18 11:27 AM EST):**
"i asked Jamielynn your billing question as this is her/coldlion's domain
(document that)"

**Billing-owner answer (JamieLynn, ColdLion, relayed by Albert Hazan,
2026-12-18 11:47 AM EST):** "Per line based on invoiced sales in a month."

- **Settled (owner ruling, Albert Hazan, 2026-12-18 11:27 AM EST):** JamieLynn
  (ColdLion) is the business authority and process owner for ColdLion billing
  rules, including ColdLion billing granularity. Questions about ColdLion
  billing behavior route to JamieLynn rather than POP internal staff or
  inference from ERP records.
- **Settled (JamieLynn, ColdLion, relayed by Albert Hazan, 2026-12-18 11:47 AM
  EST):** ColdLion bills **per order line based on invoiced sales in a month**,
  not the whole order at once. Together with OPS-3 ("Coldlion bills customers
  only after proof of delivery arrives"), a ColdLion customer invoice aligned
  to an order line reflects per-line billing based on invoiced sales in that
  month after proof of delivery arrived for that billed line.

#### What this changes

- **Authority under OPS-1 and OPS-3:** Accounting and invoicing sit with
  ColdLion as POP's BPO provider (OPS-1), and ColdLion bills only after proof
  of delivery arrives (OPS-3). This ruling names **JamieLynn (ColdLion)** as
  the specific business authority for ColdLion billing rules and settles
  billing granularity as **per line based on invoiced sales in a month**.
- **How applications read per-line invoices:** Applications such as The Oracle
  may treat per-line invoice matching as aligned with settled ColdLion billing
  granularity. OPS-3's quantity boundary still applies: an aligned invoice
  shows proof of delivery arrived for the billed line, and the invoice quantity
  is the billed quantity rather than proof that the full ordered quantity was
  received.

## OPS-4 Product ideas

Product ideas are usually first recorded in ClickUp. "Usually" means absence
from ClickUp does not prove an idea did not exist.

## OPS-5 Customer product selection

Sales usually communicates which products a customer selected to a coordinator
or to one of the creative directors.

**Unknown:** the channel (email, Teams chat, or other) and whether any system
records the selection.

## OPS-6 Costing

Costing lives in RFQ, which is part of DesignFlow, POP's product lifecycle
management (PLM) system. POP does not have "buyers"; **Sourcing personnel** are
responsible for all product costs (including duty, freight, licensor royalty,
customer dilution, etc.). Calculation rules are in
[`rfq-pricing.md`](rfq-pricing.md), whose own status is unchanged.

## OPS-7 Licensor approval of packaging

Licensor approval of packaging designs is a Licensing function and is recorded
in DesignFlow. Packaging specs usually do not need approval.

## OPS-8 QC reports

QC reports are not recorded well. The production coordinator (Yuchen) knows the
QC process. A missing QC report is therefore not evidence that no inspection
happened or that goods passed or failed.

**Unknown:** the QC process itself, and where its reports should live.

## OPS-9 Teams channels are not used

Teams channels are not used at POP: "we don't out anything in Teams Channels".
This says nothing about other Teams features, such as direct chats. Where an AI
may message staff is settled in OPS-10.

## OPS-10 AI asks staff only in a shared group chat

**Status:** Settled (Albert Hazan, chat, 2026-12-22)

> "going forward, don't ask anything to carlos directly. only ask in the shared chat that we have together the 3 of us: "Carlos+Claude+Albert". I want to do this with everyone"

- An AI never sends a staff member a private Teams message. It asks only in a Teams group chat that includes that person, Albert Hazan and Albert's Claude.
- Existing groups: **Carlos+Claude+Albert** and **Licensing+Claude+Albert** (Ilona and Laura in Licensing).
- For anyone else, use or create a group named `<Name>+Claude+Albert`.
- **Just ask (Albert Hazan, chat, 2026-12-24):** "you no longer have to ask me permission to ask questions of employees. just ask". An AI asks an employee a question in that group without Albert's OK first.
- **Limit:** this covers questions to POP employees, not people outside POP. A merchandise-group or ColdLion code request, or a file staff will act on, still needs its delivery check before it goes out.
- It covers messages from an AI. Staff may still write to each other privately.
- **Exception, Oracle only (Albert Hazan, chat, 2026-12-24, about 5:07 PM EST):** "ORacle (not the other repos) may ask people questions directly in a one-on-one chat." He was asked whether Oracle's interview bot may ask staff one to one in Teams, or whether this rule covers it too. The bot may. Every other repository and AI chat still uses the shared group.
- The exception does not switch the bot on. The question told him that staff are asked only after Oracle's accuracy work is complete (his December 13, 2026 ruling), whatever he chose.

An AI asks staff only in a shared Teams group chat that includes that person, Albert Hazan and Albert's Claude, never in a private message.

Evidence: docs/business-rules/company-operations-and-systems-of-record.md#OPS-10 AI asks staff only in a shared group chat

<!-- kb-decision {"id":"shared-db.ai-asks-staff-in-shared-group-chat-ai-asks-staff-only-in-a-shared-group-chat","kind":"rule","scope":"ai-asks-staff-in-shared-group-chat","authority":"owner","date":"2026-12-22","status":"settled","source":"docs/business-rules/company-operations-and-systems-of-record.md#ops-10-ai-asks-staff-only-in-a-shared-group-chat","terms":["ask staff","private Teams message","shared group chat","Carlos+Claude+Albert"],"bindings":[],"includes":["Questions from an AI to any staff member go to the group named for that person plus Claude and Albert."],"excludes":["Permission to send a message","Private messages between staff members"],"exception_to":[],"supersedes":[]} -->

## OPS-11 Archived ClickUp tasks

**Status:** Settled (Albert Hazan, chat, 2026-12-24)

> "archived means done, not wrong."

- An archived ClickUp task is finished work. It is not a mistake and it is not deleted. Oracle keeps it as company history and keeps learning from it.
- Only a task deleted in ClickUp is removed from what Oracle learned.
- **Limit:** this decides ClickUp tasks only. It says nothing about ClickUp Docs, email or Teams messages.

An archived ClickUp task is finished work, not wrong or deleted: Oracle keeps it as company history, and only a task deleted in ClickUp is removed from what Oracle learned.

Evidence: docs/business-rules/company-operations-and-systems-of-record.md

<!-- kb-decision {"id":"shared-db.clickup-archived-tasks-archived-clickup-tasks-are-company-history","kind":"rule","scope":"clickup-archived-tasks","authority":"owner","date":"2026-12-24","status":"settled","source":"docs/business-rules/company-operations-and-systems-of-record.md#ops-11-archived-clickup-tasks","terms":["archived ClickUp task","ClickUp archive","company history","deleted task"],"bindings":[],"includes":["ClickUp tasks that are archived"],"excludes":["ClickUp tasks deleted in ClickUp","ClickUp Docs, email and Teams messages"],"exception_to":[],"supersedes":[]} -->

## OPS-12 The private ClickUp space in Oracle's answers

**Status:** Settled (Albert Hazan, chat, 2026-12-24)

> "Q51: B"

Typed in the Claude chat "Oracle clear github issues" at about 1:40 PM EST; recorded on [theoracle issue 2053](https://github.com/u2giants/theoracle/issues/2053). He was asked: "May Oracle's answers to any employee use tasks from the private ClickUp space?" Choice B read: "Company-wide, like email. Answers may use the tasks and their files, but nobody gets access to the private space itself."

- Oracle may use that space's tasks and their files to answer any employee.
- Nobody is shown a task's own text, title or file. An answer says only that the fact came from ClickUp, and the date.
- **Limit:** this decides that space's tasks and their files only. It does not decide ClickUp Docs, or a list, task or file that ClickUp refuses to give Oracle.

Oracle may use the private ClickUp space's tasks and their files in answers to any employee, but nobody is shown the tasks or files themselves.

Evidence: docs/business-rules/company-operations-and-systems-of-record.md

<!-- kb-decision {"id":"shared-db.clickup-private-space-private-clickup-space-in-oracle-s-answers","kind":"incident","scope":"clickup-private-space","authority":"owner","date":"2026-12-24","status":"settled","source":"docs/business-rules/company-operations-and-systems-of-record.md#ops-12-the-private-clickup-space-in-oracles-answers","terms":["private ClickUp space","ClickUp tasks in answers","company-wide like email"],"bindings":[],"includes":["Tasks of the private ClickUp space and the files attached to them"],"excludes":["ClickUp Docs","Lists, tasks or files ClickUp refuses","Access to the private space itself"],"exception_to":[],"supersedes":[]} -->

## OPS-13 Teams files and chat messages in Oracle's answers

**Status:** Settled (Albert Hazan, chat, 2026-12-24)

> "Q65: A"

Typed in the Claude chat "Oracle clear github issues" at about 5:07 PM EST; the work is on [theoracle issue 2080](https://github.com/u2giants/theoracle/issues/2080). He was asked: "May Oracle use a file that was shared only in a Teams chat to answer any employee, and may employees read that file's text?" Choice A read: "Like email. Oracle may use Teams files and Teams chat messages in answers to anyone, but nobody can read their text or see the file names."

- Oracle may use Teams files and Teams chat messages to answer any employee.
- Nobody is shown their text or the file names in Oracle.
- **Limit:** this decides Teams files and Teams chat messages only. It does not decide Teams meetings or their transcripts.

Oracle may use Teams files and Teams chat messages in answers to any employee, but nobody is shown their text or the file names.

Evidence: docs/business-rules/company-operations-and-systems-of-record.md

<!-- kb-decision {"id":"shared-db.teams-files-in-answers-ops-13-teams-files-and-chat-messages-in-oracle-s-answers","kind":"rule","scope":"teams-files-in-answers","authority":"owner","date":"2026-12-24","status":"settled","source":"docs/business-rules/company-operations-and-systems-of-record.md#ops-13-teams-files-and-chat-messages-in-oracles-answers","terms":["Teams file","Teams chat messages","file shared in Teams"],"bindings":[],"includes":["Oracle may use Teams files and Teams chat messages in answers to any employee, but nobody is shown their text or the file names."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## OPS-14 Which email attachments Oracle may read

**Status:** Settled (Albert Hazan, chat, 2026-12-24, amended the same day)

> "oracle can only read email attachments if the body/text of the email indicates that the attachment contains something that will help The Brain understand something about the company's operations or business process."

Typed in the Claude chat "Oracle clear github issues" at about 5:07 PM EST; the work is on [theoracle issue 2047](https://github.com/u2giants/theoracle/issues/2047). He was asked whether Oracle may spend about $90 to $160 to read the email attachments it missed in the last 30 days. He chose none of the offered options and gave this condition instead.

- **Read it:** the email's own text indicates that the attachment holds something that helps Oracle understand the company's operations or a business process.
- **Do not read it:** the email's text gives no such sign.
- **Amendment, business reports (Albert Hazan, Questions for Albert page, Q111, 2026-12-24, about 10:03 PM EST): "A: Read them all."** He was asked whether Oracle may read forecasts, retailer scorecards and performance reports that are attached to emails.
  - **Allowed:** forecasts, sales sheets, retailer scorecards, performance reports, royalty reports and audit reports attached to emails.
  - **Not covered:** every other attachment. It still needs the sign in the email's text described above.
  - **How Oracle applies it (AI reading, not his words; corrected 2026-12-25):** the email's subject, the file's name or the email's text may show that the file is such a report, because many of these emails name the report only in the subject or the file name. Budgets, business plans with figures, order histories and shipped-and-open-order lists are treated as forecasts or sales sheets. Product test reports, expense reports and price quotes are not treated as business reports.
- **Amendment, manuals and guides (Albert Hazan, chat, Q155, 2026-12-25, about 2:07 PM EST): "Q155: A".** A was: "Yes. Allow manuals, guides and written instructions from customers, licensors, carriers and testing companies, recognized from the subject, the file name or the start of the file. Contracts stay out unless the email's text shows that they help."
  - **Allowed:** such a manual, guide or written instruction, also when the email's text does not mention it.
  - **Not covered:** contracts. They still need the sign in the email's text.
- **Amendment, how far back (Albert Hazan, chat, Q151, 2026-12-25, about 2:07 PM EST): "Q151: yes".** He was asked whether Oracle may read files from emails between August 24 and November 23, 2026. His "yes" did not name one of the two yes-choices, so the smaller, recommended one is applied: one month at a time, newest first, October 24 to November 23 with a stop at $25; he then sees the true cost and what it added before the next month starts.
- **Limit:** this decides email attachments only, not ClickUp files or files shared in Teams. How far back is decided in the next amendment.

Oracle reads an email attachment only when the text of the email indicates that the attachment holds something that helps it understand the company operations or a business process. Business reports attached to emails count, as the amendment says.

Evidence: docs/business-rules/company-operations-and-systems-of-record.md

<!-- kb-decision {"id":"shared-db.email-attachments-oracle-reads-ops-14-which-email-attachments-oracle-may-read","kind":"rule","scope":"email-attachments-oracle-reads","authority":"owner","date":"2026-12-24","status":"settled","source":"docs/business-rules/company-operations-and-systems-of-record.md#ops-14-which-email-attachments-oracle-may-read","terms":["email attachment","read attachments","attachment filter"],"bindings":[],"includes":["Oracle reads an email attachment only when the text of the email indicates that the attachment holds something that helps it understand the company operations or a business process."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## At most two lists for any data point

**Status:** Settled (Albert Hazan, chat, 2026-12-20)

> "deduplicate everything. there shouldn't be more than 2 lists for any data point. a coldlion list + 1 add-on list (shared across all enterprise app (oracle, DAM, CRM, PLM, PM) unless you think there should be app-specific lists for any datapoint because the data is specific to one app and would clutter the other apps."

- Each data point has at most one ColdLion list and one shared add-on list used by Oracle, PopDAM, CRM, DesignFlow and PM.
- **Exception:** an app may keep its own list only for data that is specific to that app and would clutter the others.
- A new feature reuses the shared list. It never starts another copy.

**Confirmed, Albert Hazan, chat, 2026-12-20:** "staff should still be able to pick \"General\" and \"New Development\" as the customer on an RFQ. i guess i was wrong. some applications need their own add-on tables specific to that app for certain fields"

- Some apps need their own add-on table for fields or entries that matter only to that app. Example: DesignFlow keeps **General**, **New Development** and **Spirit Christmas** as RFQ customer choices. They are DesignFlow placeholders, not companies in the shared customer list.
- The app's add-on table holds only those app-specific entries and fields. Anything another app also uses still lives in the shared list.
