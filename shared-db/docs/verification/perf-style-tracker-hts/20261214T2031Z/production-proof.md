---
summary: "Production live proof (2026-12-14) for PopDAM Master Data fetchCount base-table switch: pre-checks, deployed SHA, counts, and missed 300 ms target (#7709)."
kind: proof
status: current
read-when: verifying step 1 and step 4 production proof for plan_perf-style-tracker-hts.md (#7709)
---

# PopDAM Master Data row count — production live proof (2026-12-14)

Issue: https://github.com/popcre/shared-db/issues/7709 ·
Plan: [`plan_perf-style-tracker-hts.md`](../../../plan_perf-style-tracker-hts.md) ·
PopDAM PR: https://github.com/u2giants/popdam3/pull/1994 (merge commit `44f06b52818aa8ac87620494b629cb4173edc9fa`) ·
Deploy workflow: https://github.com/u2giants/popdam3/actions/runs/49384408700 (`verify` + `build-and-push` succeeded)

## 1. Step 1 SQL pre-checks (2026-12-14 ~3:19 PM EST)

### Production (shared Supabase production project, `ai_readonly_reader`, `BEGIN READ ONLY`)

- `style_tracker_rows` count = `16,580`; `style_tracker_rows_with_bridge` count = `16,580`; duplicate `style_tracker_row_id` in `plm.style_tracker_item_bridge` = `0`.
- Per-sheet parity:
  - `Generic.Style`: base `3,407` = view `3,407`
  - `License.Style`: base `13,173` = view `13,173`
- `pg_policies` (`SELECT`/`ALL` on `public.style_tracker_rows`): `"Authenticated users read style tracker rows"`, `roles = {authenticated}`, `cmd = SELECT`, `qual = true`.
- `has_table_privilege('authenticated', 'public.style_tracker_rows', 'select')` = `true`.
- `pg_class.reloptions` on `public.style_tracker_rows_with_bridge` = `NULL` (owner rights, not `security_invoker`).

### Preview (`PREVIEW_PROJECT_REF`, rolled-back transaction as `authenticated` with PopDAM user JWT claims)

Executed inside `BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claims = '{"sub":"43ff4cad-9d86-45e0-ba62-a0cf67d8b532","role":"authenticated"}'; ... ROLLBACK;` (PopDAM administrator test profile UUID):

| `source_sheet` | `style_tracker_rows` | `style_tracker_rows_with_bridge` | Equal |
|---|---:|---:|:---:|
| `Generic.Style` | 3,210 | 3,210 | `true` |
| `License.Style` | 12,550 | 12,550 | `true` |

## 2. Deployed version verification (`https://dam.designflow.app/version.json`)

- **Before deploy (3:20 PM EST):** `git_sha = a322e9b8aee1dd57cf3bd924cd9d5d856579e03f` (`commit = a322e9b`, `2026-12-11T11:01:37-05:00`)
- **After deploy (3:29 PM EST):** `git_sha = 44f06b52818aa8ac87620494b629cb4173edc9fa` (`commit = 44f06b5`, `2026-12-14T15:24:37-05:00`) — exact match with merged PR #1994.

## 3. Before vs after browser measurements (`https://dam.designflow.app/styles`)

Measured in headless Chromium navigating to `https://dam.designflow.app/styles`, recording the exact `HEAD` PostgREST count request (`select=id`, `count=exact`, `head=true`) and the displayed Master Data row-count status banner for both sheets (`Licensed` = `License.Style`, `Generic` = `Generic.Style`).

### Before deploy (`a322e9b`, 3:20 PM EST, administrator test login `43ff4cad-9d86-45e0-ba62-a0cf67d8b532`)

Request path: `HEAD /rest/v1/style_tracker_rows_with_bridge?select=id&source_sheet=eq.<sheet>`

| Sheet | Displayed count | Content-Range | Run 1 (ms) | Run 2 (ms) | Run 3 (ms) | Median (ms) |
|---|---:|---|---:|---:|---:|---:|
| `License.Style` | 13,173 | `0-999/13173` | 773.9 | 1,105.5 | 1,580.5 | **1,105.5** |
| `Generic.Style` | 3,407 | `0-999/3407` | 462.8 | 351.3 | 459.9 | **459.9** |

### After deploy (`44f06b5`, 3:30–3:31 PM EST)

Request path: `HEAD /rest/v1/style_tracker_rows?select=id&source_sheet=eq.<sheet>`

#### Administrator test login (`43ff4cad-9d86-45e0-ba62-a0cf67d8b532`, quiet 3-run pass, 3:31 PM EST)

| Sheet | Displayed count | Content-Range | Run 1 (ms) | Run 2 (ms) | Run 3 (ms) | Median (ms) |
|---|---:|---|---:|---:|---:|---:|
| `License.Style` | 13,173 | `0-999/13173` | 350.5 | 141.6 | 112.5 | **141.6** |
| `Generic.Style` | 3,407 | `0-999/3407` | 54.2 | 36.4 | 150.1 | **54.2** |

*(Initial cold post-deploy pass at 3:29 PM EST during parallel viewer run recorded 1,330.9 / 78.0 / 209.5 ms for `License.Style` and 434.0 / 48.9 / 111.3 ms for `Generic.Style`, with identical counts 13,173 and 3,407.)*

#### Viewer test login (PopDAM viewer tier, 3:30 PM EST)

| Sheet | Displayed count | Content-Range | Run 1 (ms) | Run 2 (ms) | Run 3 (ms) | Median (ms) |
|---|---:|---|---:|---:|---:|---:|
| `License.Style` | 13,173 | `0-999/13173` | 254.9 | 157.7 | 117.4 | **157.7** |
| `Generic.Style` | 3,407 | `0-999/3407` | 59.2 | 49.1 | 66.7 | **59.2** |

## 4. Verdict

**Step 4 remains open.** Each count request must take less than 300 ms. Three administrator requests exceeded that limit (350.5 and 1,330.9 ms for `License.Style`, 434.0 ms for `Generic.Style`).

Both sheets display the exact same row counts (`13,173` for `License.Style`, `3,407` for `Generic.Style`) for both administrator and viewer roles, and median count-request latency dropped from **1,105.5 ms → 141.6 ms** (7.8× faster) on `License.Style` and **459.9 ms → 54.2 ms** (8.5× faster) on `Generic.Style`.
