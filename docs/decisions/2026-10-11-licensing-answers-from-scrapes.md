---
summary: Use authorized submission scrapes within their coverage and check companywide licensing source authority for exceptions.
kind: decision
status: current
read-when: a question about licensor or property ownership comes up
---

# Licensing questions are answered from licensor scrapes

**Decided by:** Albert, 2026-10-11: "All licensing questions can be answered by the licensor scrapes."

**Decision:** Use authorized licensor scrape extracts for the submission
properties they cover. Apply the current companywide [source authority](https://github.com/popcre/shared-db/blob/main/docs/business-rules/licensing-master-data.md#authority)
and [the Disney OPA branch exception](https://github.com/popcre/shared-db/blob/main/docs/business-rules/licensing-master-data.md#opa-cannot-separate-marvel-from-disney)
when assigning licensor identity.

**Why:** the approved submission extracts preserve each portal's exact property
vocabulary. Contract authority resolves Disney and Marvel studio placement where
the shared portal branch cannot distinguish them.

**Related:** [Master Data style tracker is temporary](../idiosyncrasies.md#master-data-style-tracker-is-temporary-companywide-business-rules-own-source-authority).

## Source

- [docs/idiosyncrasies.md, Master Data style tracker is temporary](../idiosyncrasies.md#master-data-style-tracker-is-temporary-companywide-business-rules-own-source-authority)
- private memory note feedback_licensing_from_scrapes (outside this repo)
