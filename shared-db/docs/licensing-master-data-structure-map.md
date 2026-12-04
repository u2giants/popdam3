---
summary: One-page front door to licensor, property, character and style-guide structure with live production layer counts as of 2026-10-22.
kind: living
status: current
read-when: finding where licensing master data structure lives before querying or changing it
---

# Licensing and property master data — one-page structure map

**Status:** current front door for the licensor / property / character / style-guide
structure. **Date:** 2026-10-22. **Author:** ZCode session (owner-requested
consolidation). Every count below was measured live, read-only, against production
`qsllyeztdwjgirsysgai` on **2026-10-22**, and is labeled with its exact table or
vocabulary — an unlabeled count in this area is meaningless by rule.

Why this page exists: the structure is documented well but scattered across ten
plus files, and sessions keep re-deriving it wrongly. This is the map. The
authority for business meaning is
[`business-rules/licensing-master-data.md`](business-rules/licensing-master-data.md);
the machine-readable authority for which source family covers which licensor is
[`config/db-data-admin-property-source-coverage.json`](../config/db-data-admin-property-source-coverage.json)
(39 families: 15 `exposed`, 24 `not_applicable_no_source_property_vocabulary`, 0 `blocked_missing_landing_shape`). This page
never overrides either.

## The layers (counts live 2026-10-22)

