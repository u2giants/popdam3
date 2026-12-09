---
issue: 1909
status: OPEN
repo: u2giants/popdam3
---

# Close-nested: AI model choices across PopDAM (2026-12-08/09)

## Goal
Every AI step in PopDAM runs a model chosen by bake-off evidence, only models in the
enforced Model Pool can run, and each step's primary and backup are proven live.

## Done-when
All steps below have a live production run by their primary, and the one remaining
unproven backup (ERP sorting, SubQ Snap 1.3) is proven per issue #1909.

## Tree closed
Coordinator: this session (`claude/goofy-raman-6f259c`, no code of its own landed beyond PRs #1870 and #1872).
All children are idle and titled `closed.`; none left a handoff file.

| Session | Final state | PRs |
|---|---|---|
| Enforce AI model pool | done | #1862, #1865, #1866 |
| Sorting model bake-off | done | #1864 |
| Bake-off: short product description models (child of sorting) | done | #1876, #1900 |
| Remove old Gemini and unapproved DeepSeek | done | #1861 |
| Fix failing PopDAM main build (child of cleanup) | done | #1871, #1874 |
| PDFs: free Indra first, paid AI only if needed (child of pool) | done | #1878, #1890 |
| Bake-off: PDF step after Indra | done | #1885, #1899 |
| Fix Windows agent update build | done, no change needed (fixed by #1871) | — |

## Landed (all verified MERGED on GitHub, 2026-12-09)
- Model Pool (`admin_config.AI_MODEL_POOL`) now blocks unlisted models on every call path and in Settings saves (#1862, #1865, #1866).
- ERP sorting: `liquid/d1.3-ultra` primary, `subq-direct/subq-snap-1.3` backup; replaced `anthropic/claude-3.5-haiku` fallback (#1864; `docs/decisions/2026-12-08-erp-sorting-decision-model.md`). Primary proven live 2026-12-08 4:42 PM EST.
- Short descriptions: owner switched to Muse Ember 1.1 on 2026-12-09, SubQ Savant 1.4 backup (#1876, #1900; `docs/decisions/2026-12-08-short-description-writer-model.md`).
- PDF step after Indra: GLM 5.3 Flash primary, Claude Haiku 5.5 (Anthropic direct) backup (#1885, #1899; `docs/decisions/2026-12-08-pdf-extraction-model-bakeoff.md`). Proven live 2026-12-09 3:03 AM EST on asset 7de1c9b1.
- Indra reads every PDF first; paid AI only for pages Indra read with too little text (#1878, #1890). Both agents on the new versions.
- Old `AI_CONFIG` Gemini 3 Flash row removed (backed up first); only `deepseek/deepseek-v4.1-flash-1017` remains as a DeepSeek model, routed to the cheapest provider (#1861).
- Main CI repaired (#1870, #1871, #1872, #1874); Windows agent self-update restored (v0.17.2.246 and later); bridge build fixed by #1883.

## Owner rulings this session (quote)
- "no other deepseek model is approved to be used. and as always, it should choose the cheapest reliable provider on deepseek."
- "Gemini 3 Flash and DeepSeek V4 should not even be in the allowed model pool for any of our programs."
- Eight PDFs whose Indra text was replaced by stored text during testing: kept on stored text after a Codex second opinion; Albert was told and may reverse it.

## Open tasks

### 1. Prove the ERP sorting backup live — https://github.com/u2giants/popdam3/issues/1909
- State: backup `subq-direct/subq-snap-1.3` set in `AI_TASK_MODELS.erp_classification_batch_fallback` and in the pool (verified 2026-12-08 4:10 PM EST), never used by a real call.
- Next action: run one real sorting item through the production fallback path with the primary made unavailable for that call only, by a reversible test-only means; never edit saved settings to force it.
- Done-when: the stored result for that item names `subq-direct/subq-snap-1.3`; comment the evidence on #1909 and close it.
- Resume from: fresh from `main`.

### 2. Delete leftover Supabase notebooks (low priority, no issue)
- State: four investigation notebooks (e.g. "AI model settings check", "AI model settings check 2") remain in project `qsllyeztdwjgirsysgai`. The Supabase connector refuses deletes without form confirmation in this client.
- Next action: delete them from a client whose Supabase connector supports confirmation, or via the Supabase Management API with the access token in 1Password `vibe_coding`. Never ask Albert to click.
- Done-when: `list_notebooks` shows none of them.

## Traps
- The Model Pool now refuses unlisted models: add any new model to the pool before assigning it, or the worker and Settings refuse it.
- Decision-only models (D1.3 Ultra, Gemini Decision 1, SubQ Snap 1.3, Bison 1) cannot write text; use them only for choice/score tasks.
- "DeepSeek V4.2" and "Bison 31B" do not exist as named; the real IDs are `deepseek/deepseek-v4.1-flash-1017` and `baseten/bison-1`.
- The Supabase MCP in this client has no `execute_sql`; read the DB with `create_notebook` + `run_notebook`.
