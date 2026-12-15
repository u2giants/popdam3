---
summary: "Reference for the ColdLion ERP API: base URL, 19 endpoints re-verified 2026-07-23, auth, paging rules and the merch-group division matrix."
kind: living
status: current
read-when: calling or loading from the ColdLion API and checking endpoint behavior
---

# Coldlion ERP (Edge Home) API — Reference & Sync Map

> ### 🧭 ColdLion front door
> New to ColdLion, or about to conclude something is broken/unknown? Start at
> [`coldlion.md`](coldlion.md), and **check
> [`coldlion-open-questions.md`](coldlion-open-questions.md) before asking ColdLion anything** —
> twelve questions are already answered there.

**Purpose:** authoritative map of the Coldlion "CLAPIServerEhp" API used to import Edge
Home ERP data into the shared Supabase backend (`qsllyeztdwjgirsysgai`). Derived from the
live OpenAPI spec plus real calls made 2026-07-15. **Endpoint map re-verified against the
live spec 2026-07-23** — all 19 operations below still match exactly; merch-group endpoints
re-pulled the same day (see the division matrix below).

- **Base URL:** `http://x5.coldlion.com/EhpApi` (plain HTTP — not HTTPS)
- **OpenAPI spec (machine-readable):** `http://x5.coldlion.com/EhpApi/v2/api-docs` (Swagger 2.0, API v1.5.1).
  Spec title is `CLAPIServerEhp API`. **Use `v2` — there is no `v3`:**
  `/v3/api-docs` returns a 121-byte error stub, not a spec (verified 2026-07-23).
  The `swagger-ui.html` page is a JS shell and is useless to fetch programmatically; pull
  `v2/api-docs` and parse the JSON instead.
- **Swagger UI (human):** `http://x5.coldlion.com/EhpApi/swagger-ui.html#/`
- **Auth:** header `X-API-Key: <key>` on **every** endpoint. Key lives in 1Password →
  vault `vibe_coding` → item *"Coldlion ERP API key x5.coldlion.com"*, field `credential`.
  Use it via `op run` with `op://vibe_coding/Coldlion ERP API key x5.coldlion.com/credential`
  — never paste the value. No key → `400 Missing request header 'X-API-Key'`.

> ### OWNER RULING — do NOT ask Albert to rotate this key (Albert Hazan, 2026-08-09)
>
> **The ask is withdrawn. Do not raise it again, in any document, issue, handoff or chat.**
>
> > "I am not in control of the ColdLion system, I cannot do anything with that right now."
> > — Albert Hazan, 2026-08-09
>
> ColdLion is a third-party system the owner does not administer, so he cannot rotate this
> credential. Multiple sessions escalated "rotate the exposed ColdLion API key" to him as a
> blocking owner gate. **It is not a gate, it is not a blocker, and it is not a next action.**
> GitHub issue #642 was closed under this ruling on 2026-08-09.
>
> **The exposure remains a recorded fact and must not be erased.** This key was found
> hardcoded in the public repository `u2giants/popdam3` (and in archived transcripts in the
> public `u2giants/ai-devops`). That finding stands as written in
> `HANDOFF.d/2026-08-10T0130Z-al8960ofc-claude-orchestrator-addendum-late-findings.md` §1,
> which is a write-once record. This ruling **supersedes the action** in that section; it
> does not rewrite the history. Never write the key value anywhere.
>
> Still in scope, and unaffected by this ruling: the missing `COLDLION_API_KEY` row in
> PopDAM's `public.admin_config` (a real defect in `u2giants/popdam3`, not a credential
> action), and removing the hardcoded literal from that repository's source.

- **Company scope:** `companyCode=EDGEHOME` is the tenant. `divisionCode` (e.g. `EP001`,
  `SP001`) narrows further.

