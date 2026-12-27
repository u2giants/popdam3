---
summary: OrderList /orders: PopDAM replacement for the legacy Sheet — view, search, filter, edit and create order lines; integration and performance plan pointers.
kind: living
status: current
read-when: changing OrderList or order-line handling
---

# OrderList (`/orders`)

Active loading/Find-performance work is tracked in [`../plan_master_data_orderlist_loading_performance.md`](../plan_master_data_orderlist_loading_performance.md). Read its STATUS table first; do not re-derive or re-plan completed steps.

Open review-finding plans for this page (read each STATUS first): buy-sheet import and Clear tool [`plans/issue-905-buy-sheet-import-hardening.md`](plans/issue-905-buy-sheet-import-hardening.md); Burlington menu and Bamboo Rose sheet [`plans/issue-947-burlington-menu-bamboo-rose.md`](plans/issue-947-burlington-menu-bamboo-rose.md); voided lines on every read path [`plans/issue-918-orderlist-voided-lines-everywhere.md`](plans/issue-918-orderlist-voided-lines-everywhere.md).

PopDAM's replacement for the legacy Google Sheet `OrderList`. Signed-in PopDAM
staff can view, search, filter, sort, edit and create order lines. Linked product
descriptions come from Item Master (`plm.item.description`, then item name),
never the older style-tracker description. Existing licensing/vendor/customer
columns still use their separately named Master Data sources.

PopSG never exposes this page: both the route and the nav item are behind
`!IS_POPSG`, and `src/test/order-list-routing.test.ts` fails if that changes.

---

## Files

| Piece | File |
|---|---|
| Route registration | `src/App.tsx` (protected, `!IS_POPSG`) |
| Navigation entry | `src/components/AppHeader.tsx` (`popdamNavItems`, and `SECONDARY_NAV_LABELS` for compact chrome) |
| Page | `src/pages/OrdersPage.tsx` |
| Grid | `src/components/orders/OrderListGrid.tsx` |
| Row Edit action (the only way into the editor for an existing order) | `src/components/orders/OrderActionsCell.tsx` |
| Create / edit / void dialog | `src/components/orders/OrderEditorDialog.tsx` |
| Customer buy-sheet import (preview + apply) | `src/components/orders/BuySheetImportDialog.tsx`, `src/lib/buy-sheet-import.ts` |
| Link status cell | `src/components/orders/MasterDataLinkCell.tsx` |
| Manual relink dialog | `src/components/orders/MasterDataLinkDialog.tsx` |
| Saved views menu | `src/components/orders/OrderListViewsMenu.tsx` |
| Summary counts | `src/components/orders/OrderListSummary.tsx` |
| Data access | `src/hooks/useOrderList.ts` |
| Pure rules (columns, parsing, matching, query building) | `src/lib/order-list.ts` |
| Types for the `api` view and the RPCs | `src/types/order-list.ts` |
| Tests | `src/test/order-list*.test.ts(x)` |

## Current Google source refresh

**Since December 25, 2026 this runs every night, unattended**, through
`scripts/nightly-sheet-refresh.py` (popcre/shared-db
`.github/workflows/google-sheet-refresh.yml`, 3:40 and 6:40 AM EST). An empty
Google cell erases nothing. Where staff can edit a line field in PopDAM, Google
wins only when Google's own value changed since the last night
(`metadata.google_last_seen`). Lines shared with ColdLion are left alone, a line
whose style or order changed in place is held, and nothing is ever deleted.

The older hand refresh: use `scripts/refresh-google-orderlist-rows.py` and the source-bound dry-run,
independent-review, recovery, identity/fidelity, and live-proof procedure in
[`verification/orderlist-refresh-20261008.md`](verification/orderlist-refresh-20261008.md).
The historical first-import CLI's production replacement refusal remains intact.
Do not delete or merge ColdLion records based on matching PO/style/quantity;
uncertain identities and malformed Google entries stay held on the same issue.

**Latest refresh (2026-11-09, ~8:38 AM EST).** Same CSV export path, run after
the Master Data refresh: 33 new / 58 updated orders, 61 new / 36 updated lines,
1,192 ColdLion lines preserved; 1,038 held (1,022 `shared_coldlion_line`, 8
`blank_quantity_coldlion_overlap`, 8 `new_cross_source_overlap`). A follow-up dry
run predicts zero changes. 25,060 lines live.

