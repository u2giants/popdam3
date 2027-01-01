---
summary: Register of every PopDAM model bake-off (what was compared, who won, where the record is) and how to record a new one.
kind: living
status: current
read-when: planning, running, or looking up a PopDAM bake-off; choosing or changing an AI model for any PopDAM task
---

# PopDAM bake-offs

This is the one register of PopDAM model bake-offs. Check it before you pay to repeat a test.
To compare like for like, reuse an earlier sample and its reference labels. Before you compare
a new result with an old one, write down every input, model, or scoring rule that changed.

Every bake-off in any POP repository is logged the same way by the shared `bake-off-log`
skill (maintained in `popcre/ai-devops`), following the 2026-12-10 owner ruling that every
repository keeps a discoverable home for bake-off evidence. This folder is PopDAM's home.

## Register (newest first)

| Date (EST) | Task | Compared | Winner / decision | Record |
|---|---|---|---|---|
| 2026-12-31 | PopSG prompt alignment, frozen N=100 | `z-ai/glm-5.3-flash`, `meta-direct/muse-ember-1.1` | Albert Hazan [chose Muse Ember 1.1](../decisions/2027-01-01-popsg-vision-tagging-uses-muse-ember-forward-only.md) on 2027-01-01, forward-only under `vision-v2` with no bulk re-tag of existing files. | [Record](2026-12-31-popsg-prompt-alignment-benchmark.md) |
| 2026-12-18 | All-licensor character picker from artwork, round 2 | Gemini Decision 2, Liquid D1.3 Ultra, SubQ Snap 1.3, Drex Max v2, a Liquid-then-Gemini two-step, GLM 5.3 Flash, Muse Ember 1.1 (Gemma free and Nemotron free could not run) | **Gemini Decision 2** (92.0% and 91.5% exact on held-out designs after the licensing team corrected the key on 2026-12-24; first published as 95.5% and 95.0%; $0.22 per 1,000). Live since 2026-12-19. Re-tested 2026-12-20 on wider Character lists: 69 of 70 usable designs right, up from 60. Tested 2026-12-28 on telling posters and photographs from other art: not reliable, nothing built | [Record](2026-12-18-all-licensor-character-picker.md) |
| 2026-12-18 | Single-Licensor Character picker from artwork, round 1 | Liquid D1.3 Ultra, SubQ Snap 1.3, Drex Max v2, ScaleDown classify, GLM 5.3 Flash, Muse Ember 1.1, DeepSeek 1214, GPT-6 Luna (Gemini Decision 2, Gemma free and Nemotron free could not run) | **GLM 5.3 Flash and Muse Ember 1.1** lead at about 90% exact; best decision model 68%. Superseded by round 2 | [Round 1 linked from the round 2 record](2026-12-18-all-licensor-character-picker.md) |
| 2026-12-17 | Licensor identity blind baseline | Codex Sol medium and Antigravity Gemini 3.1 Pro on Linux | Correct outputs 1/2 and 1/2. Primary section reads 2/2 and 1/2. Retain existing checks. | [Independent pilot evidence and repeat trials](https://github.com/popcre/ai-devops/blob/main/evals/bakeoffs/repo-knowledge/README.md) |
| 2026-12-10 | Master Data matching, round 2 | Liquid D1.3 Ultra, ScaleDown classify, SubQ Snap 1.3 | **Liquid D1.3 Ultra**; replaces Jev. On the live rule it shows 83.3% right, 0 wrong (re-scored 12-24) | [Record](2026-12-10-master-data-matching-decision-models.md) |
| 2026-12-10 | Master Data matching, round 1 | Jev, GPT-6 Luna, Claude Haiku 5.5, GLM 5.3 Flash, DeepSeek V4.1 Flash, SubQ Savant 1.4, Muse Ember 1.1 | GPT-6 Luna recommended; superseded by round 2 | [Record](2026-12-10-master-data-match-ranking-bakeoff.md) |
| 2026-12-10 | Grid AI helper (Master Data and Orders bulk edit) | Claude Haiku 5.5, GPT-6 Luna, GPT-5.6 Luna, GLM 5.3 Flash, DeepSeek V4.1 Flash, SubQ Savant 1.4, Muse Ember 1.1 | Claude Haiku 5.5 best; GPT-6 Luna live until Anthropic-direct support lands | [Record](2026-12-10-grid-helper-model-bakeoff.md) |
| 2026-12-09 | Muse Ember 1.1, eight tasks (960 items) | Muse Ember 1.1 against each task's current model | Five tasks moved to Muse Ember 1.1; PopSG stayed on GLM 5.3 Flash | [Record](2026-12-09-muse-ember-1-1-evaluation.md) |
| 2026-12-08 | PDF extraction (after Indra) | 13 candidates | GLM 5.3 Flash, Claude Haiku 5.5 fallback (later moved to Muse Ember 1.1, see 12-09) | [Record](2026-12-08-pdf-extraction-model-bakeoff.md) |
| 2026-12-08 | ERP product-category sorting | Liquid D1.3/D1.2 Ultra, Gemini Decision 1, SubQ Snap 1.3, ScaleDown classify | **Liquid D1.3 Ultra**, SubQ Snap 1.3 as backup | [Record](2026-12-08-erp-sorting-decision-model.md) |
| 2026-12-09 | Short product descriptions, update | Muse Ember 1.1 on the same 60 items as 12-08 | **Muse Ember 1.1**, SubQ Savant 1.4 as backup | [Record](2026-12-08-short-description-writer-model.md#update-2026-12-09-muse-ember-11-primary-subq-savant-14-backup) |
| 2026-12-08 | Short product descriptions | Seven owner-named models | SubQ Savant 1.4, DeepSeek V4.1 Flash 1017 as backup; superseded 12-09 | [Record](2026-12-08-short-description-writer-model.md) |
| 2026-12-02 | ERP product-category sorting, batch mode | SubQ Savant 1.4 batch, GLM 5.3 Flash per-item | SubQ Savant 1.4; superseded 12-08 | [Record](2026-12-02-erp-sorting-subq-savant-batch.md) |
| 2026-11-27 | Rich PDF extraction (#1488) | Claude Haiku 5.5 low and others on 250 PDFs | Claude Haiku 5.5 low | [Record](2026-11-27-rich-pdf-extraction-model.md) |
| 2026-12 | Artwork file types (image, filename, blind judging) | Liquid D1.3 Ultra, Gemini Decision 1, GPT-6 Luna, Claude Haiku 5.5, DeepSeek, GLM | Keep the saved production result: it matched the blind judges on 136 of 166 images, image-only Liquid D1.3 Ultra on 118. Liquid led only the filename-labeled image test; filename classification shipped (#1922) | [Record](2026-12-artwork-file-types.md) |
| 2026-10-27 | Image search embeddings | C-RADIOv4-H against current models | Don't switch | [Record](2026-10-27-cradio-trial/findings.md) |
| 2026-11-02 | Customs PO-to-HTS matching (31 lines) | Muse Spark 1.3 Contributor, Gemini 3.8 Flash, ScaleDown | Muse Spark 1.3 Contributor (cost) | [Record](2026-11-02-customs-matching-uses-muse-spark.md) |
| 2026-07-13 to 2026-11-04 | Vision tagging (in-app Vision Bake-Off) | 23 runs (listed below) over Qwen, MiniMax, Gemma, GPT Luna, Muse Spark, Gemini, GLM, ScaleDown and others | Production tagging now runs on Muse Ember 1.1 with GLM 5.3 Flash fallback | In-app runs (see below) |

The search test set ([SEARCH_EVAL.md](../SEARCH_EVAL.md)) is the standing before-and-after check for search changes. It is not a model bake-off.

### In-app Vision Bake-Off runs

PopDAM's Vision Bake-Off screen keeps each run's sample, every response, and the human reviews
in `ai_tag_bakeoff_runs`, `ai_tag_bakeoff_results`, and `ai_tag_bakeoff_reviews`. Look a run up
by the identifier prefix below. Runs named "smoke", "live proof", or "credential
verification" were plumbing checks, not comparisons, and are left out.

| Date | Run | Images | Models |
|---|---|---:|---|
| 2026-07-13 to 07-17 | `f2678301`, `5ad9f4fc`, `46ff03a5`, `545ba2c2`, `22dba55f`, `db11985f`, `d30f794b`, `3454c7fd`, `95a5a14b`, `6e6c1bd1`, `fcfe4135`, `0fbe404f` ("attempt 1–12") | 4–9 | Gemma 4 31B, Qwen3-VL 32B, MiMo, GPT-5.4 Nano, Step 3.7 Flash, Gemini 2.5 Flash, Perceptron, MiniMax M3, Kimi K2.6, Nex N2 Pro, Mistral Small, Llama 4, Seed 2.0 Lite, Qwen 3.7 Plus |
| 2026-08-03 | `d403b2d0` | 9 | Qwen3-VL 32B, Qwen 3.7 Flash, GPT-5.6 Luna, MiMo, Gemma 4 31B |
| 2026-08-15 to 08-23 | `208cfae0`, `38bdf9e8`, `b859de16`, `babe4042`, `a065ea9e`, `bd98ee64`, `c7765eed` | 9–20 | GPT-5.6 Luna, Muse Spark 1.2, Qwen3-VL 32B, Qwen 3.7 Flash, Gemma 4 31B, Gemini 3.7 Flash batch, Ox Alpha |
| 2026-10-18 to 10-19 | `ee91ca81`, `8f4a47a3` | 15–20 | ScaleDown summarize, Muse Spark 1.3 Contributor, GPT-6 Luna, DeepSeek V4.1 Flash, Gemma 4 31B, GLM 5.3 Flash, MiMo 2.6 Flash, Nemotron 3.5 Super VL |
| 2026-11-04 | `babee228` (the first try, `9fa8e29a`, failed) | 12 | Backup model for the full tagging run: GLM 5.3 Flash, MiMo 2.6 Flash, GPT-6 Luna, Gemini 3.5 Flash Lite, Mistral Small |

## Recording a run

- Add a dated record in this folder and a row at the top of the register. Give the question,
  the sample size and how it was chosen, the inputs and prompt version, the exact model routes,
  the label source, the scoring, errors, costs or cost gaps, and the decision. Say which outputs
  were unusable or left out.
- For runs from PopDAM's Vision Bake-Off, record the run identifier. The app keeps the
  sample and every response in its bake-off tables.
- For runs outside the app, keep the frozen sample manifest, prompt, reference labels, model
  responses, costs, and scoring script together in `Dropbox/ai/bake-offs/popdam3/` (never
  1Password — owner ruling 2026-12-21). Check that the archive opens, and record its Dropbox path, file count, and digest.
- Keep licensed artwork, filenames, asset identifiers, signed links, and row-level responses in
  private records. Publish only aggregate results and methods here.
