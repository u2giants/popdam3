---
summary: "Do not import or store contact information anywhere in the database except PopCRM email routing addresses."
kind: decision
status: current
read-when: adding vendor, customer, or licensor contact fields (email, phone, address)
---

# No contact information except PopCRM routing email (§6.19)

**Decided by:** Albert Hazan, 2026-09-06

Settled decision: Do not import or store contact information anywhere in the database except PopCRM email routing addresses.

Evidence: docs/decisions/2026-09-06-no-contact-info-except-popcrm-routing-email.md

<!-- kb-decision {"id":"shared-db.no-contact-info-except-popcrm-routing-email-no-contact-information-except-popcrm-routing-email-6-19","kind":"rule","scope":"no-contact-info-except-popcrm-routing-email","authority":"application","date":"2026-12-19","status":"settled","source":"docs/decisions/2026-09-06-no-contact-info-except-popcrm-routing-email.md#no-contact-information-except-popcrm-routing-email-619","terms":["no contact info except popcrm routing email","adding vendor, customer, or licensor contact fields (email, phone, address)"],"bindings":["docs/decisions/2026-09-06-no-contact-info-except-popcrm-routing-email.md"],"includes":["Do not import or store contact information anywhere in the database except PopCRM email routing addresses."],"excludes":["Do not override this settled decision without a newer equal-or-higher authority ruling."],"exception_to":[],"supersedes":[]} -->

## Decision

Do not import contact information (addresses, phone numbers, personal emails) into any part of this system, except email addresses in PopCRM used to route emails.

> "we shouldn't be importing any contact information into any part of this system except email addresses in popcrm to determine routing for emails." — Albert Hazan, 2026-09-06

## Why

Minimizes PII exposure and aligns with the declined `/vendors` contact fields decision.

## Rejected

Ingesting vendor or customer phone numbers, street addresses, or general contact directories.

## Source

Original record (left in place): [`docs/owner-rulings-part-3.md` §6.19](../owner-rulings-part-3.md#619-owner-ruling--contact-information-does-not-belong-in-this-system-at-all-except-popcrm-routing-email-albert-hazan-2026-09-06)
