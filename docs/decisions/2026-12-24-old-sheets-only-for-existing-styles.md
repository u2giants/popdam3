---
summary: "Owner ruling 2026-12-24: tech packs, licensing sheets and costing sheets older than SCAN_MIN_DATE are imported only when their style group already exists in PopDAM; other old files stay out."
kind: decision
status: current
read-when: changing SCAN_MIN_DATE, the scan date cutoff, or which old files the bridge agent imports
---

# Old sheets come in only for styles already in PopDAM

**Date:** 2026-12-24, about 1:23 PM EST. Albert was asked whether to import tech packs and licensing sheets made before 2020, and chose "Import the old sheets, but only for styles already in PopDAM" ([#2022](https://github.com/u2giants/popdam3/issues/2022)).

- `SCAN_MIN_DATE` still keeps out every other older file, artwork included. Do not lower it to get sheets in.
- `supabase/functions/_shared/old-sheets.ts` decides. `check-changed` returns the admitted paths as `old_sheets`, and `ingest` checks the same rule again.
- An old sheet joins its style group but never creates one and never rewrites the group's details.
- The usual name rules and `.ai` checks still apply, so JPG sheets and `.ai` files saved without PDF content stay out, whatever their date.
- The bridge takes at most 100 old sheets per scan; the next scan continues with the rest.
