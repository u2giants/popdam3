---
summary: "Who does what at POP (Coldlion ERP and BPO vs in-house), and where ideas, selections, costing, packaging approval, QC and customer receipt are recorded."
kind: living
status: current
read-when: modelling POP operations from product idea to customer receipt, or deciding who does or records a step
---

# Company operations and where they are recorded

**Status:** Settled

**Authority:** owner statement, Albert Hazan, chat, 2026-12-13. It applies to
every section below. Quotation marks show his exact words; everything else is a
plain restatement. A detail the statement did not give is marked Unknown.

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
This says nothing about other Teams features, such as direct chats.
