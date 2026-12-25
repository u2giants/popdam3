---
summary: "README for ColdLion landing loaders: master/item snapshot sync, production details feed, windowed history sync with completeness proof and refusal rules"
kind: ops
status: current
read-when: running or changing the ColdLion ERP landing loaders
---

# ColdLion landing loaders

Fills the existing ColdLion master, item, sales-history, production-history and
production-detail landing tables from the ColdLion ERP API.

`sync-masters.mjs` takes a complete current-state snapshot and upserts it. It
does not use history windows or the window ledger. It fetches seasons per
division, excludes EP001, and reconciles cleared item merchandise-group slots
without truncating any item table.

Until migration 20261226165404 switches both readers to item dates, every slot is refreshed.
Afterwards, unchanged `coldlion.item_merch_group` slots are skipped (#8158), so the table's `run_id`,
`fetched_at` and `last_seen_at` say when a slot last changed, not when it was last seen. A slot is
present when its item row is: read `last_seen_at` on `item_header` (or `item_detail` for a SKU
slot), or use `plm.coldlion_item_merch_group`, which does this. Every other master table still
moves `last_seen_at` on every run, and the rules that switch off absent items, vendors and codes
depend on it.

`sync-prod-details.mjs` fills `coldlion.prod_detail` from `GET /proddetails`,
one keyed request per production order. It harvests the complete approved
`prodOrderNo` population from the landed production history
(`coldlion.prod_history_line`), skips every order a SUCCEEDED `/proddetails`
`sync_run` already proves fetched, and lands each order in one transaction with
both proven identities asserted (`pkey` as the upsert key,
`(prod_order_no, prod_line_seq)` left to the table's unique constraint so a
re-keyed vendor row fails visibly instead of merging). Backfill walks
oldest-first (`--mode backfill`); the scheduled refresh catches new orders and
re-reads recently-observed ones (`--mode refresh`). The response is a bare
array; there is no page envelope. Unknown or omitted FIELDS abort the whole
run — a changed feed shape would fail every key the same way. Per-key data
failures (a row for another order, a blank identity field, either identity
twice in one response) are REFUSED for that key only: recorded as a FAILED
`sync_run` carrying `refused: identity-collision`, counted in every run's
reconciliation, never re-selected while the structural question is open, and
still failing the run non-zero so the refusal stays loud. Live on 2026-09-17
the feed falsified the `(prod_order_no, prod_line_seq)` uniqueness that #2863
asserted — one order returned two rows with distinct `pkey`s sharing a
`prodLineSeq` — which is exactly the visible collision that constraint exists
to catch, and the reason refusals exist instead of either collapsing the rows
or blocking the whole population.

## What it does

One *window* + one *scope* at a time, atomically:

1. Fetch every page of a fixed 7-day window from the vendor.
2. Prove the pages are complete — contiguous page numbers, and the row count
   agreeing with the vendor's own `totalElements`.
3. Project the rows into parent lines, components and reference rows.
4. Load them in a single transaction that also writes the page evidence, the
   `sync_run` record and the window ledger state.

A window is either fully loaded or not loaded at all. There is no partial state
to reconcile by hand.

## Running it

Both entry points need `DATABASE_URL` (or `SUPABASE_DB_URL`) and the ColdLion
API key — `COLDLION_API_KEY`, or 1Password via the documented reference. They
also need `COLDLION_EXPECTED_PROJECT_REF`: the loader refuses to run unless the
connection string it was handed actually names that project. A database with no
`coldlion` schema is refused as well, but that is a weaker check — an unrelated
Supabase project could also have the schema.

### The two repository secrets

The workflows below are the only sanctioned way to run this against the real
database, and they read exactly two secrets, both of which must exist in this
repository's Actions secrets before any of them can start:

| Secret | What it must contain |
| --- | --- |
| `SUPABASE_DB_URL_PRODUCTION` | A full Postgres connection string for the production project `qsllyeztdwjgirsysgai`, connecting as a role that owns (or has full write on) the `coldlion` schema. The landing tables are protected by triggers, not by row-level security, so the role must not be `anon` or `authenticated`. |
| `COLDLION_API_KEY` | The ColdLion API key, sent as `X-API-Key`. |

`SUPABASE_DB_URL_PRODUCTION` is a URL, not a password: it is deliberately not
the same secret as `SUPABASE_DB_PASSWORD_PRODUCTION`, which the licensor and
property workflows use with the Supabase CLI. Both workflows refuse to start when
either secret is missing, rather than connecting to nothing and reporting success.

Both secrets exist. `SUPABASE_DB_URL_PRODUCTION` was created on 2026-09-09 and a
read-only dispatch of the sync workflow proved the whole path end to end: the
target check passed and the run reported the three closed windows outstanding.

It holds a POOLER connection, not a direct one, and that is not interchangeable.
A direct `db.<ref>.supabase.co` connection resolves to IPv6 unless the project
buys the IPv4 add-on, and GitHub-hosted runners have no IPv6 route, so a direct
URL would fail from Actions while working from a developer machine. The pooler
endpoint for this project was verified against the Supabase Management API and is
recorded in the 1Password item that holds the password; the password itself is
never written here or anywhere else in this repository.

Ongoing sync — re-reads the most recent windows, skipping any already loaded:

```bash
node tools/coldlion-landing/sync-history.mjs --windows 3
```

Current-state masters — safe to re-run at any time:

```bash
node tools/coldlion-landing/sync-masters.mjs
```

Prepack detail — enumerated, not paged (issue #3179). Every run harvests the
complete `prepackCode` population from the tables this loader family has already
landed (`coldlion.item_detail`, `coldlion.prod_history_line`,
`coldlion.order_history_line`, plus `coldlion.inventory` and
`coldlion.prod_detail` once their own loaders exist), then asks
`/prepackDetail?companyCode=..&prepackCode=..` once per code:

```bash
node tools/coldlion-landing/sync-prepack-detail.mjs --limit 150   # bounded, resumable backfill
node tools/coldlion-landing/sync-prepack-detail.mjs               # full refresh (the scheduled mode)
node tools/coldlion-landing/sync-prepack-detail.mjs --reconcile   # read-only reconciliation report
```

Resumability lives in `coldlion.sync_run.request_params`: each successful run
records the cumulative covered key set, so an interrupted backfill continues
exactly where the evidence stops — re-dispatch until the run prints
`pending 0`. A zero-row response for a harvested code is expected and is
counted, named on the run and alerted; it is never silently skipped. A removed
recipe sequence is deleted (with change_log evidence) only for codes the run
actually asked, so the landing table tracks the vendor's current state without
ever touching codes it did not question.

Sales-order entry/edit stamps — `coldlion.order_history_line.created_time`,
`created_user`, `mod_time`, `mod_user` (issue #3869, 2026-10-09). The window loader writes them
only when the target table carries all four columns (migration `20261009170724`); against a
database without that migration it loads exactly as before, and a partial set is refused. Rows
landed earlier are filled by a one-off, re-runnable backfill that updates only those four
columns and writes no evidence or ledger state. It refuses a database without the columns,
clamps `--to` to the newest closed window, skips EP001, and matches the loader's line identity
for the table shape it finds. Never schedule it: ongoing loads already carry the stamps.

```bash
node tools/coldlion-landing/backfill-order-stamps.mjs --from 2019-01-01 [--to 2026-10-04] [--company EDGEHOME] [--dry-run]
```

Backfill — resumable from the ledger, so re-running after an interruption
continues where the evidence stops:

```bash
node tools/coldlion-landing/backfill-history.mjs --from 2019-01-01 --limit 50
```

Production detail — catch up every order the evidence does not already prove
fetched, oldest first, bounded and resumable:

```bash
node tools/coldlion-landing/sync-prod-details.mjs --mode backfill --limit 1000
```

Production detail — ongoing refresh (new orders first, then recently-observed
ones re-read):

```bash
node tools/coldlion-landing/sync-prod-details.mjs --mode refresh --limit 2000
```

Production detail — re-fetch named orders regardless of prior evidence, the
smallest possible live smoke:

```bash
node tools/coldlion-landing/sync-prod-details.mjs --mode keys --keys 20000
```

Add `--dry-run` to any of these to see the outstanding work without fetching or
writing anything.

## Production orders with no sales order (`lib/order-intake-prod-only.mjs`)

Owner ruling 2026-11-09: production can start before the customer's official
PO exists, so ColdLion holds production orders with `sales_order_no = 0`. The
sales-order intake never sees them. After its automatic merge, the hourly
canonical writer (`order-intake-write.mjs`) attaches each such production
line to the Google OrderList line with the same production reference
(`prod_reference_no`, the D-number = the Google Import PO) and SKU, as a
`coldlion:prod:<prodOrderNo>:line:<seq>:component:<k>` source ref. One Google
line per key takes every matching ColdLion item; several Google lines pair
only on equal quantity; anything else is left alone. ColdLion's quantity and
reference refresh into `metadata.coldlion_values` every run. When the sales
order arrives later, the automatic merge still lands on that Google line and
its sales-order ref becomes primary. Behaviour is pinned by
`tools/coldlion-order-intake-prod-only-pg.test.mjs`.

## Forward scan for sales orders (`sync-history.mjs --forward`)

Sales orders are keyed into ColdLion with FUTURE start dates, and `/orderHistory` filters
windows by start date, so a new order is visible only in a window that has not closed.
Settled rule "Forward-scan horizon" (Albert, 2026-09-17): scan forward until consecutive
empty months, in addition to the trailing re-read.

`--forward` runs, after the trailing sealed re-read, an `/orderHistory`-only scan of the
open current week and every later grid window. Those windows are loaded UNSEALED: the same
append-only `order_history_line` / component / document rows and a `sync_run` row
(`request_params.unsealedForward = true`), but no `window_ledger` row and no page evidence,
so each window is still loaded sealed, with its full page proof, once it closes. A changed
line lands as a new version; an identical one is absorbed by the identity constraints, so it
keeps the `run_id`, `fetched_at` and ColdLion stamps (`created_time`, `mod_time`, ...) of the
FIRST load that saw it, usually a forward one. Stamps are outside `line_source_hash`, so a
change to the stamps alone does not create a new version. `--today YYYY-MM-DD` overrides the
scan date for tests and rehearsal; no workflow passes it.

The scan stops after two consecutive start-date months that land no line (a failed window
never counts as empty), or at the 18-month horizon shared with the order-intake poll
(`lib/order-intake-windows.mjs`). Production history is never forward-loaded.

One component set per line version. A forward load writes child rows (components, invoice
and pick-ticket tokens) only under a line version it created, and a later sealed load writes
none under a line version a forward load created first. A line version therefore keeps the
children it was first landed with: a component-grain change (quantity, price, taxonomy,
document tokens) with no line-grain change after that first load is not recorded, while a
line-grain change lands as a new version with its own children. Line versions created by
sealed loads behave exactly as before. Because a forward-loaded line keeps its first
`fetched_at`, `plm.v_prod_order_sales_order_link`'s `latest_fetched_at` and start-date change
flags reflect the first forward read of that version until a changed version lands.

"Empty month" counts the order lines the vendor RETURNED for the month's windows, not new
rows, so re-reading an unchanged month is not empty; in practice the scan usually runs to the
horizon (about 78 windows a night), which is the cost the forward-scan rule accepts.

The DesignFlow sandbox runs this nightly through `coldlion-landing-sync-sandbox.yml`
(issue #3869). Production's `coldlion-landing-sync.yml` does NOT pass `--forward` yet, so
production still lands only closed windows; enabling it there is separate work.

## The vendor behaviours this is built around

**The page size is silently capped.** Asking for 2000 returns 200 with no error
and no warning. The requested size and the returned size are stored separately,
and completion is proven page by page rather than assumed from one response.

**A refused request lies about its own status.** The wire status is 400 while the
body claims 500. The loader branches on the wire status and stores both. This
matters: treating it as a 500 would mean retrying a permanent input error
forever.

**Production history must be asked for one stage at a time.** A request with no
stage silently returns only ISS, so ISS, INTRAN and REC are three separate
fetches. If a returned row carries a different stage than the one requested, the
window aborts rather than landing mislabelled rows. Sales history has no stage
and the database refuses one.

**Windows are a fixed 7-day grid anchored at 2019-01-01**, because the vendor
refuses a wider span and because a floating window would make two runs
disagree about what "a week" covers. The database enforces the grid.

**Parent totals repeat verbatim on every exploded row.** `lineQty`,
`prepackQty`, `totalPpkQty` and `prodOrderQty` are header values appearing once
per component row. They are stored once on the parent and never summed. The one
quantity that *is* summed is the per-component `ppkDetailQty`, and only to check
it reconciles against the parent total — when it does not, the row is stored
without the assertion rather than being quietly adjusted.

**A changed row is a new version, not an edit.** Identity includes a hash of the
row's own projection, so two differing versions of the same order line are two
rows. Nothing is merged and nothing is overwritten.

## What is deliberately excluded

The EP001 division is not loaded. The exclusion is counted in every run's notes
rather than being silent, so any gap between rows fetched and rows landed has a
stated cause.

## Tests

`tools/coldlion-landing-history.test.mjs` covers the grid, the scopes, both
vendor defects, both projections, the shape of the generated transaction, and
the two workflows themselves: their triggers, the declared target beside every
credential, the missing-secret refusals, the offline tests running before any
write, and the serialisation. It runs offline with no secrets and no database,
as part of the tools offline suite.

`tools/coldlion-landing-masters.test.mjs` covers declared parameters, both
master response shapes, unknown-field refusal, settled projections, five-part
merchandise-group identity, item-slot clearing, re-runnable upserts, and the
workflow target guard.

`tools/coldlion-landing-prepack.test.mjs` covers the eighteen-field
`/prepackDetail` projection, the duplicate-cased price pair, sentinel
normalisation, duplicate and blank-key refusal, the request-identity guard,
zero-row and malformed responses, bounded resumability, the shape of the load
transaction, and both workflows' target and secret guards.

`tools/coldlion-landing-prod-details.test.mjs` covers the /proddetails
projection, replay determinism, duplicate refusal on both identities, empty
responses, resumable key selection, the reconciliation read, and the two
workflows this feed rides on: their triggers, the declared target beside every
credential, and the offline tests running before any write.

No real ColdLion values appear in this directory. The fixtures are synthetic and
the loaders print counts, scopes and window dates only — this repository is
public.

### Case-pack defaults across item variants (application issue PopDAM #527)

The canonical writer resolves case pack within the exact company, division and
component-or-master item number. It first uses the matching component label (or
parent label for a direct item line), when that exact label exists. Otherwise
all variants in the exact item scope must agree. Multiple item variants can supply a default
when all rows have the same non-null `carton_qty`. A missing quantity or a
conflict leaves the default NULL; the writer never selects an ambiguous variant
for a direct item line.
This does not change item linking, source identities, or line-level exceptions.
Existing blanks require a separate exact-preimage, blank-only application repair;
do not replay entire orders to fill case pack.

For assortment components, the owner's 2026-10-27 ruling ("total pieces in the
whole carton") uses the parent line's ColdLion `prepackQty` on every component.
When the master item's exact prepack variant records `carton_qty`, it must
agree. Missing, nonpositive or conflicting totals remain unknown, and a fully
cancelled line's saved Case Pack is never rewritten. Source-only ColdLion
components share a physical-parent key in OrderList and PO tracking, so the
parent's cartons (line quantity / whole-carton pack) are counted once.
Google/manual assortment exceptions retain their existing source rules.

## OrderList intake Master Data links

The canonical writer resolves the staged company/division against the landed
`coldlion.division` identity before saving `source_style_type`. Classification
follows the [settled division rule](../../docs/business-rules/merchandise-and-product-taxonomy.md#what-each-division-produces).
An absent/unrecognized source division description, or a conflicting existing
classification, fails and rolls back the intake transaction. Division codes
are never substituted for a missing source lookup.

New nonblank-SKU lines start `unmatched`, rather than inheriting the historical
`not_applicable` default. After the line writes, only this intake's exact line
IDs reach the service-only `link_dam_order_lines_scoped` helper in batches of
at most 500. The helper must already be deployed before this writer is released;
the writer checks availability at startup. Exact SKU plus explicit catalog,
one distinct item and consistent current workflow are required. Manual choices,
explicit `not_applicable` records and valid existing links remain unchanged. A
changed nonblank source SKU invalidates the old `matched` automatic link unless
the new SKU still uniquely identifies that same item. Without an eligible new
match the line remains honestly `unmatched`. An unchanged
SKU replaces a stale automatic item only with a proved unique exact catalog
candidate. Both paths append the prior item/status/SKU and current source proof
to `coldlion_intake_link_refreshes`; prevalidated replacements must reach that
exact item or the entire intake rolls back. Source identity, header ownership,
SKU and classification are revalidated under row locks before linking. Reimports
merge source metadata so saved link receipts/manual evidence survive. A helper
failure rolls back headers, lines, classification, source references and intake
state together, including in rollback-only rehearsal.

The opt-in real PostgreSQL writer regression runs with
`COLDLION_INTAKE_TEST_PG_CONTAINER=orderlist4886pg node --test tools/coldlion-order-intake-*.test.mjs`.
It refuses any container other than that disposable fixture, requires no network
or published ports, and uses generated synthetic records only.

### Private HTS prepack qualification (#5447 / backend #278)

`qualify-hts-prepacks.mjs` is a read-only producer for a protected metadata input
containing only `{items:[{id:"item-<positive integer>",style:"<recorded style>"}]}`.
It never reads expected classifications or benchmark files. The dedicated
`designflow_hts_evaluation_reader` connection verifies current item-ID/style
associations before any ERP read, explicitly uses `designflow_hts_evaluation_read`
and a read-only transaction, and refuses missing or changed associations.

The existing configured company scope and canonical vendor clients provide all
header pages followed by exact company/division/item detail. Requests are paced,
limited to ten seconds, and never retried on the network. Missing, ambiguous,
empty, malformed or incomplete evidence remains `unknown`. Any nonblank parent
marker is `prepack`; complete matched blank markers are `non_prepack`. Component
membership alone does not mark a parent. Only confirmed eligible records with
accepted evidence may enter an evaluation.

Inputs must be a private file; output must be a new directory. The producer uses
`--input` and `--output`; the protected environment supplies ordinary PG fields,
`PGSSLMODE=require`, `HTS_EXPECTED_PROJECT_REF`, and the existing
`COLDLION_API_KEY`. Credentials never appear in arguments or output. It publishes
an atomic private directory containing a 0600 typed receipt and provenance with
identity, request times, completeness and SHA-256. `sourceAsOfUtc` is the direct
read finish time, not a database snapshot or an accuracy assertion. The consumer
must pin the receipt hash and source. No database write, new credential, schema,
expected label, private source row or customs value is introduced.
