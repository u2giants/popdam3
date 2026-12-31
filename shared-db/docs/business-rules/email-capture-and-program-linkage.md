---
summary: "Settled rules (Albert) on which emails are captured, how program linkage will override that, and whose meetings go into the CRM."
kind: living
status: current
read-when: changing which emails or meetings the capture pipeline stores
---

# Email capture and program linkage

**Status:** Settled

Authority: Albert Hazan, 2026-08-25, for email capture. The shared-domain routing
and meetings sections carry their own dates. Both email capture rules below are Settled: rule 1 is the
interim behaviour in force today, and rule 2 is the settled intent that replaces
it and is not yet implemented.

## What email belongs in the system

An email belongs in the system when it is evidence about POP's business — a
customer conversation, or the internal work of running a program. Whose mailbox
it arrived in, and whether an outside address appears on it, are clues about
that, not the test itself.

Two rules follow, and the second one wins wherever both apply.

### 1. External participation — the interim rule (Settled, interim)

Until program linkage exists, a message is captured only if at least one
participant is outside POP. Purely internal mail is not captured.

This is a deliberate stand-in for a judgement the system cannot yet make. It is
cheap, it keeps internal chatter out of a customer-facing record, and it is
right often enough to be useful today. It is **not** a statement that internal
email is worthless.

### 2. Program linkage takes precedence (Settled, not yet implemented)

Once a message can be linked to a program — for example by subject-line data
that identifies the program — **that linkage decides capture, and it overrides
the external-participation rule.** An internal-only email that belongs to a
program is valuable and must be captured, because the program's history is the
thing being recorded, not the customer's presence on the thread.

Consequences when this is built:

- Internal-only mail that links to a program is captured, and the external
  participant test is not consulted for it.
- Internal-only mail that links to no program stays out, under rule 1.
- The external-participation rule survives only as the fallback for messages
  with no program linkage. It must not be applied first as a filter, or
  program-linked internal mail is discarded before linkage is ever evaluated.
- Order of evaluation is therefore part of the rule, not an implementation
  detail.

### Why this is written down before it is built

The interim rule is enforced by a switch in an application worker. Someone
reading only that code would reasonably conclude POP had decided internal email
does not belong in the CRM. That is the opposite of the decision. This topic
exists so the interim rule is never mistaken for the settled intent.

## Whose mail is captured

The rule identifies POP's intent. It does not name the person who selects
individual mailboxes. The authority listed above confirms the rule.

Capturing a salesperson's mailbox is a per-person decision, not automatic on
hire. A mailbox is captured only when POP intends that person's customer and
program correspondence to be part of the business record.

## Routing email on a shared Customer domain

**Settled (Albert Hazan, 2026-12-27).** Keep separate companies as separate
Customers when they have separate Buyers, decision makers and deals, even if
one owns the other and both use the same email domain. The shared domain can
identify the possible Customers. It cannot decide where an individual email
belongs.

Use evidence that points to one Customer, such as an identifiable company
participant, a verified Buyer relationship with that Customer, or an exact
reference to that Customer's Program. If the available evidence is missing or
points to different Customers, leave the email unassigned for staff review.
The company that owns the domain has no priority over the other company.

## Whose meetings go into the CRM

**Settled (Albert Hazan, December 25, 2026, about 1:01 PM EST, answer to question 132, typed in the Claude chat "Open GitHub issues triage"):**

> "Q132: only Sales (Adam, Jack), Sales assistant (Fabiola), and creative directors (Elizabeth, Maria) meetings get ingested"

He was asked whether every colleague's Fireflies meetings should go into the CRM, including 81 that were missing since April 2026.

- **Goes in:** meetings of Sales (Adam, Jack), the Sales assistant (Fabiola) and the creative directors (Elizabeth, Maria).
- **Stays out:** every other colleague's meetings, even when the CRM can read them in Fireflies.
- He chose none of the offered choices, so whether someone from outside POP took part is not the test. The external-participation rule above is about email only.

### Invited people, older meetings and relevance

**Settled (Albert Hazan, December 31, 2026, about 10:18 AM EST, answers to questions 162 and 163, typed in the same chat):**

> "Q162: A. do we have a way of making sure we're not ingesting garbage meetings or meetings that are irrelevant to a CRM system?"

> "Q163: A. but again, don't just blindly process everything. see if we can sift out meetings that wouldn't add anything of value to this system"

- **Being invited is enough.** A meeting counts as theirs when one of the five recorded it or is listed on it, even when another colleague recorded it.
- **Older meetings too.** Their meetings since April 2026 that never reached the CRM are brought in, not only new ones.
- **Relevance comes on top of both.** Being one of the five people's meetings is not enough by itself. A meeting that would add nothing of value to the CRM stays out, whether it is new or old.

**Settled (Albert Hazan, December 31, 2026, 12:13 PM EST, answer to question 247 on the private Questions page).** Asked whether meetings that are only about a Licensor, such as a contract renewal or a sales forecast, go into the CRM:

> "A: No, only when a Customer, a Buyer or a Program is discussed too."

- A meeting only about a Licensor stays out. A Licensor meeting in which a Customer, a Buyer or a Program is discussed too goes in.
- Proposed (the AI's reading): when contract terms or a renewal are a main subject and a Customer is discussed too, a person decides, because staff who can open Meetings would see the terms.

**Proposed (the AI's reading, not yet confirmed):** what "of value" means in practice. A meeting goes in when it is evidence about a Customer, a Buyer or a Program, including internal work on a Program. It stays out when it is an empty or accidental recording, a test, personal, or only about staff, hiring, office or computer matters, or a seller pitching to POP. A doubtful one waits for a person to decide and is never dropped silently.

**Unknown:** what happens when one of these people changes role or a new one joins.

Source record: [popcrm-web#178](https://github.com/u2giants/popcrm-web/issues/178).

## Related

- Ingested email domains are observation evidence and never become Customers —
  see [`customers-contacts-and-organizations.md`](customers-contacts-and-organizations.md).
  Nothing in this topic changes that: capturing more email must never create or
  promote a Customer.
- Programs and the product work they drive:
  [`product-development-workflow.md`](product-development-workflow.md).

## Implementation evidence (not authority)

POP CRM enforces rule 1 today through the `OUTLOOK_GATED` setting on its host
worker; captured mailboxes are listed in `OUTLOOK_MAILBOXES`. Those names are
evidence of how the interim rule is currently implemented, and carry no
authority over the rules above.
