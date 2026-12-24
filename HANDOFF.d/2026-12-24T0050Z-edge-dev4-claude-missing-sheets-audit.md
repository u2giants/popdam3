---
issue: 2022
status: BLOCKED
owner: claude/handoff-missing-sheets-2022
---

# Style groups with no tech pack, licensing sheet or costing sheet

Issue: https://github.com/u2giants/popdam3/issues/2022. The audit is complete and read-only. Nothing in PopDAM, the database or the NAS was changed.

## 0. Business decisions only the owner can make

**Blocking step 2:** Q35 on [Questions for Albert](https://claude.ai/artifact/HPPhzjVmFJRi5qUxeakGkW): should PopDAM import sheets dated before 2020?
A: only for styles already in PopDAM (recommended). B: every pre-2020 file. C: leave them out. Waiting breaks nothing.
Read Q35's saved answer first, then confirm Albert's own words in chat. Do not ask it again. There are no other owner decisions, and nothing else was settled.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork and documents. POP makes licensed and generic decor. A *style group* is one style (SKU) and its files. The on-site bridge agent scans the Synology NAS `edgesynology1`, share `mac`, folder `Decor`, and records files in the shared Supabase database, project `qsllyeztdwjgirsysgai`. Repo: https://github.com/u2giants/popdam3. Guide: https://github.com/u2giants/popdam3/blob/main/AGENTS.md.

## 2. What we set out to do, and why

Albert asked on December 19, 2026 whether every style group has a tech pack, licensing sheet or costing sheet imported. He then asked for a NAS check of the missing ones, what "filed outside the group" means, and how the sheets with no readable text were processed. All were answered in chat.

## 3. Current state (measured December 19, 2026, evening EST; counts drift)

- 11,712 style groups. 11,159 have a file that matches by name or by image-tagging label. 553 have none.
- The label is unreliable. About 200 groups count only because of it, and many of those files look like plain artwork. So 95% coverage is overstated.
- NAS check of the 553: 192 have a sheet in their own folder, 20 only elsewhere, 341 none found by filename. Of the 341, 81 hold PDF or office files with unclear names; those files were not opened.
- 15 of the 553 folder paths no longer exist on the NAS.
- Of the 192, 135 have dated sheets only from before 2020. Of those 135, 134 have an `.ai` sheet, 111 a JPG and only 11 a PDF.
- The other 57: 43 `.ai` sheets had been imported and later removed. Their stored text was the "saved without PDF Content" warning. The rest include misspellings (TECHKPACK, LICESING, teck pack), costing-only names and zips. 36 of the 57 styles have a PDF sheet on the NAS.
- 22 groups have a sheet in PopDAM outside their group. Typically the group is a "professional photos" folder and the sheet is in the product's own folder, attached to no group. An earlier count of 31 included false partial-SKU matches.
- 898 groups count as having a sheet but have no stored text. 868 were never attempted: 614 have the named sheet only as `.ai`, 60 have a PDF without a sheet-like name, and 194 have only a labelled `.ai` or PSD. 30 were attempted without usable text: files missing at read time, over 100 MB, empty, or no text returned. Three small PDFs were marked skipped with no recorded reason.
- For 42 of the 639 groups with a sheet-like name, a PDF sheet exists in the same NAS folder.
- Not started: any import, rename, filter or text-reading change. No code was written or deployed. This handoff is the only file. No SKU list is committed because this repo is public.

## 4. What did not work

- The Supabase MCP server failed to connect. `psql` through the 1Password MCP `op_run` worked.
- A long folder list in one NAS command failed: the limit is 4,096 bytes, and the error comes back as normal output, so check for it. Batches under 3,900 bytes worked.
- Non-ASCII filenames crashed `ai-nas` on Windows. Piping the NAS output through `LC_ALL=C sed "s/[^ -~]/?/g"` fixed it. Apostrophes in paths broke the arguments; use a `?` glob in their place.
- Setting `default_transaction_read_only` through PGOPTIONS did not take effect through the pooler. Set it in SQL, after creating any temp tables.
- Matching a SKU by prefix gave false hits on short partial SKUs. Match the whole SKU token.

## 5. Root causes and key findings

- **Date cutoff:** live `admin_config.SCAN_MIN_DATE` is 2020-01-01, although https://github.com/u2giants/popdam3/blob/main/docs/PROJECT_BIBLE.md gives a default of 2010-01-01. The link between this cutoff and the 135 is inferred from file dates; it was not traced in scanner logs.
- **Accepted names:** the built-in PDF keywords are `PDF_KEYWORDS` in https://github.com/u2giants/popdam3/blob/main/packages/agent-common/src/ingestion-rules.ts. Costing sheets and misspellings are not in them. JPG tech pack pages are not in the image keywords. Admins can add keywords in settings. A separate style-folder rule admits some other PDFs: https://github.com/u2giants/popdam3/blob/main/docs/configuration.md.
- **Text reading takes only PDFs with a tech pack or licensing sheet name.** Settled decision: https://github.com/u2giants/popdam3/blob/main/docs/decisions/2026-06-10-style-guide-sources-from-licensing-pdfs-only.md. The live function is `claim_pdf_backfill_batch`. Do not start reading `.ai` files without a newer ruling.
- **Reading order for a PDF:** embedded text, then Indra OCR (Tesseract as fallback), then AI vision: https://github.com/u2giants/popdam3/blob/main/apps/bridge-agent/src/pdf-text-sampler.ts. Image tagging is separate; it had tagged sheets in 841 of the 898 groups.

## 6. Exact next steps

1. Read Q35's answer. You'll know it worked when Albert's words are quoted on issue 2022.
2. If A: re-measure (below), then build a one-time import limited to sheet-named files inside existing style-group folders. Do not simply lower `SCAN_MIN_DATE`; that admits all old artwork, which is choice B. First check how the scanner applies the cutoff in https://github.com/u2giants/popdam3/tree/main/apps/bridge-agent/src. You'll know it worked when a test style shows its sheet and a pre-2020 artwork file in the same folder is still absent. If B: plan volume and storage first. If C: record it and go to step 4.
3. Verify live. You'll know it worked when each of the 135 has its sheet or a stated reason, and no unrelated pre-2020 file was added.
4. Post final counts on issue 2022, close it and delete this file. You'll know it worked when the issue is closed and this file is gone from main.

**Re-measure, database:** a sheet is a non-deleted `assets` row with a `style_group_id` where `filename ~* 'tech[ _-]*pack'`, or `filename ~* 'licens(ing|e|or)?[ _-]*sheet'`, or `filename ~* 'cost(ing)?'`, or `content_type in ('tech_pack','licensing_sheet')`. Count `style_groups` with none. For text, join `pdf_text_samples` on `asset_id` and require non-blank `extracted_text`. Report name matches and label-only matches separately.

**Re-measure, NAS:** `style_groups.folder_path` is relative to `/volume1/mac`. Use `find`, skipping `@eaDir`, with a pattern that also accepts the misspellings above. Whole-folder name searches took a few seconds each. Judge the cutoff by each sheet's modified date.

## 7. Constraints and gotchas

- Use a branch and pull request; never push to `main`. No SKU lists or licensed filenames in this public repo.
- Database structure changes belong in `popcre/shared-db`. Never change NAS file dates.
- Out of scope unless Albert asks: misspelled names, costing sheets, unattached sheets and `.ai` text reading.

## 8. Access and environment

- Database password: 1Password vault `vibe_coding`, item "Supabase DB Password - shared POP database". Use it through `op_run`; never print it.
- NAS: `ai-nas call run_command` with target `edgesynology1`; load the `synology-nas` skill.

## 9. Open questions and risks

- Most of the 135 sheets are `.ai` files. Some may be saved without PDF content and be removed again, as the 43 were. Sample them before importing.
- "None found" means none by filename. Unclearly named files may still be sheets.
- This session holds no database claims or locks.