**Previous refresh (2026-10-26, ~12:45 PM EDT).** Source: Google `export?format=csv&gid=0`
parsed with Python's `csv` module (multiline cells survive) and padded to 48
columns; the dry run matched the earlier clipboard-acquired data closely (only 42
line updates). Applied 7 new / 5 updated orders, 24 new / 42 updated lines; 562
ColdLion lines preserved. Report field `held_new_lines` (366) is **not** a set of
new duplicates: every one had reason `shared_coldlion_line` — Google rows already
linked to a ColdLion line, so they are left as ColdLion has them (208 identical,
158 assortment pieces). Check `withheld-source.json` reasons before calling them
duplicates. **Prepack trap:** ColdLion's prepack import was keeping one item per
prepack line, so the Google refresh inserted the 24 missing components (POs
62011865, 62012009–62012012). They were deleted again the same day (backup kept
privately) to avoid duplicates once the prepack import fix backfills them. Until
that fix landed (shared-db #4823, 2026-10-26). The refresh now also holds a new
Google line with a blank quantity whose PO + style already exists in ColdLion
(reason `blank_quantity_coldlion_overlap`); the 4 older blank-quantity Google
duplicates on PO 62011483 were deleted (backup kept privately). A dry run after
both changes inserts nothing.

## Google-only orders (owner rules, 2026-11-09)

Albert, 2026-11-09, on why an order can be in Google OrderList but not in
ColdLion. These are legitimate, not data errors:

1. **No customer order yet.** "Sometime we have not received the official order
   from the customer (which is what goes into Coldlion), the salesman manually
   puts the order details into orderlist because we're in a rush and we want to
   get started in production while sales and the buyer hammer out some details."
   Such orders can be factory-confirmed (`Confirmed CRD`, `Confirmed Booking`)
   with a blank Customer PO. Example (Yuchen, 2026-11-10): Dollar General's
   official PO usually arrives 1–2 months after production starts. Burlington
   D3722–D3730 (Albert, 2026-11-10) are the same case: official POs not received yet.
2. **Not confirmed with the factory.** "Some production orders are not confirmed
   with the factory yet, we are hammering out details or further negotiating
   price."
3. **Production PO not entered yet.** "Some, yuchen is in the process of creating
   the production orders, he just hasn't gotten to it yet." (Typically `Creating
   PO`.)

Therefore Google-only OrderList lines must be kept, not deleted, and later
merged with the ColdLion line once it arrives (owner merge ruling 2026-10-22).

**Production orders with no sales order (fixed 2026-11-10):** ColdLion
production orders that have no linked sales order yet
(`coldlion.prod_history_line.sales_order_no = 0`, no `cust_po_number`) used to
appear in OrderList only from Google — e.g. Amazon D3678 (ColdLion production
order 24377), D3690, D3695 and Lidl D3651, which made it look as if ColdLion had
lost them. The hourly ColdLion writer now links each such production line to
the Google line with the same production reference (`prod_reference_no`, the
D-number) and SKU, so the row shows as ColdLion-backed with no duplicate
(shared-db [PR 6001](https://github.com/popcre/shared-db/pull/6001)). Several
Google lines for one reference + SKU pair only on equal quantity; anything
ambiguous stays Google-only. When the customer's sales order arrives later it
merges onto the same row. Lidl orders split across distribution centers are
entered manually by ColdLion (Yuchen, 2026-11-10).

### Bulk (HFC) vs distro orders (owner rule, 2026-11-10)

Albert, 2026-11-10: "a 'distro' order (broken down by DC) replaces a bulk
(sometimes called HFC) order." A customer such as Lidl may first issue one bulk
order, which the salesman enters in Google as a single production line (often
with no customer PO or quantity). It later issues a distro order: one customer
order per distribution center, entered in ColdLion. The distro orders **replace**
the bulk order; they are not additional goods.

Required OrderList behavior:

- When ColdLion distro orders arrive for the same customer, production reference
  and styles as a Google bulk line, the distro lines become the live lines. They
  carry the bulk line's production order number (e.g. D3651) so production
  tracking stays together.
- The Google bulk line is retired (kept for history with a link to its
  replacements, never hard-deleted) and excluded from totals, so goods are not
  counted twice.
- This is one bulk line to many DC lines. It is separate from the one-to-one
  merge rule of 2026-10-22.

Live examples (2026-11-10): D3651 (Google bulk; styles VDC83DYMM14–17) replaced
by ColdLion sales orders 7128093/7128094/7128095 (342/797/336 per style). D3533
(VDC83DYMM12–13) replaced by 7127982/7127989/7127994.

**Applied (2026-11-10, shared-db [PR 6018](https://github.com/popcre/shared-db/pull/6018)).**
The hourly ColdLion writer, after the one-to-one merge, pairs each ColdLion
sales-order line with the Google line whose header number equals the line's
ColdLion production reference and whose SKU matches. When exactly one such
Google line exists and its customer PO is blank (or two or more sales orders
match), the distro lines move under that D-number and the Google line is voided
with the reason "Replaced by distro…", linked to its replacements in
`metadata.orderlist_replaced_by_distro`, and shown struck through. Anything
ambiguous stays as it was. The first run also covered D3541 (Lidl) and D3248 and
D3305 (Walmart), which match the same pattern. Google lines for the same styles
with no D-number (e.g. sheet row 12212) are not keyed by reference and stay.

## Customer buy-sheet import (Burlington HFC, 2026-11-10)

Burlington sends a "PURCHASE ORDER WORKSHEET - DOMESTIC" bulk buy (HFC /
up-front production) 1–2 months before its official PO. On `/orders`,
**Burlington → Import buy sheet (HFC)** lets any signed-in user upload it instead of hand-typing
the buy:

1. Choose the Burlington `.xlsx`. The browser reads the sheet (`src/lib/buy-sheet-import.ts`) and
   shows styles and unit totals per delivery.
2. **Preview** calls `public.import_dam_buy_sheet(..., p_apply => false)`
   (shared-db [#6008](https://github.com/popcre/shared-db/issues/6008)) and lists
   every line as New / Updated / Unchanged / Held, plus styles not linked to
   Item Master. Nothing is written.
3. A pack that matches no existing order shows as Held with a Master SKU box.
   Type the master SKU (assortment #) JamieLynn assigns and press Preview again.
   No PO # is needed (production POs are written later, owner process 2026-11-16).
4. **Import** applies the same call with `p_apply => true` in one transaction
   and records who, when, the raw sheet (every cell, formulas as text), the
   parsed lines and the result in `dam.order_buy_sheet_import`.

**Sheet reading.** Item columns are found by content (on the sample the row-11
headers sit one column off the data): the Complex Pack ID column, and the POP
style column is the one where every item row is a style code (column H).
Deliveries are the `DELIVERY #n` blocks of five columns; the ex-factory date is
the block's "12/20 X FACT" cell (year = the first not long past). The sheet's
quantity cells are formulas saved without results, so the worksheet's rules
are re-applied: prepacks carry down a complex pack, units = prepacks × qty in
each prepack, case pack = the pack's pieces per prepack in that delivery. The
sample gives 14,400 / 11,400 / 4,800 units for 12/20, 12/30 and 12/10.
Burlington-only logistics fields (ship from/to, preticket, buy type, …) have no
OrderList column; they stay in the stored raw sheet.

**Identity and matching (database function).** One line per customer + style +
delivery date. A line created or claimed earlier is found by its own
`popdam_buy_sheet` source ref, so a re-upload never duplicates. Otherwise exactly one active line of that customer, style and start
ship date (for example the Google line on D3722) is claimed: quantity and case
pack are set, its Google refs stay. Held instead: several candidates, a line
whose official PO is already on it from ColdLion, a voided line, or a new pack
without a master SKU. Customer PO and status are left as they are (blank /
the order's status until the official PO). Item links use the exact unique
style-tracker bridge rule of the OrderList editor; others are reported.

**Revised sheets are stopped (owner rule 2026-11-10).** Burlington's sheet is
entered only after the buyer commits and is almost never revised afterwards, so
revisions are not handled. A line that would change or add to an order an
earlier buy-sheet upload filled shows as "Revision"; the screen shows a stop
message, Import stays disabled, and the database refuses the whole sheet
(shared-db PR 6026). An identical re-upload shows "Unchanged". Business rule and
the Fabi → JamieLynn → master SKU process: shared-db
`docs/business-rules/erp-orders-and-source-meaning.md` → *Burlington HFC (bulk)
buy sheet*.

**Official PO later.** The ColdLion intake treats `popdam_buy_sheet` lines like
Google lines: the no-sales-order production link (D-number + style, shared-db
PR 6001) and the automatic merge (customer PO + style, one-to-one, owner merge
ruling 2026-10-22) attach ColdLion to the same row. The Google refresh
(`scripts/refresh-google-orderlist-rows.py`) never blanks a buy-sheet quantity
or case pack when the Google cell is empty. Buy-sheet lines are bulk (HFC)
lines: if Burlington's official POs arrive as per-DC distro orders, the
"Bulk (HFC) vs distro orders" rule below applies to them, not the one-to-one
merge.

**First import (sample 10-20-26, applied 2026-11-10 4:50 PM EST on the live
page).** All 54 style-deliveries matched exactly one existing Google line:
D3722–D3726, D3728–D3730 and D3733–D3736 (D3727 is a Ross order). Result: 54
updated, 0 new, 0 held, all linked to Item Master; quantities total 14,400 /
11,400 / 4,800 for 12/20, 12/30, 12/10; Burlington line count unchanged; an
immediate re-upload previews 54 unchanged. Recorded in
`dam.order_buy_sheet_import` with the 224-row raw sheet. The first live apply
hit the 8 s API statement limit (rolled back, nothing written); shared-db
PR 6021 made the lookups run once per sheet.
Fixture: `src/test/fixtures/burlington-buy-sheet-2026-10-20.xlsx`; tests:
`src/test/buy-sheet-import.test.ts`.

**Clear my last HFC upload — sandbox only (owner correction 2026-11-16).**
The Burlington menu's third item (`src/components/orders/ClearBuySheetDialog.tsx`,
`public.clear_dam_buy_sheet_import`, shared-db #6476/#6520) undoes the signed-in
uploader's most recent import. It exists only on the sandbox build
(`IS_NON_PRODUCTION_DATABASE`, PR #1033): the item and dialog are absent from
live production, and the database function refuses on production unless
`admin_config.SANDBOX_ENABLED_TOOLS` lists it (a preview-only row; re-add it if
the preview is reset). Live proof: `verification/1033-sandbox-only-hfc-clear/`.


### Burlington Bamboo Rose quote sheet (2026-11-10)

After a buy sheet is imported, the "Burlington → Bamboo Rose sheet" on `/orders` (`src/components/orders/BambooRoseDialog.tsx`) fills Burlington's Bamboo Rose
quote template (`src/lib/bamboo-rose-sheet.ts`). The user picks the blank
template downloaded from the portal; the browser writes columns A–AT of its
first sheet directly in the file's XML (every lookup sheet, dropdown and hidden
formula stays) and downloads the result. Rules come from the sales assistant's
field guide: one PARENT row per pack per delivery (assortment ID from OrderList,
`-MMDD` added when the assortment ships on several dates, pack name
`<parent>-<ending>`, units = prepacks), then one CHILD row per style (units, qty
per prepack, FOB cost, label, NEW when the sheet's BURL style says NEW). HTS
is set from product wording (canvas/gel/glitter 4911914040, framed/glass/molded
4911998000; ColdLion HTS is not readable from the browser) and flagged under
"Please check" for Yuchen. Factory numbers per OrderList vendor are in
`BAMBOO_ROSE_FACTORY`. Carton sizes, weights, materials, inner packs and pallets
are left blank for a person. Verified against the hand-made sheet for the
10-20-26 buy: all 68 rows match (`src/test/bamboo-rose-sheet.test.ts`). A cell
with nothing to write keeps the template's own formula. Buyer and vendor email
are typed once and remembered in that browser.

## ColdLion pack-variant reference

**Case Pack meaning (corrected 2026-10-27, Albert relaying Yuchen):** "It
Should show the total total pieces in the whole carton." For every component of
an assortment, Case Pack is the whole physical carton's piece count (the parent
ColdLion prepack quantity), the same value on every member; cartons are the
parent line quantity divided by it, counted once per physical parent. The
2026-10-26 "pieces of that design per carton" reading is superseded. Canonical
rule and implementation: shared-db
[#4858](https://github.com/popcre/shared-db/issues/4858) /
[PR 4859](https://github.com/popcre/shared-db/pull/4859).

The whole-carton correction is complete and live-verified (2026-10-27): see
shared-db [#4858](https://github.com/popcre/shared-db/issues/4858) and the
[live proof run](https://github.com/u2giants/popdam3/actions/runs/40619858294).

Business meaning and the EDI multiplier caution are maintained in the canonical
[ERP source-meaning topic: Dim Codes, pack variants, and possible EDI multipliers](https://github.com/popcre/shared-db/blob/main/docs/business-rules/erp-orders-and-source-meaning.md#dim-codes-pack-variants-and-possible-edi-multipliers).
For implementation, the current item-detail landing projection omits Dim Code,
while production details retain it. The live API can be newer than the saved
landing snapshot. Reconciliation and live proof remain on PopDAM #527 and
shared-db #4858; do not close them based on documentation alone.

## Automatic column settings

The last-used column visibility, order, width, pinning and sorting are automatically
saved per signed-in user in this browser and restored when the OrderList is
refreshed or reopened. Named saved views remain available independently; applying
one becomes the browser's last-used column layout. Filters are restored only by
explicitly applying a named saved view. A new browser starts with the defaults.

## Database contract

All objects are owned by canonical `popcre/shared-db`. Nothing here may be changed from
this repo.

| Object | Used for |
|---|---|
| `api.dam_order_list` | The one read surface. Security-invoker view joining `plm.production_order`, `plm.production_order_line`, the linked `plm.item`, and Master Data through `plm.style_tracker_item_bridge`. |
| `public.create_dam_order(p_order jsonb, p_lines jsonb)` | Create an order with its lines. |
| `public.update_dam_order(p_order_id uuid, p_order_patch jsonb, p_line_patches jsonb)` | Edit header and line fields. Only keys present in the patch are written. |
| `public.link_dam_order_line(p_line_id uuid, p_item_id uuid, p_match_status text)` | Manual relink to a canonical item. |
| `public.order_list_user_views` | Per-user saved column/filter/sort layouts, unique on `(user_id, view_name)`. |
| `public.style_tracker_rows_with_bridge` | Source of eligible relink candidates. |

**Patch-key trap:** the RPCs accept `status`, while the view exposes
`order_status` and `line_status`. `patchKeyFor()` in `src/lib/order-list.ts`
does the translation. Sending a key outside the RPC's allow-list fails with
`42501` (HTTP 403), so this is a hard contract, not a preference.
`ordering_company` is not an accepted key, so that column is read-only.

## How the page loads data

The list is **not** loaded in full. Measured against the preview database on
2026-08-16 the whole view is about 53 MB (2.2 MB per 1,000 rows x 24,010 rows)
and took roughly 25 seconds to appear. The grid therefore uses AG Grid's
infinite row model and reads 200-row blocks, pushing sort, filter and search
into the database, so results always cover every matching row rather than only
the rows in the browser. First rows now appear in well under a second.

Consequence, deliberate: **Set filters are not offered.** A Set filter lists the
distinct values of the whole dataset, which the browser no longer holds; showing
one would silently filter against loaded rows only. Columns use Text, Number and
Date filters, plus the free-text search box, which searches
`ORDER_LIST_SEARCH_COLUMNS` in the database. The Find box shows a Google-Sheets
style counter ("3 of 12") with up/down arrows; Enter steps to the next match,
Shift+Enter to the previous, wrapping around, and Esc clears the term. The
`find_dam_order_list_row` RPC returns the requested occurrence, its position
and the total match count.

The summary counts (total, linked, ambiguous, not linked) are read as sequential
count queries over the whole dataset, not derived from loaded rows. They start
after visible rows have loaded so they cannot hold up the grid.

**Date authority (October 13, 2026):** **Prod PO Date** is the Production PO
Date in ColdLion; its live header tooltip says “Production PO Date in ColdLion.”
The reviewed source backfill populated 601 previously blank dates and preserved
42 held headers exactly. Missing or ambiguous dates remain blank.

**SO Date** is a separate read-only column for the date ColdLion received the
Sales Order, with tooltip “Date ColdLion received the Sales Order.” Its frontend
is prepared in https://github.com/u2giants/popdam3/pull/377; the shared reader is
merged in https://github.com/popcre/shared-db/pull/4270 but is not yet promoted,
so this column is **not yet published to production**. The bounded reader uses
only exact primary ColdLion source references and one consistent non-null full
source timestamp per Sales Order, displayed in America/New_York. Ambiguous or
missing source dates return blank; reader failure preserves the primary rows and
shows a warning. SO Date is live (October 14, 2026): shared-db version
20261013211042 is in production and the column shows ColdLion SO received dates
with the tooltip **Date ColdLion received the Sales Order.**

**Vendor ID** is a read-only, default-visible column next to Vendor. It reads
ColdLion's business vendor code through the bounded authenticated
`get_dam_order_vendor_ids` reader (shared-db PR #5398), preserving leading zeros.
Only an exact primary SO/line, latest intake production reference, matching
parent/component and unanimous nonblank production-history code can supply it.
Missing or conflicting evidence stays blank. The column is not editable,
sortable, filterable or searched. Reader failures retain the other order data
and show a refresh warning. Older local and named layouts gain Vendor ID beside
Vendor once; explicit saved visibility and position remain unchanged. Delivery
and live proof are tracked on [#634](https://github.com/u2giants/popdam3/issues/634).

**SKU Qty in Assortment** is a read-only, default-visible column next to
Quantity. It means the number of pieces of this SKU in one assortment carton.
The authenticated, bounded reader is in [shared-db PR #4857](https://github.com/popcre/shared-db/pull/4857),
with migration [20261027155655](https://github.com/popcre/shared-db/blob/main/supabase/migrations/20261027155655_orderlist_assortment_quantities.sql).
It prefers a matching order-time recipe; when that is unavailable, it can use
an unambiguous current ColdLion recipe, shown with a **current recipe** label.
Unavailable or conflicting sources stay blank. The column does not estimate
from ordered totals or case packs, and it cannot be edited, filtered, sorted, or
searched. Older saved custom views add it after Quantity while preserving any
saved column order or visibility choice. A failed quantity lookup leaves rows
and SO Dates visible and shows its own refresh warning. Release and direct live
verification are tracked on [PopDAM #523](https://github.com/u2giants/popdam3/issues/523)
and [canonical shared-db #4855](https://github.com/popcre/shared-db/issues/4855).

**Default 12-month window (October 15, 2026):** `/orders` shows only orders whose window date is in the last 12 months (New York calendar). The window date is the SO Date, else Sent PO, else Start Ship, else Prod PO Date. Orders with no window date at all stay visible. **Show old** lifts the limit in the same table; **Hide old** restores it. The window is applied in the database view (`api.dam_order_list.order_window_date`, shared-db #4336 / claim #4337), so the row count follows it.

Also live October 14, 2026: the 55 settled source corrections, future production
PO non-reuse enforcement (20261013201822), and Yuchen's 20 special-assortment
pairs shown once under D3682–D3689. Proof is on
https://github.com/u2giants/popdam3/issues/277.

The default view is sorted by newest **SO Date** first, then Import PO #,
Assortment ID and Style # ascending, keeping assortment/prepack components together
within each PO. Missing dates sort last. Adjacent POs use alternating neutral
background bands and a horizontal divider; the former Google/ColdLion source
outlines are removed. Find and review highlights and cancelled-order styling remain. It shows 1,500 rows per page. **Sent PO** remains a separate field. Users can change the sort or page
size, and saved views can restore their own sort.

The grid virtualizes cells, so the browser does not create DOM text for every
off-screen row. Ctrl+F is therefore captured and focuses the page's database-backed
OrderList Find box. Find locates the first match across the full result set,
moves to and highlights that row, and leaves the surrounding rows visible.
Administrators can select rows and use **AI helper** to preview one bulk field/value
update before confirming it. The planner uses `gpt-5.6-luna` with medium reasoning;
the existing OrderList write contract still validates every saved value.

**Visible blocks never request or wait for an exact total** (strengthened
2026-09-11). The earlier row/count split still launched the exact count beside
the row request, while the summary launched four more counts. Under production
load those statements competed and the bounded row query could still fail with
`canceling statement due to statement timeout`. The grid now renders each
500-row block alone and discovers the exact end when the last block is shorter.
See [archived quirk #75](archive/quirks-fixed-history.md#75-signed-in-requests-die-at-8-seconds--never-ask-for-rows-and-an-exact-count-together-fixed-2026-08-26). Do not put a count back on the row-loading path.
Since 2026-10-19 (popdam3#441) the "N shown of N lines" counter follows the
12-month window, Show old and column filters: after the first block renders, the
page starts one separate `fetchOrderListCount` for that view (a short first block
supplies the count directly) and ignores counts from superseded views.

**What the exact count actually costs** (re-measured on production as
`authenticated`, 2026-08-27, issue #100). The original "~2.2 s under RLS"
reading blamed the wrong thing. Every RLS policy on the joined tables is
`using (true)`, so it folds away and costs nothing; a *warm* count is 161 ms.
The cost is **cold-cache sequential IO** — 24,835 shared buffers (~194 MB), of
which 16,943 are a full scan of `plm.style_tracker_item_bridge`, a 132 MB table
holding ~24 MB of live data. That scan happens because the bridge has no index
on `plm_item_id`, the column this view joins it on, and the join cannot be
pruned: the bridge genuinely fans out (24,010 order lines to 24,486 view rows).
The remedy is two indexes in canonical `popcre/shared-db` (issue #1657), which drop the
cold read substantially. **When measuring this again, look at `buffers`, not at
RLS.**

**Resolved, verified on production 2026-08-30** (shared-db #1657 and #1722).
Both large tables are now Index Only Scans and the bridge does zero heap
fetches: the exact total costs **107 ms cold / 52-76 ms warm**, reading **969
buffers (~8 MB)** where it once read 24,835 (~194 MB). That is ~1.5% of the 8 s
`authenticated` ceiling. The visible-row path stays count-free regardless, so
whole-list work cannot delay or kill a bounded block.

**No-role timeout resolved and verified on production 2026-09-16**
(shared-db #2988, migration `20260916033914`). Customer and vendor display
names now come through two narrow, non-exposed directory views instead of
re-running the role-dependent Customer/Vendor policies for every directory row.
The main OrderList view remains security-invoker, anonymous access stays denied,
and direct Customer/Vendor access is unchanged. The same first 500 rows took
105 ms as Albert and 121 ms as Yzhou's no-business-role identity, with identical
row/name digests, no missing linked names, and 1,927 warm buffer hits for each
identity (down from Yzhou's measured 58,527 before the repair).

## Master Data rules

- An order line points at a canonical `plm.item`. Master Data is reached through
  the style-to-item bridge. There is no second link to `style_tracker_rows`.
- Column colors mirror the Google OrderList: blue is user input, light gray is
  automatic/linked output, and dark gray is derived/helper output. Import PO #
  is entered only when creating an order and is immutable afterward.
- When a line has no link, the Master Data cells fall back to the immutable
  import snapshot and are labelled `at import`. A snapshot value is never shown
  as if it were current product truth.
- Rows needing a human decision (ambiguous, or unlinked with a Style #) are
  highlighted and named in the Master Data Link column.
- A manual relink offers only exact, catalog-eligible candidates: the normalized
  Style # must match exactly (trim + case-fold only, never fuzzy) and the Master
  Data catalog must match the line's Licensed/Generic value. Manual links are
  saved with match status `manual`.
- A relink always writes `manual`, in both directions. There is no UI path back
  to `matched`, so re-pointing a line at the item it already had still changes
  its status. That is deliberate: a human decision stays visible as one.
- A missing Licensed/Generic on a line does not block a unique relink
  (2026-10-27, [#526](https://github.com/u2giants/popdam3/issues/526)). When ERP
  intake omitted the discriminator but the normalized Style # resolves to exactly
  one bridged item in exactly one Master Data catalog, setting that catalog on the
  line through `update_dam_order` and then linking through `link_dam_order_line`
  is contract-legal. One item in both catalogs, or multiple items, stays
  ambiguous. Repair outcome: 61 + 612 lines restored; the remaining unlinked lines
  have no decidable candidate, and the 10 ambiguous lines on legacy PO D0623 were
  ruled disregarded by Albert and set `not_applicable`.

## Editing rules

- Only the Google sheet's blue inputs are writable: Customer (canonical picker),
  Order Person, Order Type, Customer PO, Assortment ID, Style #, Order Depth,
  Quantity, Case Pack, Ship To, Start Ship, and Cancel. Automatic and helper
  fields are blocked in both the grid and the database RPCs (shared-db #1772).
- Licensed/Generic is a guarded matching override for resolving ambiguous Style
  # links; it is not presented as a normal blue input.

- **Editing an existing order** starts from the pencil in the pinned Edit column
  on each row. The editor dialog was previously reachable only through **New
  order**, which left `mode: "edit"` as dead code and made the whole edit and
  void path unreachable (fixed 2026-08-26, issue #99).
- **There is no delete.** A correction voids the order: `update_dam_order` takes
  `{"voided": true, "void_reason": "..."}`, which stamps `voided_at`/`voided_by`
  and keeps the record. The dialog requires a reason and asks for confirmation,
  and offers **Restore** on an order that is already voided.
- **`api.dam_order_list` does NOT filter voided rows out.** A voided order stays
  in the grid and must therefore be *rendered* as voided — struck through, faded,
  with a ban icon in the Edit column — or a cancelled order reads as a live one.
- **`order_voided_at` is not a grid column, so it must be named explicitly in
  `ORDER_LIST_SELECT`.** That select list is built from the grid's columns plus a
  short list of extras; a field the grid needs but never displays is invisible to
  it otherwise. Leaving it out made voiding write correctly while looking like
  nothing happened. A test pins it in place.
- **An unreadable value is refused, never written as null.** `parseOrderDate` and
  `parseOrderNumber` return `null` both for "the user cleared this field" and for
  "this text is not a date/number", so typing `not-a-date` over a real date used
  to ERASE it and report "Order saved" — silent data loss with a success message,
  reproduced against production on 2026-08-26. `coerceFieldValueStrict` now
  throws on non-empty input it cannot parse, naming the column; the grid turns
  that into a toast and rolls the cell back. Clearing a cell to empty still
  writes `null`, because that is a real edit. **Any new write path must use
  `coerceFieldValueStrict`, not `coerceFieldValue`.**

## Permissions

Read and write follow the collaborative Master Data model: any signed-in PopDAM
user can read and edit. There is no delete; corrections use status and void
fields so history survives.

## Find behavior

OrderList Find keeps the grid's active filters and sort, then asks the shared
database for the first matching row and its position in one bounded lookup. The
grid loads the normal destination block and highlights the match with nearby
rows still visible. It does not download the full list or scan IDs in the
browser. A temporary fallback exists only if a just-deployed server genuinely
does not yet expose the lookup; permission, validation, timeout, and database
errors stay visible instead of being hidden.

> **Settled by the owner, 2026-08-26.** Albert Hazan ruled that **everyone
> signed in should be able to see OrderList data**. The four OrderList tables
> carry `USING (true)` SELECT policies for `authenticated`, which already match
> the ruling, so no policy change was required — read access is now a deliberate,
> approved decision rather than an unreviewed default. Writes remain restricted
> to `plm_admin_write` (administrator role). This closes open question 2 in the
> shared-db plan `plan_popdam_order_list.md`.

## Verification (2026-08-16, preview `rjyboqwcdzcocqgmsyel`)

Checked in the real app, signed in, against the preview database:

- 24,010 lines listed, first rows visible immediately;
- free-text search `NCV3SP1` returned 23 rows from the database;
- column filter `Style # contains BFC02GABB` returned 1 row of 24,010;
- a cell edit saved through `update_dam_order` and was confirmed in the database,
  then reverted the same way (PO Status became read-only in shared-db #1772);
- a manual relink of a licensed line saved through `link_dam_order_line` and the
  whole-dataset counts moved to `Linked to Master Data: 1`;
- a saved view was created (60 columns of state) and deleted;
- Columns panel, compact width (900px) and the PopSG exclusion all behave.

## Verification (2026-08-26, production `qsllyeztdwjgirsysgai`)

Checked in the deployed app at `dam.designflow.app/orders`, signed in as an
administrator, at build `47a42e92`:

- **24,486 shown of 24,486 lines · Linked to Master Data: 24,473 · Ambiguous: 0
  · Not linked: 0**; page 1 of 245 at 100 rows per page;
- Master Data descriptions render live on every row (no `at import` fallback);
- no console errors beyond the pre-existing AG Grid trial-licence notice.

## Human pass over the write paths (2026-08-26, production, issue #99)

Every write path was exercised against live production orders, signed in as an
administrator, and every change was reverted. The database confirms production
was left exactly as it was found: 3,212 orders (0 voided), 24,010 lines
(23,997 `matched`, 13 `not_applicable`), 0 saved views.

| Path | Result |
|---|---|
| Cell edit | PASS — saved, persisted across reload, reverted; one order and one line touched |
| Order editor dialog on an existing order | PASS — after adding the row Edit action; prefilled correctly, saved, reverted |
| Create an order | PASS — created, then voided, restored, voided again, and finally removed so production carries no test data |
| Void / restore | PASS — reason required, confirm step, row renders struck through, Restore clears `voided_at` and the reason |
| Manual relink | PASS — offered exactly one candidate (the exact Style # in the line's own catalog), wrote `manual` without changing `item_id` |
| Saved views | PASS — created, survived reload, restored the exact column layout, deleted |
| Error honesty (failed save) | PASS — a forced 503 produced a toast and a visible rollback; nothing was written |
| Error honesty (unreadable input) | **FAILED, then fixed** — see the coercion rule under *Editing rules* |
| PopSG exclusion | PASS — no Orders nav item; `sg.designflow.app/orders` renders the app 404 |
| Deep paging | PASS — page 26 of 245 (rows 2,501-2,600), total held at 24,486, zero failed requests |

Three defects were found and fixed in the same pass: the editor was unreachable
for an existing order, there was no way to void, and unreadable input silently
erased the field it was meant to change. All three are described under
*Editing rules*.

Two measurement traps cost time and are worth knowing:

- **AG Grid virtualises columns horizontally.** Reading `.ag-header-cell-text`
  shows only what is on screen, so a restored saved view looks wrong when it is
  right. Scroll the grid end to end, or read the column state, before concluding
  anything about which columns are visible.
- **Pinned columns live in a different DOM container.** `PO Status` and
  `Import PO #` are pinned left, so they are not inside
  `.ag-center-cols-container`; a row reader that only looks there finds nothing.

The earlier intermittent first-block timeout for no-business-role users is
resolved by shared-db #2988. Keep the block count-free and preserve the narrow
directory-view contract; restoring per-row Customer/Vendor role checks would
reintroduce the production failure.

## Current data state

**Production linkage after the 2026-08-28 Master Data refresh.** `plm.item` holds **19,362** items
loaded from ColdLion through `plm.import_item_master_data`; the style-item
bridge carries `plm_item_id` on 14,732 rows; and
`public.relink_dam_order_lines_bulk()` linked **23,997 of 24,010 order lines**
with zero ties and zero no-candidates. The 2026-08-28 workbook refresh removed
the current style records behind 10 previously linked order lines; those stale
links were deliberately cleared and now show as unmatched instead of displaying
obsolete Master Data. Production therefore has 23,987 linked lines, 10 unmatched
lines, and 13 `not_applicable` lines with no SKU. Link integrity was checked:
zero linked order items are absent from the refreshed Styles bridge.

The import-snapshot fallback now applies to the 10 unmatched historical lines
and remains necessary when a new order arrives before its item does.


## Native Sheets integration delivery (2026-10-09, issue #281)

**Status: backend installed, source inputs loaded, and PRs #282–#289 merged. Current release `9883315` is live; publish `37986360726` and CI `37985400880` passed. The served bundle SHA-256 is `574bdff6df39c7533993996c591b04c8133e62e82b3e25626f29a5258c8c46fb`; focused administrator/viewer refresh checks passed. Native workflow `37987001226` passed 90 checks across both roles (checks-label manifest SHA-256 `708b9395e8e6e054372a7c9b7a7bb73b03f0ce3448df2acec338b447586eb0e1`), with verified schema, type and live artifacts. Shared-db #4111 and PopDAM #275 are closed. The #275 administrator/viewer UI proof passed 53 checks; report `coldlion-owner-link-proof.json`, SHA-256 `fd33979beb4abe88c0a5eb969b58ec7b679ebffda9f227d63b1bfb9b6d7a219f`. The 3 target Find IDs matched indexes 2,000, 2,558 and 7,785; 500-row reads at offsets 2,000, 2,500 and 7,500 displayed all 6 canonical descriptions. There were zero write attempts and browser errors; issue evidence is comment 6089001259. #281 is closed after reviewed documentation landed. Earlier failures and prior-release acceptances below are historical.**
Application acceptance stays on
[u2giants/popdam3#281](https://github.com/u2giants/popdam3/issues/281); the
shared backend contract is [popcre/shared-db#4111](https://github.com/popcre/shared-db/issues/4111).
The application merged as PR #282 at
`3000b7e04bd6864bc9bef699abc6b84e02f64661`. Production backend run
`37951612832` passed with the unchanged migration SHA-256
`bbe83b7db3ac4eb67a1468da83f32d1d9a5a75695decdf09a2957bcf6b31e590`, bounded
catalog verification (56 checks), and 9 behavior checks. The hosted-preview
rollback acceptance passed administrator, viewer, and anonymous checks,
including edits and clears; all fixture mutations were rolled back.
The subsequent OrderList Find repair merged as PR #283 at
`709450766d9ddf2e7944db1aaa916a188e3cac75` (reviewed source head
`9e4a005aba239253fd9ab2c7435b755a2cf9e37e`). Full CI run `37958015493`
passed 80 files / 496 tests plus one existing skip; the build passed. Frontend
publish run `37958305346` succeeded; at that release, production served build
token `7094507`, asset `index-U3ZqunIC.js`, bundle SHA-256
`9fd6875ad97cbc7cdf44e033a54d3d26b88532058a8c8a3fe6f55014a508ae8e`, image
digest `60d6eb3237d360f1fb90d8b7b5884ae8de92e6c1871c636d606772f766b6ace5`.
Historical pre-PR #284 administrator/viewer same-row acceptance passed 93
checks (47/46); report
`acceptance-report-7094507-attempt2.json` SHA-256
`0fccf979a10fc39fa61ea9cbb12eef45ac03c824388510518a4f0dd1b68dac73`. Find
passed for both roles: current at offset 0 and far rows at offsets 10,380 and
6,839 matched the exact RPC ID, bounded GET row, and visible grid row. Report
`orderlist-find-final-diagnostic-attempt6-7094507.json` SHA-256
`86b3cb643eb5740f7ae3c6e680b53d35d533c746a3d532f0407b4d0c01378977`.
Original controls passed for both roles; report
`existing-capabilities-attempt7-7094507.json` SHA-256
`0b87513183fa5435225623a76fcd00db99144b28af961f3d01c4b4c56752464d`.
Styles Find repair PR #284 merged at
`f02b9de2e60a317aaf5136c77957b1639b9274b1` (1:11 PM EDT); its exact-head GLM
review approved it (report
`glm-final-check-20261009T165439-2485646-28136.md`). CI run `37964251577` passed 81 files / 497 tests plus one
existing skip. Publish run `37964512337` succeeded at 1:15 PM EDT; that release
served token `f02b9de`, asset `assets/index-BGe0FYew.js` (SHA-256
`b48e4cafceb7113365782c2398707e029f2332ce5fe900ff349a2d4af6c9d2c6`), and image
digest `12b5c868d41aa25a8cfbab0f8e38e1037f2e0c519fd52911fd120063eb9dc87a`.
The administrator fixture capture passed; report `fixtures-f02b9de.json` has
SHA-256 `2e1f46649dfe71e95b75f1f6e296145b38b986411b14e40518383e60c5a1782a`.
The acceptance attempt at that point reached 88 of 93 checks before the viewer
License/Styles row timed out. Both roles hit PostgreSQL `57014` on the initial
normal GET for one of four ranges, leaving the grid blank; exact-ID Find reached
its target after loading. This was a failed historical attempt; the current
release proof is recorded below.

PR #285, the deployed-app/production-types proof workflow, merged at
`783f7357a1e407bc3a26859ddb82fa5561220f99` (1:33 PM EDT). Exact-head StepFun
APPROVE is recorded for source `c8f02dc44e8b27a058ec538e10bcd28f0f478110` in
`stepfun-final-check-20261009T172314-2599466-16163.md`. CI run `37966825066`
passed 497 tests plus one existing skip and 19 observer tests. The merged
`.github/workflows/orderlist-integration-live-proof.yml` has four existing-
account GitHub proof secrets configured via protected stdin; no accounts were
created. At that point in the release sequence the workflow had not yet run; its
later guarded result and current remaining actions are recorded below.

PR #286 merged the Licensed loading plan and October 9 measurement baseline as
a documentation-only change (`fb1c800e72d837a937c82e72e86887e18ee3f670`); see
the [October 9 baseline](verification/grid-loading-performance/2026-10-09T1802Z/README.md).

The exact auxiliary source SHA-256
`13bc64585bb5ec26e977fa948e6c59dfcf1b489e463fbe5e6151016ebd36fb4d` was loaded
once in a guarded transaction: 8,257 sample-depth rows, 38 customer suffixes,
and 3,147 tracking rows. A separate read-only production count check matched
those counts. The 71 held tracking exceptions and three duplicate tracking rows
remain excluded. A private identity-only comparison confirmed that all 12
normalized PO identities in #277's held conflicting-order set (79 source rows)
match 12 of the 71 auxiliary tracking holds; the other 59 holds stay excluded
separately. Issue #277 describes 12 conflicting orders and 58
malformed/incomplete rows; it does not own the other missing-reference holds.
No business-row identifiers are repeated here.

The native formula inventory was read from the live workbooks rather than
cached XLSX formula results. The implementation boundary is OrderList,
POTracking and its expanded ItemTracking details, SAMPLE lookup, customer suffix
lookup and the Master Data VendorStatistics import. Master Data OrderLog,
OrderSample and NotSoldIn are internal workbook helpers, not additional
cross-workbook connections. The authority rules belong in the companywide
[ERP orders and source meaning](https://github.com/popcre/shared-db/blob/main/docs/business-rules/erp-orders-and-source-meaning.md)
topic; this document records the DAM implementation and acceptance boundary.

The earlier `f901017` read, Find, loading/retry, screenshot and controls results are historical. Native runs `37978352705` and `37981872323` failed and produced no canonical artifacts; those failures are preserved. Native workflow `37987001226` passed on live `9883315`; its 90-check evidence and verified artifacts are summarized above. Shared-db #4111 and PopDAM #275 are closed; #281 is closed after reviewed documentation landed.

Required serving behavior:

- Item Master supplies product description. Current Master Data supplies
  licensing progress, default/sample vendor, test report, professional photos
  and contractual-sample reorder. For a linked line, a named current Master
  Data field is authoritative even when its value is NULL: NULL displays as
  Unknown and never falls back to an older letter or import snapshot. Conflicting
  or unavailable workflow remains explicitly unknown. An unlinked line may show
  its frozen import snapshot, visibly labelled `at import`; snapshots are
  historical evidence, not current product truth. Item Master description is
  the live description source, with the separately labelled import description
  used only when no linked live description is available.
- POTracking supplies its manual header inputs and documents/payment facts;
  ItemTracking components inherit those header facts. Calculated case totals,
  forecasts, warehouse dates, delays, inspection/SVN and booking identifiers
  remain read-only. Assortment physical-parent quantities are counted once;
  unknown component quantities are never manufactured.
- Administrators can patch only the 24 declared manual PO tracking inputs:
  sent PO and vendor-delivery dates, booking state, ETD, ETA, container booking
  group, MBL, close-tracking flag, agent, CBM, comment, vessel, ColdLion/worksheet
  flags, inspection date/note, six document flags, wire request and payment
  note. Patches are closed-key, validated and dirty-only. Tracking pages are
  bounded to 50 headers; sample-depth and suffix settings, and vendor statistics,
  are bounded to 100 rows. Literal searches, visible errors, periodic/focus
  refetch and successful-save cross-screen refresh are part of the app behavior.
  Reads require sign-in; manual writes are administrator-only, including during
  impersonation.
- The three auxiliary application tables are `dam.orderlist_sample_depth`,
  `dam.orderlist_customer_settings` and `dam.order_tracking_ext`. They hold
  sample-depth settings, customer suffixes and PO tracking extensions; they are
  not canonical Item Master or Master Data. Current depth is keyed by normalized
  style/customer. A positive current value may be cleared to NULL; after a clear,
  the UI shows Unknown while retaining the raw imported value and provenance as
  history. Customer suffix is trimmed, required (1–50 characters), and cannot
  be cleared. Preserve explicit David/Contractual sample overrides.
- VendorStatistics returns purchase-header counts, closed/open counts, latest
  noncancelled sent-PO date and the native 14-month activity window to Master
  Data. ColdLion sales-history placeholders are excluded from purchase tracking.
  This is a read-only reverse summary, not a vendor editor.

The OrderList view preserves its original 78 leading columns and appends 12
read-only diagnostic fields: workflow source, Master Data sample vendor, current
sample depth, case error, assortment parent quantity/cases/key, imported sample
depth and source row, and the three imported test-report/photo/reorder snapshots.
These fields are hidden by default and are neither queryable nor editable through
the grid. Existing OrderList Find, filters, saved views and normal blue-input
edits remain separate from the integration diagnostics.

The loaded auxiliary-source payload contains 8,257 sample bindings, 38 customer
suffix settings and 3,147 exact-matched tracking records from the verified source
digest above. It deliberately excludes 71 held tracking exceptions and three
duplicate tracking rows after the first source match. A private identity-only
comparison confirmed that all 12 PO identities in #277's held conflicting-order
set match 12 of the 71 auxiliary tracking holds by normalized PO identity. Issue #277
describes 12 conflicting orders across 79 source rows and 58 malformed/incomplete
rows; Albert owns those business decisions. The other 59 auxiliary holds remain
excluded separately. The production load used empty destination tables and revalidated canonical PO
IDs/numbers, wrote the exact expected counts in one guarded transaction, and
created private recovery evidence. Canonical Item Master, Master Data rows and
existing PO dates were not seeded or overwritten.

Keep remaining exceptions separate: the owner recorded
`DSMT0MVAV01` → POP (Functional Wall) and `NTSTVSSSS01` → Spruce (Storage) on
[#275](https://github.com/u2giants/popdam3/issues/275#issuecomment-6088735709). The guarded application is committed and read-back verified: all 462 links are present, zero are ambiguous, the three decided rows have the expected divisions, item IDs and served descriptions, and the original 459-row preimage fingerprint is unchanged. The final #275 administrator/viewer proof passed 53 checks and is recorded in [#275 completion comment](https://github.com/u2giants/popdam3/issues/275#issuecomment-6089001259); #275 is closed. The current linked cohort has 23 ColdLion lines across 7 Items with workflow correctly Unknown where Master tracker facts are absent; no records were created.
Issue [#277](https://github.com/u2giants/popdam3/issues/277) holds business
decisions for 12 conflicting orders (79 source rows) and 58 malformed/incomplete
rows; its 12 order identities match 12 of the 71 auxiliary tracking holds. The
other 59 auxiliary holds remain excluded. No source rows are guessed or merged.

Backend application, catalog checks, preview rollback tests, and auxiliary
production load are complete. Prior release `f901017` results are historical.
Live `9883315` focused checks and native workflow `37987001226` passed; shared-db
#4111 is closed. #281 is closed after reviewed documentation landed. Keep #277's conflicting-order
and malformed-row choices separate.

Execution plan: [native Sheets integration](../plan_orderlist_sheets_full_integration.md), with current STATUS. The completed session handoff was retired after successor review.