> ### ✅ Re-verified 2026-09-10 — September API repairs are live
>
> ColdLion's response to the 2026-09-06 nine-section report was checked against the
> running API, not accepted on email alone. `/inventory` now returns `companyCode` and
> accepts working company/division filters. Unknown query names and invalid enum values
> return HTTP 400. Omitted or empty `active` returns all master rows; omitted or empty
> `stageCode` returns all production stages. `/pickticket` returns populated results, and
> `/merchGroupDetails` again returns division-qualified dictionary rows.
>
> `createdTo` is inclusive on `/pickticket`: a one-day window returns a record created on
> that day. `/receiving` has no rows in the available history, so it offers no comparable
> direct proof and is not an active ingestion population. The live OpenAPI document now
> attaches typed 200-response schemas to every GET operation, including the paged history
> definitions. `/order` remains write-only and is outside POP's read integration.
>
> **Company/division guardrail.** The current tenant directory makes `EDGEHOME`/`SP001`
> the Spruce Licensed source identity; its taxonomy, items and inventory agree. A small,
> older `SPRUCE`/`SP001` item population has no inventory. Do not use it to change the
> settled identity or infer a new company-to-division mapping. `active=Y` is not proof that
> such an old catalogue row remains sellable.

> ### ⚠️ Merch groups: read the taxonomy doc first
> `mgTypeCode` has **no fixed meaning** — `05` is Licensor in CW001/SP001 but "Big Theme" in
> EH001 and "Product Line" in EP001. Coldlion has **no licensor→property relationship**.
> Merchandise-group rows now expose a functioning **`active`** flag. Codes are unique only
> within `(division, mgTypeCode)` — and **collide across types inside one division**
> (`1P` is both a licensor and a property in CW001). The full decoded division matrix and
> the `/merchGroupDetails` response shape are below under
> [Merch groups — the complete division matrix](#merch-groups--the-complete-division-matrix-live-2026-07-23).
> Modelling detail and known defects:
> [`merch-group-taxonomy-architecture.md`](merch-group-taxonomy-architecture.md).

> ### ✅ RESOLVED 2026-08-14 — `GET /items` is healthy again
>
> The 2026-07-19 outage (**HTTP 500 `java.lang.NullPointerException`** on every parameter
> combination; server-side, after working on 2026-07-15) is **over**. Verified live
> 2026-08-14 with `companyCode=EDGEHOME&itemNo=BRT10DYWP01` → **HTTP 200**, one row, normal
> paged envelope. Do not plan around the outage; it is kept here only as history.
> Unchanged and still true: `/salespersons` returns 400 without additional params.
>
> #### Division-mapping proof captured by that same call (Q8, 2026-08-14)
>
> DesignFlow ids and ColdLion division codes are two encodings of the same three live
> divisions, and the mapping is now proven end to end on a real item, not just asserted:
>
> | DesignFlow `itemHeader.div_code_fk` | ColdLion `divisionCode` | Name |
> |---|---|---|
> | `1` | `CW001` | POP Lic |
> | `8` | `SP001` | Spruce Lic |
> | `9` | `EH001` | Spruce non-Lic |
>
> Worked example — item `BRT10DYWP01` ("Disney Winnie the Pooh Metal Bow Frame…"),
> `div_code_fk = 1` in DesignFlow, returned by `GET /items` as:
>
> ```
> companyCode: EDGEHOME   divisionCode: CW001   itemNo: BRT10DYWP01
> merchGroup05: DY   merchGroup06: WP        (CW001 dictionary: Licensor / Property)
> ```
>
> So the canonical item key `EDGEHOME | CW001 | BRT10DYWP01` is real and buildable, and the
> ColdLion spelling (`CW001`/`SP001`/`EH001`) is the shape to store in shared PLM item tables
> — never the raw DesignFlow ids `1`/`8`/`9`, and never the deprecated id `2`.
> `EDGEHOME` is the only valid company code. Ids `2` (deprecated) and `7` (unused) also point
> at `CW001` in `plm."divisionCode"` and must not be treated as live divisions.

## Paging & incremental-sync conventions
List endpoints are Spring-paged:
- `page` (0-based, default 0), `size` (default 50), `sort=property,asc|desc`
- Response envelope: `{ content: [...], totalElements, totalPages, number, size, first, last }`
- Most masters accept **`modifiedFrom` / `modifiedTo`** (some also `createdFrom`/`createdTo`)
  → use for nightly delta pulls instead of full reloads.

> ### ⚠️ Always pull `/items` one division at a time
> **Verified live 2026-09-07.** `/items?companyCode=EDGEHOME` without a `divisionCode`
> returns rows whose `merchGroupNNDesc` display names are blank even though the matching
> `merchGroupNN` code is populated. Measured on the licensed divisions: **4,448 of 15,049**
> rows came back with a licensor code and no licensor name. Adding
> `&divisionCode=CW001` (or `SP001`) to the same query, same key, same page size, returns
> the names in full — the real count of licensed items whose licensor name is genuinely
> missing is **16**, all in `CW001`.
>
> This is deterministic and reproducible, and it is a query-shape trap, not a ColdLion
> data fault. A whole-company pull was on the point of being reported to ColdLion as an
> API defect. **Loop over divisions; never pull `/items` company-wide.** Independently of
> this, never judge a missing Licensor or Property from the display name — read the code
> (see `docs/business-rules/merchandise-and-product-taxonomy.md`).

Live row counts (2026-07-15): customers **836**, vendors **539**, inventory **8,711**
(items table is large too).

> ### ⚠️ History endpoints — paged since 2026-08-31, but read this first
> **`/orderHistory` and `/prodHistory` now return the standard envelope** (ColdLion change
> 2026-08-31, verified live) and genuinely honour `page`/`size`. The old advice to read them as a
> bare array is retired. `/merchGroupDetails` still returns a plain JSON array.
>
> **⛔ Undocumented page-size cap: 200.** A request with `size=5000` returns **200 rows and no
> error**. A scan that trusted a large `size` under-counted 1,823 rows as 1,375. **Always loop until
> `last` is true** — never infer completeness from a single large request.
>
> **Both history endpoints cap the window at 7 days inclusive** (ColdLion change 2026-08-17, set at
> our request; verified: 8 days refused, 7 accepted, `from == to` accepted). The refusal is
> **HTTP 400 on the wire with `"status": 500` in the body** — do not treat it as a transient fault.
> `/prodHistory` also gained **`prodLineSeq`** (row identity) and a `prodOrderNo` filter that day.
>
> ### Fields added to `/orderHistory` on 2026-08-31 / 2026-09-01
> | Field | Meaning |
> |---|---|
> | `orderQty`, `invoiceQty`, `shipQty` | **per-SKU** quantities, precomputed — use these |
> | `prepackQty`, `quantity` | prepack recipe denominator and multiplier |
> | `subItemNo`, `subColorCode`, `subLabelCode`, `subDimCode`, `subSizeCode`, `subUpc` | the **real SKU** on a prepack row |
> | `pickTicketNoString` | pick-ticket number(s) — **may be a comma-separated list** |
> | `labelDesc`, `warehouseDesc` | inline descriptions, no lookup call needed |
> | `merchGroup01Desc`–`merchGroup14Desc` | inline merch-group descriptions (also on `/items`) |
>
> ⚠️ `lineQty` and `lineInvoiceQty` are **parent-line totals**, not per-SKU. On a prepack order they
> are identical on every exploded row and summing them multiplies the true figure by the number of
> components. **Read [`business-rules-erp-data.md` §10](business-rules-erp-data.md) before
> building any order-history loader**, alongside
> [`coldlion-history-endpoints-shape.md`](coldlion-history-endpoints-shape.md).

> ## ✅ RESOLVED 2026-07-22 — Coldlion swapped `/vendors` to the correct (factory) table
>
> `/vendors` now serves **97 records, all active** (verified live 2026-07-22) — the service-providers
> are gone; the set is now merchandise vendors (factories) only. This confirms the wrong-table
> hypothesis below and resolves it upstream. Reconciling `core.factory` (curated from the old 539-row
> feed) down to the corrected 97 is planned in [`fix_vendor_reconcile.md`](../fix_vendor_reconcile.md)
> (repo root). Live row counts to use going forward: **vendors 97** (not 539). The history below is
> kept for context.
>
> ## ⚠️ (HISTORICAL) OPEN QUESTION 2026-07-21 — `/vendors` was the WRONG table (mixed service-providers with factories)
>
> The 539 rows from `/vendors` were **not** all merchandise vendors (factories). They included
> large numbers of **general/AP-style vendors**: freight & logistics carriers (ABF Freight, DHL
> Express, JTS Express, ECHO/ARIES Global Logistics), government agencies (U.S. Department of
> State, NYC Department of Finance, NJ Division of Taxation), financial services (Chase / FIA /
> Discover Card Services), a photo studio (Digital Photographic), a retailer (WALMART — actually
> a customer), and real-estate LLCs. These surfaced during the 2026-07-20/21 vendor curation as
> "not a factory" purges and dominate the fuzzy-duplicate noise (see `fix_vendor_review.md`,
> `docs/vendor-review/vendor_fuzzy_dupes.csv`).
>
> **Hypothesis (Albert, 2026-07-21):** Coldlion may have attached the wrong ERP table to
> `/vendors`, returning the *general vendor / accounts-payable* master (service providers) rather
> than — or merged with — the *merchandise vendor / factory* master. **Albert has asked Coldlion
> to confirm.**
>
> **Implication for shared-db:** `core.factory` is meant to hold **merchandise vendors
> (factories)** only. Until Coldlion confirms, treat `/vendors` as a mixed population. If
> confirmed wrong, the fix is upstream (correct endpoint/table) or a `vendor_type` classification
> + filter before mapping into `core.factory`. **Do not build more curation on top of the current
> `/vendors` set until this is resolved** — a corrected feed could change which rows belong.

## Endpoint map (all GET unless noted)
| Endpoint | Purpose | Key params |
|---|---|---|
| `/customers` | Customer master | companyCode, customerCode, modifiedFrom/To, paging |
| `/vendors` | Vendor master — **⚠️ see warning below** | companyCode, vendorCode, modifiedFrom/To, paging |
| `/items` | Item **header** master (carries `hasImage` Y/N) | companyCode, divisionCode, itemNo, merchGroup01–06, created/modifiedFrom/To, paging |
| `/itemDetails` | Item **detail** (SKU level: dims, costs, UPC/EAN/GTIN, prices A–H). **PUT** to update | companyCode, divisionCode, itemNo, itemPkey |
| `/itemImages` | Item image content (base64 + thumbnail128). **PUT** to update | itemNo *(req)*, companyCode, divisionCode |
| `/inventory` | On-hand qty by SKU/warehouse. Equals the per item/warehouse sum of `/inventorytransaction` except 8 pairs and warehouse ANT001 (ColdLion-side, 2026-12-14) | itemNo, warehouseSku, paging |
| `/merchGroupHeaders` | Merch group headers — **the dictionary of what each `mgTypeCode` means, per division** | companyCode, divisionCode, mgTypeCode |
| `/merchGroupDetails` | Merch group values (returns a **plain array**, not a paged envelope). **This is where licensors and properties live** — `mgTypeCode=05`/`06` in CW001/SP001; 22 licensors and 258 properties verified live 2026-07-23. See [`master-data-cutover-scoreboard.md`](master-data-cutover-scoreboard.md) §4. | companyCode, divisionCode, mgTypeCode, mgCode, active |
| `/prepackDetail` | Prepack breakdowns | prepackCode *(req)*, companyCode |
| `/salespersons` | Sales reps | companyCode, salesPersonCode, lastName |
| `/seasons` | Season codes. **⛔ NEVER call this unfiltered — send `divisionCode` every time.** A company-wide call is a confirmed vendor defect: it returns the CW001 record in place of every other division's, so all 13 non-CW001 records (4 SP001, 1 EP001, 8 EH001) are ABSENT while the count still reads 21 of 21. Silent, nothing signals it, and there is no workaround — the data is not in the response at all. Per division: CW001 = 8, SP001 = 4, EP001 = 1, EH001 = 8. Confirmed live 2026-09-03; see [`coldlion-open-questions.md`](coldlion-open-questions.md) §5. | companyCode, **divisionCode (always send it)**, seasonCode |
| `/pickticket` | Outbound pick transactions | createdFrom/To, transactionDate, minTransactionNo |
| `/receiving` | Inbound receipts — **EDI 943 records only; returns nothing for EDGEHOME (verified 2026-11-18 and 2026-12-07). Do not use; receipts come from `/inventorytransaction`.** | createdFrom/To, transactionDate, minTransactionNo |
| `/inventorytransaction` | **Inventory ledger** (added for us 2026-12): one record per stock movement line — `Receive`, `Receive-REV`, `Invoice`, `Invoice-REV`/`INV-REV`, `Transfer`, `ADJ`, `PHYSCOUNT`, `RECADJ`, `DISPOSAL`, `IMPORT`. Append-only (corrections are reversal records sharing `invTransFkey`); `inventoryQty` signed by stock direction (invoices negative); receipts carry `prodReferenceNo` (our Dxxx), `prodOrderNo`, `prodDetailFkey`, `containerNo`, `vendorCode`; invoices carry `invoiceNo`, `salesOrderNo`, `customerCode`, `poNumber`. Paged envelope, sorted by `pkey`, `size` up to 1,000. **Returns UCI rows too: filter `companyCode = EDGEHOME`.** Full history to 2019-07-02. Loaded nightly by designflow-data-syncing into `coldlion_inventory_transaction` (`plm` / `dflow_prod`). Business meaning: [`business-rules/erp-orders-and-source-meaning-part-2.md`](business-rules/erp-orders-and-source-meaning-part-2.md) *The inventory-transaction ledger*; technical reference: [designflow-data-syncing `docs/coldlion-inventory-transactions.md`](https://github.com/popcre/designflow-data-syncing/blob/develop/docs/coldlion-inventory-transactions.md) | `minPkey` (inclusive cursor — use for increments), `fromDate`/`toDate` (on `transactionDate`), `itemNo`, `page`, `size` |
| `/proddetails` | Production order detail | companyCode *(req)*, prodOrderNo *(req)* |
| `/prodtracking` | Production tracking | prodOrderNo, created/modifiedFrom/To |
| `/order` | **POST** — insert a sales order | body = `OrderHeader` (with `OrderDetail[]`) |
| `/prodHistory` | **Purchase history** — orders we placed with factories, one row per production-order line × prepack component (133 fields incl. `prodLineSeq`). **Not paged; 7-day window cap.** See [`coldlion-history-endpoints-shape.md`](coldlion-history-endpoints-shape.md) | companyCode *(req)*, fromDate *(req)*, toDate *(req)*, prodOrderNo, stageCode |
| `/orderHistory` | **Sales history** — orders customers placed with us, one row per sales-order line × prepack component (59 fields). **Paged (size max 200). The 7-day start-window cap is gone (2026-10-16 probe; a 2019-01-01..2099-12-31 window was accepted).** See [`coldlion-history-endpoints-shape.md`](coldlion-history-endpoints-shape.md) | companyCode *(req)*, fromDate *(req)*, toDate *(req)*, divisionCode, salesOrderNo, createdFrom, createdTo, modifiedFrom, modifiedTo (header timestamps, 2026-10-16) |

> **Matching rule (Settled, Albert, 2026-10-09):** link production to sales by the customer PO number (`customerPONo`/`custPONumber` = `poNumber`, same customer), **never** by `salesOrderNo`. See [`business-rules/erp-orders-and-source-meaning.md`](business-rules/erp-orders-and-source-meaning.md).

> **There is no Licensor or Property list endpoint.** Verified live 2026-09-07:
> `/licensors`, `/properties`, `/royalty` and similar all return **404**. Licensors and
> Properties are merchandise-group values and come from `/merchGroupDetails` with
> `mgTypeCode=05`/`06` in `CW001`/`SP001`, as the row above says. Reaching for a
> non-existent licensor endpoint is what led one analysis to read `royaltyCode` as the
> Licensor and invalidate a whole population count — see
> [`business-rules/unmapped-licensor-population.md`](business-rules/unmapped-licensor-population.md).

**Read vs write:** all pulls are read-only GET **except** `PUT /itemDetails`, `PUT /itemImages`,
`PUT /items`, and `POST /order`. The import only needs GETs. Any write path (pushing data
back into the ERP) requires explicit sign-off before use.

> **`PUT /itemImages` is update-only — it cannot create images** (verified live 2026-07-15).
> The body is an `ItemImageDTO` with `resourceContent`/`thumbnail128` as raw base64 JPEG
> (no `data:` prefix). The server locates the row to update by **`itemNo` + `colorCode`**
> (`pkey`/`resourceId` are optional — a PUT with no `pkey` still updates the matching row).
> - PUT matching an existing `(itemNo, colorCode)` image → `200`, swaps the bytes.
> - PUT for an item with **zero** images, **or a new `colorCode`** (no matching row) →
>   `500 InvalidDataAccessApiUsageException: "Target object must not be null"`.
>
> So you can neither seed an item's first image **nor add a second image (new colorCode)**
> through the API — both need a pre-existing row created elsewhere (the ERP UI). There is
> **no POST/insert and no DELETE** for images; existing images can only be overwritten,
> never cleared. Also note: a successful PUT does **not** bump `modTime`/`modUser`, so those
> can't be used to detect API-driven image changes.

## Which items have images? (the efficient pattern)
- `/items` returns a **`hasImage`** flag per item (`"Y"`/`"N"`). One paged sweep of `/items`
  = the full have/don't-have image map. Cheap.
- `/itemImages` is **per-item** (needs `itemNo`) and returns the actual bytes; an empty array
  `[]` means no image. Only call it for `hasImage="Y"` items — do **not** loop it over the
  whole catalog to discover coverage.

## Existing Coldlion sync already running (do not duplicate)
GCP project **`lithe-breaker-323913`** (the DesignFlow/PLM project), region **us-east4**,
runs 6 daily Cloud Scheduler jobs that pull Coldlion → Cloud Run service `popcre-sync-prod`
→ **dflow's Cloud SQL** (dflow does not use Supabase):

| Job | Target path | Schedule (cron) |
|---|---|---|
| `getexternalcustomer` | `/getExternalCustomer` | `0 2 * * *` |
| `getexternalvendor` | `/getExternalVendor` | `0 2 * * *` |
| `getMerchgroupDetailFromCL` | `/getMerchgroupDetailFromCL` | `0 2 * * *` |
| `syncPrepackAssociations` | prepack associations | `0 2 * * *` |
| `getprodorderheader` | `/getProdOrderHeader` | `0 1 * * *` |
| `getprodorderdetail` | `/getProdOrderDetail` | `30 1 * * *` |

Also since 2026-12-14: Cloud Run **job** `popcre-item-header-sync-prod` (2:00 AM America/New_York) runs the one nightly ColdLion refresh — item headers, item details, seasons and the `/inventorytransaction` ledger — see [designflow-data-syncing `docs/nightly-coldlion-job.md`](https://github.com/popcre/designflow-data-syncing/blob/develop/docs/nightly-coldlion-job.md).

**Implication for shared-db:** dflow already ingests customers, vendors, merch groups,
prepacks, and production orders into its own Cloud SQL — a *different* destination from our
Supabase import. It does **not** sync `items` / `itemDetails` / `inventory` / `itemImages`
— the item catalog and images are the gap our Supabase pipeline fills. Reuse
`popcre-sync-prod` only as a reference for cadence/endpoint choice, not as our loader.

## Merch groups — the complete division matrix (live, 2026-07-23)

`GET /merchGroupHeaders?companyCode=EDGEHOME` returns **37 rows** (one page, paged envelope)
and is the **only** authority on what a `mgTypeCode` means. Decoded in full so no session has
to re-pull it just to orient:

| `mgTypeCode` | CW001 | EH001 | SP001 | EP001 |
|---|---|---|---|---|
| `01` | Type | Type | Type | Type |
| `02` | Sub-Type | Sub-Type | Sub-Type | Sub-Type |
| `03` | Sub-Sub-Type | Sub-Sub-Type | Sub-Sub-Type | Sub-Sub-Type |
| `04` | Size | Size | Size | Pages |
| `05` | **Licensor** | Big Theme | **Licensor** | Product Line |
| `06` | **Property** | Little Theme | **Property** | Product Type |
| `07` | Style Guide | Art Type | Style Guide | Character |
| `08` | Art Source | Art Source | Art Source | — |
| `09` | Artist | Artist | Artist | — |
| `10` | Demographic | Demographic | Demographic | — |

**Never hardcode `05` = Licensor.** It is only true in CW001 and SP001. `EP001` has no
licensor/property concept at all, and `EH001` calls the same slots Big/Little Theme.

### `/merchGroupDetails` — response shape

Returns a **plain JSON array**, *not* a paged `{content:[...]}` envelope. This is the one
endpoint that breaks the paging convention documented above; code that assumes `.content`
will silently read `undefined`.

Fields on every row: `createdTime`, `createdUser`, `modTime`, `modUser`, `companyCode`,
`divisionCode`, `mgTypeCode`, `mgCode`, `mgDesc`, `itemNoCode`, `mgCategory`, `mgCode2`,
and `active`. The field was observed live on 2026-08-20 and Albert confirmed on 2026-08-24
that active/inactive values are functioning and exposed by the API. It feeds typed
`source_active` in `plm.erp_licensor` and `plm.erp_property` (PR #1432).

### Current identity rule — vendor-confirmed 2026-09-10

An explicit read of `active=Y` and `active=N` for `companyCode=EDGEHOME` returned 1,384
rows: 1,376 active and 8 inactive. The legacy four-field projection
`(companyCode, divisionCode, mgTypeCode, mgCode)` yielded 1,038 distinct combinations,
with 181 combinations containing multiple `mgCategory` values and 346 additional rows
that would not fit that projection. Including `mgCategory` yielded 1,384 distinct
five-field combinations.

JamieLynn confirmed that `mgCategory` must be included: rows that share the old four
fields but differ by category are separate ColdLion records. The current five-field
identity is therefore `(companyCode, divisionCode, mgTypeCode, mgCategory, mgCode)`;
the old four-field interpretation is historical and must not be used to merge or discard
rows. The 346 extra rows are not duplicate payloads: they are category-scoped records
that the old identity could not address separately.

She also explained that MG01–MG03 are the new codes and standards implemented in early
2025. Code values may recur across categories, but should be unique within the applicable
division/category. Division and `mgCategory`, together with MG01, constrain which MG02
and MG03 values are valid. This is why a code that looks repeated is not automatically a
duplicate: its category branch gives it business meaning.

The exact `mgCode` reuse rule still needs clarification. JamieLynn also only believes the
placeholder rows came from a sheet provided to Brian and does not believe they are used;
that is not enough evidence to filter them from a loader. The public repository records
only aggregate evidence; raw licensed values remain private.

Live counts and samples, CW001 (2026-07-23):

| Query | Count | Samples |
|---|---|---|
| `mgTypeCode=05` (licensor) | **22** | `1P` = TOEI - ONE PIECE, `AA` = AARDMAN ANIMATIONS, `CB` = CARE BEARS, `CC` = COCA COLA |
| `mgTypeCode=06` (property) | **258** | `1P` = ONE PIECE GENERAL ART, `3P` = C3PO, `55` = SHREK 5, `75` = PEANUTS 75TH ANNIVERSARY |

Three structural limits, all confirmed by field inspection rather than assumed:

- **No parent-child link.** A property row carries *no* licensor reference of any kind.
  In the historical 2026-07-23 sample, `mgCategory` was empty and `mgCode2` merely
  repeated `mgCode`. The current 2026-09-09/10 read shows populated category values on
  many detail rows, so the older emptiness finding is historical rather than current
  proof. The licensor→property relationship exists **only in dflow**.
- **Lifecycle is explicit.** `active` is the normal ColdLion lifecycle input for licensors and
  properties. Synchronization abstains where division copies conflict, identity is ambiguous, or
  a signed entitlement schedule / explicit owner ruling has higher authority.
- **`mgCode` collides across entity types within a single division.** Live proof in CW001:
  **`1P` is both a licensor (TOEI - ONE PIECE) and a property (ONE PIECE GENERAL ART).**
  Any key must be `(divisionCode, mgTypeCode, mgCode)` — **never `mgCode` alone.** This is
  sharper than the previously documented `FR` case, which at least spanned two systems.

Cutover status and the plan built on this data:
[`master-data-cutover-scoreboard.md`](master-data-cutover-scoreboard.md).

## Key object shapes (from the spec)
- **ItemHeader** (~130 fields): itemNo, itemDesc, divisionCode, seasonCode, merchGroup01–14,
  8 price tiers (itemPriceA–H), retailPrice/sellingPrice/itemCost, dimensions/weight,
  `hasImage`, UDFs, timestamps.
- **ItemDetail** (~150 fields): SKU-level — colorCode/sizeCode, cartons/pallets, UPC/EAN/GTIN/ISBN,
  cost components 1–5, variantSKU, warehouseSKU, prices A–H.
- **ItemImageDTO:** itemNo, colorCode, fileName, fileType, `resourceContent` (base64 byte),
  `thumbnail128` (base64 byte), timestamps.
- **OrderHeader → OrderDetail[]:** customer/bill-to/ship-to, dates, `details[]` line items.

## Reproduce

> **Windows note (verified 2026-07-16 — the previously documented form here did not
> work).** Do **not** use bash process substitution for the env-file:
> `op run --env-file <(echo 'K=op://…')` fails on the Windows dev machines because the
> native `op.exe` cannot read the msys `/proc/<pid>/fd/<n>` path it produces —
> `open /proc/663/fd/63: The system cannot find the path specified`. Write a **real**
> temp env-file instead. The file holds only the `op://` reference, never the secret,
> so it is safe on disk; delete it anyway when done.

```bash
# 1. Write a real env-file (reference only — no secret value in it)
printf 'K=op://vibe_coding/Coldlion ERP API key x5.coldlion.com/credential\n' > /tmp/cl.env

# full spec
op run --env-file /tmp/cl.env -- curl -s http://x5.coldlion.com/EhpApi/v2/api-docs

# sample pull (customers, first page of 1)
op run --env-file /tmp/cl.env -- \
  bash -c 'curl -s -H "X-API-Key: $K" "http://x5.coldlion.com/EhpApi/customers?companyCode=EDGEHOME&size=1"'

rm -f /tmp/cl.env
```

**If you use the 1Password MCP `op_run` tool instead of the CLI:** do **not** route it
through `bash` on the Windows machines. A bare `bash` there resolves to **WSL**, whose
isolated Linux environment does not inherit the injected Windows env, so `$K` arrives
**empty** and the API answers `400 Missing request header 'X-API-Key'` — which looks
exactly like a broken tool but is not. Use a native child instead:

```
op_run  command: 'curl.exe -s -H "X-API-Key: %K%" "http://x5.coldlion.com/EhpApi/customers?companyCode=EDGEHOME&size=1"'
        env:     { K: "op://vibe_coding/Coldlion ERP API key x5.coldlion.com/credential" }
```

**cmd.exe escaping trap (hit 2026-07-23):** curl's own `%`-placeholders collide with cmd.exe
variable syntax. `-w "%{http_code}"` gets eaten, and the doubled form `%%{http_code}` prints
literally rather than expanding. Don't fight it — write the body to a file and check the
result separately:

```
op_run  command: 'curl.exe -s -m 40 -H "X-API-Key: %K%" "http://x5.coldlion.com/EhpApi/v2/api-docs" -o "%TEMP%\cl.json"'
        env:     { K: "op://vibe_coding/Coldlion ERP API key x5.coldlion.com/credential" }
```

then inspect with a second call (`powershell -c "..."`) — this also keeps large JSON bodies
out of the transcript, which matters: the spec is ~33 KB and a full `/merchGroupDetails`
property pull is 258 rows. Parse with PowerShell `ConvertFrom-Json` rather than dumping raw.

(`command` runs via **cmd.exe** → use `%VAR%`; PowerShell → `$env:VAR`. `op_run`'s `argv`
form is a direct spawn with **no shell**, so `$VAR`/`%VAR%` are not expanded there.
Resolved secrets are redacted from output as `«REDACTED:NAME»`.) The Claude Code **Bash
tool** is Git Bash, which *does* inherit Windows env — a different `bash` than the one
`op_run`'s `argv` reaches. Full write-up: `u2giants/ai-devops` →
`templates/system/machine-atlas.md`.