| Layer | Role | Tables | Rows |
|---|---|---|---|
| ColdLion ERP mirrors | Feed targets for official licensor names and property membership | `plm.erp_licensor` (0 — guarded licensor sync not loaded yet; today's 27 `core.licensor` names are maintained by the licensing lane), `plm.erp_property` (10) | 0 / 10 |
| Authorized portal scrapes | Own property names, ownership, entities, and **direct relationships** inside their coverage; raw, byte-for-byte, RLS'd | exposed property vocabularies, purpose-labeled (from the coverage manifest). Submissions: Disney OPA `plm.opa_property` **1,524** — multi-studio; the evidence table `plm.opa_property_studio_resolution` is keyed `(licensed_property_id, studio_code)`, NOT one row per property: 515 properties carry a canonical studio (disney 244 / marvel 205 / pixar 64 / lucasfilm 2), 910 carry only `unresolved` evidence, 20 `ambiguous_crossover`, 79 carry no resolution row; Paramount TrackerPlus `plm.pmt_trackerplus_submission_property` 35; Sega `plm.sega_submission_property` 6; WWE `plm.wwe_property` 1. Creative (separate from submission Properties; see [current Marvel portal routing](business-rules/licensing-master-data.md#marvel-portal-authority)): Disney DCP Vault `plm.dcp_property` 237, Marvel DCP `plm.marvel_dcp_property` 18, historical Marvel capture `plm.marvel_asgard_style_guide` 75, Lucasfilm DCP `plm.lucasfilm_dcp_property` 70, 20th-Century DCP `plm.twentieth_century_dcp_property` 0, Paramount Creative Library `plm.pmt_property` 134, Warner STARLABS `plm.wb_property` 525, NBCU Creative Asset Factory `plm.nbcu_property` 249, WildBrain Era `plm.wildbrain_era` 10, Sega DSI `plm.sega_property` 440, Coca-Cola asset-library options `plm.coke_asset_property_option` 166. Peanuts and Sesame captures carry **no** source property vocabulary (both `not_applicable_no_source_property_vocabulary`) | see left |
| Canonical masters | Stable uuid identities shared by every app | `core.licensor` 27, `core.property` 262 (NOT NULL `licensor_id`; known caveats below), `core.customer` 826, `core.factory` 93 (+ aliases + `core.company_source_ref` 830 coldlion / 54 designflow_plm / 105 directus, `core.factory_source_ref` 104 coldlion / 0 designflow) | see left |
| Relationship tables | Links become canonical **only when the authorized source publishes them** | **15 objects, all holding 0 rows today**: 4 edge tables (`property_character_source_edge`, `property_franchise_source_edge`, `property_style_guide_source_edge`, `style_guide_character_source_edge`), 4 link tables (`core.property_character_associations`, `core.property_franchise`, `core.property_style_guide`, `core.style_guide_character`), 4 `*_current` views, and the entity tables `core.character`, `core.style_guide`, `core.franchise` | 0 |
| Application mirrors | Legacy-shaped copies each app keeps until its cutover | DesignFlow: `dflow_prod."licenseList"` 19; `dflow_prod.properties_and_characters` = **500 PROPERTY + 9,622 CHARACTER appearance rows (8,370 distinct names)** — never quote 10,122 as a property count; `dflow_prod.property_character_associations` 9,622; `dflow_prod.customers` 58 | live |

`core.property` caveats (from the 2026-09-03 reconciliation): some rows are
character-level entries filed as properties (most visibly in the Warner family —
11 of 14 DC rows), and 197 of 260 rows (2026-09-03 count) appeared in none of
the four extracts then compared. It is the master, not a clean mirror of licensor catalogues.

Merch groups are a **separate system**: ColdLion dictionaries MG01–MG14 per
division; licensors/properties can appear as *rows in the merchGroup tables* —
they are not those tables. See
[`merch-group-taxonomy-architecture.md`](merch-group-taxonomy-architecture.md) and
[`business-rules/merchandise-and-product-taxonomy.md`](business-rules/merchandise-and-product-taxonomy.md).

## The licensor → property parent link

There is **no separate link table**: the parent edge is the mandatory column
`core.property.licensor_id → core.licensor(id)` (constraint
`property_licensor_id_fkey`, `ON DELETE RESTRICT`), enforced since phase 1
(2026-07-24). Legacy DesignFlow used an integer `licensor_id` → `licenseList`
column. The old DesignFlow parent-child *tree* is not part of the copied table
(`dflow_prod.properties_and_characters` has no parent column); its last
measurement — 111 unparented of 614 properties, 51 of them active — dates from
2026-08-03 over a 2026-05-07 snapshot, and the cutover plan's Phase 3B still
owns the re-measure. Treat 111/51 as dated history, not current fact.

## Canonical submission lists — where to find them

- **2026-10-26** Scraped submission Properties are 100% canonical ([ruling](business-rules/licensing-master-data.md#scraped-submission-properties-are-canonical)).

Where the canonical submission lists and reviewed mappings live (private repository `u2giants/licensor-source-data`; paths only, rows never copied here):

- Paramount / Viacom Multi (`VM`) TrackerPlus submission Properties: `paramount/properties-canonical.csv` (method in `paramount/README.md`; production load receipts in `paramount/load-receipts/trackerplus-production-*.json`; production table `plm.pmt_trackerplus_submission_property`).
- Licensing team's reviewed ColdLion MG06 → submission Property mapping, received 2026-10-15: `outputs/eight-issues-01a13fd0-6bf1-7a80-b1cc-818fe11cec0b/mg06-to-submissions-mapping-20261015-received144149EDT.xlsx` (sha256 `32917567f1f57c78346922361faf0792e4a1fc3142c1bb82747141f4278ee724`; qualification note `2541-oct15-exact-key-division-qualification.md` beside it). Tracked on [#2541](https://github.com/popcre/shared-db/issues/2541).
- Other licensors' scraped submission vocabularies: `api.db_data_admin_scraped_source_inventory('property')` in production, rows with `source_purpose='Submissions'`.
- Paramount = Viacom = Nickelodeon is the one `VM` Licensor: [licensing-master-data.md § Licensor naming aliases](business-rules/licensing-master-data.md#licensor-naming-aliases).

## Selected settled rulings (5 of roughly 15 — the full set lives in the business-rules file)

- **2026-09-14** Disney, Marvel, Lucasfilm/Star Wars are **three separate
  licensors**; minimum guarantees not cross-collateralized; never merge.
- **2026-09-06** Paramount, Viacom Multi and Nickelodeon are **one** licensor
  (`VM`) — [ruling](business-rules/licensing-master-data.md#licensor-naming-aliases).
- **2026-08-23** Warner's licensed properties are defined by the signed
  agreement + Amendments 1–3 (163 properties; confidential list only in the
  private `licensor-source-data` repo).
- **2026-09-25** WildBrain has exactly **one** POP property: Strawberry
  Shortcake Classic.
- **2026-10-11** An item's property must **exactly match the licensor's
  submission vocabulary**; ColdLion never enlarges an authorized vocabulary;
  **similar names are never a mapping**.

Also settled and easy to miss: the 2026-08-31 studio-placement and 2026-09-05
entitlement rulings (OPA), source-`licensor_id` provenance, flat sub-licensing,
talent likeness, and DCP withdrawal signals — all in the business-rules file.

## Where each mapping stands (2026-10-22)

- **Licensors:** old 19-row DesignFlow list → `core.licensor` mostly ruled
  (see rulings above; `Dis/Mrv/SW` is live `dflow_prod."licenseList"` row 1, code DS — it splits three ways by ruling).
- **Properties:** 500 old rows resolve **per licensor** through that licensor's
  authorized vocabulary (families table above), or — where the manifest says no
  source property vocabulary exists (e.g. Sesame) — through ColdLion-only rules
  (start Potential; guarded membership flips Active/Inactive). Resolution lives
  in the licensing lane with the DB Data Admin review screens — never in
  name-matching.
- **Customers:** `core.company_source_ref` already records
  `designflow_plm/customers/<id>` links for **54 of 58** old rows. ColdLion owns
  official customer names.
- **Vendors/factories:** **zero** DesignFlow refs in `core.factory_source_ref`;
  needs the reviewed one-time match (ColdLion refs exist: 104).
- **Characters:** 9,622 appearance rows / 8,370 distinct names wait on property
  resolution. The backfill plan resolves them to 6,538 canonical characters
  (8,878 appearances auto-resolved by rule, 590 excluded by rule, 154 settled
  by human identity decision) but has **not started** — the licensing question
  stream CLOSED 2026-08-06 after round 3; the live blockers are the §8a
  `EX`/`LB`/`JL` owner decision and the unrun backfill
  ([`fix_characters_style_guides.md`](../fix_characters_style_guides.md)). Old
  associations are evidence, never authority.

## Paul Frank metadata import

[#7314](https://github.com/popcre/shared-db/issues/7314) defines the atomic metadata
import. Following the owner instruction (`2026-11-30 4:30 PM EST`), the private loader
calls `api.import_paul_frank_catalog(p_capture jsonb)` through the standard
backend loader path (`service_role` or governed Supabase Management backend
owner session, matching the other licensor loaders). `anon` and `authenticated`
application callers are denied execute access. The migration neither creates an
Auth account nor authorizes a production import.

The request supplies the source identity, checksum, complete marker, capture time,
reconciliation counts, folder/file inventory, and provisional filename evidence.
The import checks the existing property, validates the hierarchy, and publishes the
complete capture in one transaction. Identical retries return the saved counts.
A changed run key payload, short count, stale capture, or identity conflict is
rejected. Preview and production use the same contract and separate credentials.

The PLM capture and folder tables preserve the submission property and portal
contract/article references, empty folders, and source IDs. Agreement terms and
territory are excluded. `api.paul_frank_catalog_files` and
`api.paul_frank_catalog_character_evidence` inherit the landing tables’ reader
policies. The PLM filename-reuse and guide-pair views derive provisional evidence
from the complete inventory. Publication leaves existing local guides and approved
character relationships intact. File records contain metadata only.

## December portal catalog delta

[#7496](https://github.com/popcre/shared-db/issues/7496) tracks the automatic
delivery of the December portal refresh. Its private manifest pins every
payload and states the scope that was actually observed. Preview and
production verify the same bytes and row counts before committing the catalog
data with their migration ledger entries.

The supplemental observations distinguish direct source assertions,
co-occurrence and inference. The extended source records preserve scoped
assets, tag namespaces and historical observations. A reported count or a
partial portal view does not replace a complete catalog. The latest verified
Warner facet and NBCU leaf-taxonomy captures use their existing landing tables,
with earlier captures retained.

Canonical links still require qualified identity, enabled licensor scope and
direct source support. A portal absence or a source filename match does not
change a canonical relationship. Issue #7496 keeps the read-only SKU review
and remaining source gaps with the catalog results.

## Verify it yourself

```sql
select type, count(*), count(distinct name) from dflow_prod.properties_and_characters group by 1;
select source_system, count(*) from core.company_source_ref group by 1;
select count(*) from core.property;                       -- 262
select count(*) from plm.opa_property;                    -- 1,524
select studio_code, count(distinct licensed_property_id) from plm.opa_property_studio_resolution
 where resolution_status = 'canonical' group by 1;        -- 244/205/64/2
select count(*) from plm.opa_property p where not exists
 (select 1 from plm.opa_property_studio_resolution r
   where r.licensed_property_id = p.licensed_property_id); -- 79 no evidence row
select 'factory_ref', source_system, count(*) from core.factory_source_ref group by 2;
```

## Deeper docs

Scrape contract: [`licensor-portal-scrape-source-schema-20260807.md`](licensor-portal-scrape-source-schema-20260807.md).
First reconciliation run: [`licensor-source-reconciliation-20260903.md`](licensor-source-reconciliation-20260903.md).
Two-universes correction: [`core-properties-and-characters-what-it-actually-is.md`](core-properties-and-characters-what-it-actually-is.md).
Phase-1 parent-edge design: [`app-migration-notes/coldlion-licensor-property-phase1-20260724.md`](app-migration-notes/coldlion-licensor-property-phase1-20260724.md).
Old parent-tree design: [`licensor-property-parent-child-design-20260802.md`](licensor-property-parent-child-design-20260802.md).
Whole-project schema map: [`unified-supabase-schema-map.md`](unified-supabase-schema-map.md).
