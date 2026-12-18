---
summary: Decision sources and workflow boundaries for this project.
kind: living
status: current
read-when: Starting work or recovering a decision
---

# Engineering decisions

Check the linked section and its exceptions before applying a decision.

- [buyer](../docs/business-rules/customers-contacts-and-organizations.md#contacts-and-departments) — Company relationships currently labeled Active Customer or Potential Customer
- [invoice](../docs/business-rules/company-operations-and-systems-of-record.md#ops-3-how-pop-learns-a-customer-received-goods) — ColdLion invoice implies proof of delivery for its billed goods by the invoice date
- [Disney](../docs/business-rules/licensing-master-data.md#disney-marvel-and-lucasfilm--star-wars-are-three-separate-licensors) — Separate Licensor identities, royalty reporting and Minimum Guarantee tracking
- [MG01](../docs/business-rules/merchandise-and-product-taxonomy.md#mg02--mg03-parent-child-tree--settled-owner-ruling-by-albert-hazan-2026-11-19) — Full division and parent path for MG01 to MG03 and MG05 to MG06
- [MG01](../docs/business-rules/merchandise-and-product-taxonomy.md#what-each-division-produces) — Division-approved category scope governs which MG01 branches may be used
- [ColdLion](../docs/business-rules/merchandise-and-product-taxonomy.md#division-identity-is-the-letter-code-never-a-number) — ColdLion letter code as division identity, with EP001 retained as retired
- [ColdLion](../docs/business-rules/merchandise-and-product-taxonomy.md#division-changes-the-meaning) — MG05 Licensor and MG06 Property in CW001 and SP001
- [Marvel](../docs/business-rules/licensing-master-data.md#marvel-portal-authority) — DCP Vault for current Marvel creative assets and style guides
- [ColdLion](../docs/business-rules/merchandise-and-product-taxonomy.md#mg02--mg03-parent-child-tree--settled-owner-ruling-by-albert-hazan-2026-11-19) — MG code change sheet goes to the ColdLion operator
- [Disney](../docs/business-rules/licensing-master-data.md#opa-cannot-separate-marvel-from-disney) — Marvel submissions use Disney creation branch
