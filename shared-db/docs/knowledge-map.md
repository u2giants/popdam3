---
summary: Decision sources and workflow boundaries for this project.
kind: living
status: current
read-when: Starting work or recovering a decision
---

# Engineering decisions

Check the linked section and its exceptions before applying a decision.

- [buyer](../docs/business-rules/customers-contacts-and-organizations.md#contacts-and-departments) — Company relationships currently labeled Active Customer or Potential Customer
- [claim first no orchestrator](../docs/decisions/2026-10-02-claim-first-no-orchestrator.md#structural-work-is-claim-first-orchestrator-role-is-retired-00-d) — There is no orchestrator role; any session needing a structural change claims the exact objects on the existing issue and executes it.
- [coldlion division code only](../docs/decisions/2026-08-19-coldlion-division-code-only.md#coldlion-division-code-is-the-only-division-ep001-filtered-from-new-ingest-61b-617) — ColdLion division codes (CW001, SP001, EH001, EP001) are canonical; DesignFlow numeric division IDs do not enter Supabase.
- [coldlion erp canonical](../docs/decisions/2026-07-31-coldlion-erp-canonical.md#coldlion-erp-data-is-canonical-63) — ColdLion ERP data is canonical; follow ColdLion inactivations and removals rather than preserving stale raw records.
- [coldlion mg groups division specific](../docs/decisions/2026-11-16-coldlion-mg-groups-division-specific.md#coldlion-mg-groups-are-division-specific-642) — ColdLion MG groups are division-specific; MG05=Licensor and MG06=Property apply only in CW001 and SP001.
- [core licensor coldlion mg05 only](../docs/decisions/2026-11-15-core-licensor-coldlion-mg05-only.md#corelicensor-comes-only-from-coldlion-mg05-641) — core.licensor is a nightly copy of ColdLion MG05 only, written solely by plm.sync_core_licensor_from_coldlion.
- [core.property](../docs/decisions/2026-11-12-core-property-from-coldlion-daily.md#coreproperty-is-coldlions-property-list-filled-daily-from-landing-637) — core.property holds ColdLion's Property list populated daily from landing rather than manual edits.
- [db data admin licensor property parentage](../docs/decisions/2026-08-03-db-data-admin-licensor-property-parentage.md#db-data-admin-owns-licensor-to-property-parentage-66-612) — DB Data Admin is the home for monitoring and establishing licensor-to-property parentage across all apps.
- [dc harry potter under warner bros](../docs/decisions/2026-11-01-dc-harry-potter-under-warner-bros.md#dc-and-harry-potter-are-properties-under-warner-bros-634) — DC and Harry Potter are properties under Warner Bros, not standalone licensors.
- [dflow snapshot demolition runbook not migration](../docs/decisions/2026-11-15-dflow-snapshot-demolition-runbook-not-migration.md#production-dflow-seed-schema-retirement-is-a-merged-runbook-not-a-migration-6325) — Production-only retirement of the stale dflow seed schema is executed via merged runbook, not a migration (#6325).
- [disney dcp vault withdrawal signals](../docs/decisions/2026-09-25-disney-dcp-vault-withdrawal-signals.md#disney-dcp-vault-artwork-withdrawal-signals-settled-3347) — Disney DCP Vault artwork withdrawal signal handling is settled (#3347); follow the documented routing and never contact external parties.
- [disney dy ds one company](../docs/decisions/2026-08-07-disney-dy-ds-one-company.md#dy-and-ds-are-one-disney-licensor-611) — DY and DS are two spellings of the same Disney licensor company, not two separate licensors.
- [feed does not drop records](../docs/decisions/2026-08-06-feed-does-not-drop-records.md#feeds-must-not-drop-records-property-codes-are-unique-per-licensor-610) — Ingest feeds must not silently drop records; property codes are unique only per licensor (licensor_id, code).
- [idle claim takeover 10 days](../docs/decisions/2026-11-02-idle-claim-takeover-10-days.md#claims-idle-for-10-days-may-be-taken-over-635) — A structural claim or session idle for 10 days may be taken over by a fresh session.
- [invoice](../docs/business-rules/company-operations-and-systems-of-record.md#ops-3-how-pop-learns-a-customer-received-goods) — ColdLion invoice implies proof of delivery for its billed goods by the invoice date
- [Disney](../docs/business-rules/licensing-master-data.md#disney-marvel-and-lucasfilm--star-wars-are-three-separate-licensors) — Separate Licensor identities, royalty reporting and Minimum Guarantee tracking
- [master data import transitional](../docs/decisions/2026-08-03-master-data-import-transitional.md#master-data-import-is-transitional-and-curated-data-outranks-it-64) — Google Sheets Master Data import is transitional; curated database edits outrank it and must not be overwritten.
- [merge queue only for main](../docs/decisions/2026-11-12-merge-queue-only-for-main.md#all-prs-to-main-merge-through-the-github-merge-queue) — Every PR to main merges through GitHub's merge queue via plain gh pr merge; never use --admin or --squash.
- [MG01](../docs/business-rules/merchandise-and-product-taxonomy.md#mg02--mg03-parent-child-tree--settled-owner-ruling-by-albert-hazan-2026-11-19) — Full division and parent path for MG01 to MG03 and MG05 to MG06
- [MG01](../docs/business-rules/merchandise-and-product-taxonomy.md#what-each-division-produces) — Division-approved category scope governs which MG01 branches may be used
- [ColdLion](../docs/business-rules/merchandise-and-product-taxonomy.md#division-identity-is-the-letter-code-never-a-number) — ColdLion letter code as division identity, with EP001 retained as retired
- [ColdLion](../docs/business-rules/merchandise-and-product-taxonomy.md#division-changes-the-meaning) — MG05 Licensor and MG06 Property in CW001 and SP001
- [no coldlion property inactivation now](../docs/decisions/2026-11-13-no-coldlion-property-inactivation-now.md#no-coldlion-property-values-are-inactivated-now-639) — Do not inactivate ColdLion Property values right now; Ilona and Laura will decide later.
- [no contact info except popcrm routing email](../docs/decisions/2026-09-06-no-contact-info-except-popcrm-routing-email.md#no-contact-information-except-popcrm-routing-email-619) — Do not import or store contact information anywhere in the database except PopCRM email routing addresses.
- [no licence contracts term territory](../docs/decisions/2026-08-19-no-licence-contracts-term-territory.md#no-licence-contracts-term-or-territory-in-the-database-616) — Licence contracts are not a database source; licence term and territory do not belong in the database at all.
- [no new direct database logins](../docs/decisions/2026-09-23-no-new-direct-database-logins.md#no-new-direct-database-logins-621) — Do not create new direct Postgres database logins; use sanctioned service/application access paths.
- [opa properties under disney marvel star wars](../docs/decisions/2026-11-12-opa-properties-under-disney-marvel-star-wars.md#signed-contract-places-opa-properties-under-disney-marvel-or-star-wars-636) — The signed contract places Disney OPA Properties under Disney, Marvel, or Star Wars; do not re-ask Albert.
- [peanuts art program and wildbrain two axes](../docs/decisions/2026-09-07-peanuts-art-program-and-wildbrain-two-axes.md#peanuts-art-program-and-wildbrain-two-axis-model-620) — Peanuts property is the art program (not retailer initiative); WildBrain era and creative group are two separate axes.
- [reviews are advisory](../docs/decisions/2026-10-29-reviews-are-advisory.md#ai-review-is-advisory-and-never-a-merge-gate) — AI review is advisory only and never blocks a merge or production promotion; findings become issues for the auto-fixer.
- [scraped submission properties canonical](../docs/decisions/2026-10-26-scraped-submission-properties-canonical.md#scraped-submission-properties-are-100-canonical-631) — Properties scraped from licensor submission sites are 100% canonical for licensor-submission taxonomy.
- [structure not data](../docs/decisions/2026-08-13-structure-not-data.md#shared-db-governs-structure-not-application-data-00-b) — shared-db governs database structure (schema, migrations, RLS, functions); ordinary application data belongs to app sessions.
- [user admin in designflow plm](../docs/decisions/2026-10-28-user-admin-in-designflow-plm.md#user-administration-lives-in-designflow-plm-633) — User administration, permissions, and roles live in one place: DesignFlow PLM; all other apps read from it.
- [Marvel](../docs/business-rules/licensing-master-data.md#marvel-portal-authority) — DCP Vault for current Marvel creative assets and style guides
- [ColdLion](../docs/business-rules/merchandise-and-product-taxonomy.md#mg02--mg03-parent-child-tree--settled-owner-ruling-by-albert-hazan-2026-11-19) — MG code change sheet goes to the ColdLion operator
- [Disney](../docs/business-rules/licensing-master-data.md#opa-cannot-separate-marvel-from-disney) — Marvel submissions use Disney creation branch
