---
summary: "Plan to remove contradictory PopDAM vs PopSG prompt and schema instructions in ai-tag-popsg, benchmark 100 files, and gate rollout on the search test set."
kind: plan
status: open
read-when: Implementing or reviewing ai-tag-popsg prompt, schema, validation, or model-evaluation fixes.
---

# Plan — Fix PopSG Vision Tagging Prompt Contradictions & Fair Model Re-Test

- **Paired handoff:** [Phase 2 Step 8](HANDOFF.d/2027-01-01T1618Z-edge-dev4-codex-popsg-step-8.md)
- **Repo / Base commit:** `u2giants/popdam3` (`main` at `bd04a4a25`)
- **Design debate:** Debated and settled via 2-round `/ask-codex` (`gpt-6.2-astra` low, `2026-12-10`, final verdict: `VERDICT: APPROVE`).

## STATUS (update on every change)

| Step | State | Evidence |
|---|---|---|
| Phase 1, Step 1 — Create worker-local PopSG prompt, slim 2-field schema, and validator (`apps/worker/src/handlers/popsg-tag-contract.ts`) | ✅ done | Dedicated prompt and `asset_tags` / `character_ids` contract. `cd apps/worker && npm run build` exited 0. |
| Phase 1, Step 2 — Thread optional `schema`, `schemaName`, and `validate` overrides across all 3 `callTagAssetModel` paths (`ai-tagging-shared.ts`) without altering PopDAM | ✅ done | `apps/worker/src/handlers/ai-tagging-shared.ts` passes the overrides through z.ai, Anthropic direct, and OpenRouter/Meta. The focused worker run in Step 4 passed all 108 tests. |
| Phase 1, Step 3 — Wire `tagPopSGFile`, source-aware `loadLicensedNames()`, and Option B2 source-precedence + allowlist filter in `popsg-ai-tag.ts` (retaining `vision-v2`) | ✅ done | `apps/worker/src/handlers/popsg-ai-tag.ts` omits folder metadata and applies source-aware B2 filtering. Compiled `popsg-ai-tag.test.js` and `popsg-catalog-guide.test.js` passed 68/68 tests. |
| Phase 1, Step 4 — Unit tests (`popsg-ai-tag.test.ts` + all 3 provider validation paths + synthetic fixture cleanup) green | ✅ done | Step 4 recorded `cd apps/worker && npm run build && npm test` at 1,429/1,429. With the localhost test settings, `node --test dist/handlers/popsg-ai-tag.test.js dist/handlers/popsg-catalog-guide.test.js dist/handlers/ai-tagging.test.js dist/handlers/ai-tagging-contract-repair.test.js dist/handlers/character-reference-validation.test.js` passed 108/108 (68 PopSG and 40 shared/regression tests). `npm run typecheck` exited 0. `npx vitest run src/test/worker-tag-contract-sync.test.ts src/test/tag-asset-contract.test.ts` passed 7/7. |
| Phase 1, Step 5 — **Pre-deploy** frozen N=100 benchmark (`z-ai/glm-5.3-flash` vs `meta-direct/muse-ember-1.1`, blind Opus 5.5 medium + Gemini 4 Neon, measuring residual motif loss) | ✅ done | [Benchmark record](docs/bake-offs/2026-12-31-popsg-prompt-alignment-benchmark.md). Both models produced 100/100 usable outputs, zero saved Licensor/Property/multiword Character visual-tag leaks, and zero database writes. GLM vs Ember: raw leak files 5 vs 7, combined blind score 3.360 vs 3.580, Character F1 73.68% vs 76.32%, p50 9.724 s vs 7.073 s. Frozen input: `Dropbox/ai/bake-offs/popdam3/2026-12-31-popsg-prompt-alignment-task2-bundle.zip` (106 files, SHA-256 prefix `b3c7f7553380e66d`). Private evidence: `Dropbox/ai/bake-offs/popdam3/2026-12-31-popsg-prompt-alignment-step5.zip` (19 entries, SHA-256 prefix `d94d2df6057c7c9d`). |
| Phase 1, Step 6 — Branch PR → CI green → merge to `main` → Railway worker deployed SHA verified (still `vision-v2`, zero bulk re-tag) | ✅ done | PR #2834 merged to main at 6a63b3c33 (no --admin/--squash). CI green on merge SHA (CI #53082787588, Worker start check #53082787529, shared-db guard #53082788060, Task Gates #53082787908, Forbid Shared DB Bypass #53082787955). Railway deployment #8998613379 SUCCESS and live WORKER_HEARTBEAT confirmed SHA 6a63b3c33 (POPSG_VISION_RULE_VERSION = "vision-v2" retained, active_ops = [], zero automatic 221k re-tag). |
| Phase 2, Step 7 — Decision gate: review Step 5 N=100 results with Albert; decide PopSG model switch and whether to bump `POPSG_VISION_RULE_VERSION` (`vision-v3`) | ✅ done | [Albert Hazan's decision, 2027-01-01](docs/decisions/2027-01-01-popsg-vision-tagging-uses-muse-ember-forward-only.md): "Q43: Switch PopSG vision tagging to Muse Ember 1.1 and don't re-tag existing files" |
| Phase 2, Step 8 — Search test set baseline, bounded sample, forward-only rollout, and post-write scorecard | ⬜ open | See [outstanding checks and recorded results](#phase-2-closeout-evidence). |

<a id="phase-2-closeout-evidence"></a>

### Phase 2 evidence and outstanding checks

- **Live worker:** `6ed646d95` ([PR #2841](https://github.com/u2giants/popdam3/pull/2841)), with explicit PopSG sample mode and the [Q43 forward-only decision](docs/decisions/2027-01-01-popsg-vision-tagging-uses-muse-ember-forward-only.md).
- **Bounded sample:** 60/60 unique eligible PopSG files selected, attempted, and completed. Zero failed, unavailable, or missing files, and zero out-of-set writes. All 786/786 saved links were attributed to `meta-direct/muse-ember-1.1`, with zero cross-licensor or brand leaks. Character exact match was 49/60, with 59.5% F1 on the 12 Character-bearing files. `sample_file_ids.json` SHA-256 prefix: `14a8ca6fb4b03f12`. Private archive: `Dropbox/ai/bake-offs/popdam3/2027-01-01-popsg-phase2-sample.zip`, SHA-256 prefix `4feaeac1d521f12a`.
- **Keyword cache (#1499):** [`docs/POPSG.md`](docs/POPSG.md) records that `refresh_style_guide_file_tag_cache` intentionally excludes `vision_ai` links. Picture tags persist in `style_guide_file_tags` without affecting keyword search ranking.
- **Search test set baseline** `before-popsg-ember-sample-20270101` ([run #53158955831](https://github.com/u2giants/popdam3/actions/runs/53158955831)): `sg_guides` 65/65 (p95 2,596 ms), `sg_files` 64/65 (pre-existing `cha-024`, matching the [December 31 run #53017582566](https://github.com/u2giants/popdam3/actions/runs/53017582566); p95 1,728 ms), and `dam` 136/137 (`mng-002`, p95 2,049 ms).
- **Search test set post-sample** `after-popsg-ember-sample-20270101` ([run #53162896333](https://github.com/u2giants/popdam3/actions/runs/53162896333)): `sg_guides` 65/65 (p95 2,427 ms), `sg_files` 64/65 (same pre-existing `cha-024`; p95 1,726 ms), and `dam` 136/137 (`mng-002`, p95 1,872 ms).
- **Gate results:** Scores and missed cases matched baseline across all three surfaces. The `sg_files` 65/65 requirement remains unmet (`cha-024`). The keyword scorecard measures regression with picture tags excluded. Saved links do not prove that updated tags are searchable in live PopSG. The sample does not establish 90% accuracy. Albert’s review of accuracy and cross-Licensor leakage is outstanding.
- **Administrator configuration:** `AI_TAG_POPSG_RUN` uses `meta-direct/muse-ember-1.1` with `run_id: "popsg-ember-20270101"`, `discover: true`, and `untagged_only: true`. `vision-v2` was retained, with zero bulk re-tagging of the existing ~221,000 files.
- **Automatic tagging unverified:** `AUTO_TAG_NEW_FILES` was restored to its prior absent state, which enables automatic tagging by default. This happened before Step 8 passed. No verification of the POP Admin Portal’s `vision_tagging` assignment was recorded. Re-establish the hold in Step 8.1 before continuing.

---

## 1. Ultimate Goal — What We Are Actually Trying to Achieve

PopSG (our licensor-facing style-guide library) uses vision AI to tag visual qualities of artwork files—style, colors, technique, motif, asset type—while letting our own catalog (`character_ids`) supply any licensed characters. Today, PopSG hands the AI two opposite sets of orders at once, causing even our incumbent model to break the no-names rule on nearly half of all files and causing another candidate model to fail almost every file because it obeyed the louder instruction.

When this work is done:
1. PopSG gives every AI model **one clear, self-consistent set of instructions and output fields** (`{ asset_tags, character_ids }`) aligned strictly with what PopSG actually saves.
2. Folder-derived licensor/property names are omitted from the AI prompt, models are instructed never to copy brand/character names from `filename`, and the post-filter cleanly blocks leaked licensed names without deleting valid color/medium tags (`"red"`, `"navy blue"`, `"art"`, `"vector"`).
3. Both candidate models (`z-ai/glm-5.3-flash` and `muse-ember-1.1`) are benchmarked **before production deployment** on a frozen 100-file sample using the exact fixed branch code, giving Albert an honest apples-to-apples comparison before choosing a PopSG model or approving a full library re-tag.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

---

## 2. What This Application Is

- **PopDAM / PopSG** (`u2giants/popdam3`, public repository; default branch `main`, protected; deploys via GitHub Actions and Railway).
- **One codebase, two apps:** `dam.designflow.app` (PopDAM: licensed product DAM with SKUs, ERP metadata, style groups) and `sg.designflow.app` (PopSG: read-only licensor style-guide library organized by scan root → licensor folder → property folder → style-guide folder).
- **Shared database:** Supabase project `qsllyeztdwjgirsysgai`. All schema DDL belongs exclusively to `popcre/shared-db`; `u2giants/popdam3` never adds migrations or DDL.
- **PopSG vision pipeline:** Runs inside the Railway cloud worker (`apps/worker/`), handler `apps/worker/src/handlers/popsg-ai-tag.ts` (operation key `ai-tag-popsg`), configured via `admin_config.AI_TAG_POPSG_RUN` and saving results to `public.style_guide_file_tags` (`source = 'vision_ai'`) and `public.style_guide_tagging_state` (`pipeline = 'vision'`). Deterministic path/folder tags (`licensor`, `property`, `collection`, etc.) are written separately by `tag-popsg-files` (`apps/worker/src/handlers/popsg-tags.ts`).
- **Auto-deploy:** Pushing commits touching `apps/worker/**` to `main` automatically triggers Railway worker deployment.

---

## 3. What Triggered This Work

During the 2026-12-09 comprehensive evaluation of `muse-ember-1.1` across 8 PopDAM/PopSG tasks (`N = 100` frozen `style_guide_files` on Task 2 `ai-tag-popsg`), blind dual judging (`Claude Opus 5.5 medium` + `Gemini 4 Neon`) scored:
- `z-ai/glm-5.3-flash`: **3.095** combined mean (81% Opus wins / 82% Neon wins; 24.5s p50).
- `muse-ember-1.1`: **2.105** combined mean (16% Opus wins / 15% Neon wins; 5.8s p50).

When Albert asked why `muse-ember-1.1` beat GLM/Luna on PopDAM Image Tagging yet lost decisively on PopSG Tagging, inspecting the raw benchmark outputs and `popsg-ai-tag.ts` proved a **production code bug**:
- On the 100 frozen PopSG files, `muse-ember-1.1` put licensor or property names into `asset_tags` on **94/100 files** (vs **45/100 files** for incumbent `z-ai/glm-5.3-flash`), and **407 vs 383** off-list licensed-name tag leaks overall (`99/100` vs `98/100` files).
- Both models received PopDAM's full `buildTaggingSystemPrompt` + `TAG_ASSET_SCHEMA` (both explicitly commanding the model to include licensor and property names in `asset_tags`), primed with the file's `relative_path`, `licensor_name`, `property_folder`, and `style_guide_folder`, followed by a last-line negative override in the user message telling the model *"never put licensor, property or character names in asset_tags"*.
- Additionally, a live read-only `core` probe on `2026-12-10` showed `loadLicensedNames()` pulls **14,572** terms including **22+ common English visual words** such as `hat`, `star`, `fish`, and `flower`. Simply dropping the `guide.allowedNames` exemption without source/allowlist distinction caused **422 / 1,549 tags (27.2%)** to be stripped from GLM's frozen outputs—mostly pure colors (`"navy blue"`, `"red"`, `"brown"`) and controlled mediums (`"art"`, `"line art"`, `"source art"`, `"vector"`).
- Albert directed: *"i want them to be tested against the same exact standard, with the same exact instructions and in a realistic setting"* and requested an implementation plan debated with `/ask-codex`.

---

## 4. Scope — In and Out

### In Scope
1. Creating a dedicated, worker-local PopSG contract (`apps/worker/src/handlers/popsg-tag-contract.ts`) with a contradiction-free system prompt, slim two-field JSON schema (`{ asset_tags, character_ids }`), and focused structured-output validator.
2. Threading optional `{ schema, schemaName, validate }` overrides through **all three validation paths** of `callTagAssetModel` (`apps/worker/src/handlers/ai-tagging-shared.ts:686, 736, 792`) so PopSG reuses Model Pool checks, key lookup, OpenRouter/z.ai/Meta/Anthropic/Colab routing, and content-filter host retries without touching PopDAM callers.
3. Removing raw folder-name / `relative_path` priming from `tagPopSGFile` (`apps/worker/src/handlers/popsg-ai-tag.ts`) while keeping `resolvePopSGGuide` folder matching, licensor-scoped scrape character lookup (`popsg-catalog-guide.ts:91`), and `LICENSOR_CHARACTER_LIST_LIMIT = 400` intact, and adding an explicit *"never copy licensor, property, or character names from the filename"* rule.
4. Upgrading `loadLicensedNames()` + `popsgVisionTags()` (`apps/worker/src/handlers/popsg-ai-tag.ts:50-100`) to **Option B2** (source-precedence + exact whole-tag category allowlist) with no `guide.allowedNames` exemption.
5. Writing full unit tests (`popsg-ai-tag.test.ts` + `ai-tagging-shared` validation paths + replacing the existing real licensed fixture at `popsg-ai-tag.test.ts:50`).
6. Running the **pre-deploy** frozen N=100 `ai-tag-popsg` benchmark (`z-ai/glm-5.3-flash` vs `muse-ember-1.1`, blind dual-judged, including residual motif-loss measurement) **before** merging PR / deploying to Railway, then gating Phase 2 rollout on Search test set (`65/65` PopSG) + owner approval.

### NOT in This Plan
- **Do NOT alter PopDAM (`assets`) tagging behavior, `buildTaggingSystemPrompt`, or `TAG_ASSET_SCHEMA`** in `supabase/functions/_shared/tag-asset-contract.js` or `apps/worker/vendor/tag-asset-contract.js`.
- **Do NOT add DDL or Supabase migrations** in `u2giants/popdam3` (`popcre/shared-db` owns structure).
- **Do NOT modify `tag-popsg-files`** (`apps/worker/src/handlers/popsg-tags.ts`) deterministic folder/path tagging or Search vector weighting.
- **Do NOT trigger a 221,000-file bulk re-tag** (`POPSG_VISION_RULE_VERSION` bump) during Phase 1; bumping `vision-v2` → `vision-v3` happens only in Phase 2 after Step 5 benchmark + Step 7 owner decision.
- **Do NOT hardwire any model ID** (`muse-ember-1.1`, `z-ai/glm-5.3-flash`, etc.) in code (`docs/MODEL_RULES.md`).

---

## 5. Current State of the Code (Verified at `bd04a4a25`)

| Component | Exact Location | Current Behavior |
|---|---|---|
| PopSG operation handler & rule version | `apps/worker/src/handlers/popsg-ai-tag.ts:24` | `POPSG_VISION_RULE_VERSION = "vision-v2"`. |
| PopSG post-filter & persistence | `apps/worker/src/handlers/popsg-ai-tag.ts:50-100,133-157` | `loadLicensedNames()` returns a flat `Set<string>` merging licensors, properties, characters, and aliases. `popsgVisionTags` drops only `offList` (`licensedNames` minus `guide.allowedNames`), saving `character` (`character_ids`) + `asset_tags`. `saveTags` (`line 152`) deletes old `vision_ai` links even under `vision-v2`. |
| PopSG prompt & model call | `apps/worker/src/handlers/popsg-ai-tag.ts:268-290` | Calls `resolvePopSGGuide` (computes `guide.characters` and `guide.allowedNames`); calls PopDAM's `buildImageTaggingPrompt` (injecting `relative_path`, `characters: guide.characters`); injects `licensor_name`, `property_folder`, `style_guide_folder` into the user message before banning them; calls `callTagAssetModel`. |
| PopSG guide resolver | `apps/worker/src/handlers/popsg-catalog-guide.ts:21-26,61-111` | Maps `file.licensor_name` via `POPSG_LICENSOR_CATALOG_MAP`, matches properties within mapped licensors, merges licensor-scoped `scrapeCharacterIds` (`line 91`) capped at `LICENSOR_CHARACTER_LIST_LIMIT` (400). |
| Shared PopDAM contract | `supabase/functions/_shared/tag-asset-contract.js:22-208` (+ mirror `apps/worker/vendor/tag-asset-contract.js`) | Exports `TAG_ASSET_SCHEMA` and `buildTaggingSystemPrompt`. Note: `src/test/worker-tag-contract-sync.test.ts:14` only tests parity between those two PopDAM copies. |
| Shared model caller & validator | `apps/worker/src/handlers/ai-tagging-shared.ts:157-205,277-293,471-606,662-842` | `callTagAssetModel` runs three separate structured-output validation closures: `validateZaiTagData` (`line 686`), `anthropicDirect` (`line 741`), and `runOnce` (`line 792`), all hardcoded to `tagAssetSchemaForCharacters` + `validateTagAssetData` (which requires `ai_description`, `scene_description`, `content_type`). |
| Existing unit tests | `apps/worker/src/handlers/popsg-ai-tag.test.ts:49-62,134-160` | At the base commit, contained a licensed Character fixture and asserted keeping `"Example Show logo"` (`line 61`). |

---

## 6. Key Findings and Root Cause

Inspecting the live PopSG call stack established **five verified findings**:

1. **System prompt contradiction (`supabase/functions/_shared/tag-asset-contract.js:145,151,164,167,169,188,197`):** Instructs the model to write *"for PopDAM search... by licensor, property, character..."*, include *"the licensor and property names in asset_tags"*, output free-text `character_names`, and read `Path: ${asset.relative_path}` (which carries `<Licensor>/<Property>/<StyleGuide>`). `buildImageTaggingPrompt` (`ai-tagging-shared.ts:482-487,604`) also injects global PopDAM `admin_config.TAGGING_INSTRUCTIONS`.
2. **Schema contradiction & wasted output tokens (`TAG_ASSET_SCHEMA` `tag-asset-contract.js:22-108`):** `asset_tags.description` (`line 42`) commands adding licensor and property names; `character_names.description` (`line 86`) solicits free-text character names outside the catalog; `REQUIRED_FIELDS` forces `ai_description`, `scene_description`, and `content_type`, **all discarded** by `popsgVisionTags` (`popsg-ai-tag.ts:50-77`).
3. **User message self-contradiction & filename leakage (`popsg-ai-tag.ts:271-273`):** Echoes `licensor folder`, `property folder`, and `style guide` right before *"never put licensor, property or character names in asset_tags"*, priming instruction-following models (94/100 Ember files, 45/100 GLM files leaked licensor/property terms). Even without folder strings, filenames often embed licensor/property/character words, so the prompt must explicitly prohibit copying names from `filename`.
4. **Filter exemption & flat-set collision trap (`popsg-ai-tag.ts:50-100`):** Exempting `guide.allowedNames` lets own-licensor, own-property, and unselected candidate characters leak into `asset_tags` (contradicting the ban). However, blindly filtering a flat union of all 14,572 `core` names causes 27.2% false-positive drops on ordinary visual tags (`red`, `navy blue`, `art`, `vector`) because `core.character`/`character_alias` contains common words.
5. **Pre-deploy deletion hazard (`popsg-ai-tag.ts:152-155`):** Live `saveTags` deletes existing `vision_ai` tag links on any processed file even under `vision-v2`; reverting deployed worker code cannot restore deleted DB links. Therefore the frozen N=100 benchmark MUST run **before** PR merge/deployment.

---

## 7. Approaches Considered and REJECTED, and Why

| Approach | Why Rejected |
|---|---|
| **Strengthen the user-message ban only** | Leaves system prompt + `TAG_ASSET_SCHEMA` + `Path:` + folder echoing intact; wastes output tokens on unused fields. |
| **Edit PopDAM's `buildTaggingSystemPrompt` / `TAG_ASSET_SCHEMA` with PopSG flags** | Risks regressions to PopDAM tagging, `ai-tag-bakeoff.ts`, and `src/test/worker-tag-contract-sync.test.ts` (note: that test only checks parity between the two PopDAM copies, so it wouldn't catch a PopSG-only regression). |
| **Candidate A (`guide.allowedNames` exemption in `popsgVisionTags`)** | Directly contradicts *"never put licensor, property or character names in asset_tags"* and lets own licensor/property/unselected character names enter `style_guide_file_tags` as `facet: "other"` when `tag-popsg-files` already emits authoritative `licensor`/`property` facets. (Rejected via Codex Round 1 debate.) |
| **Candidate B1 (flat unguarded whole-word stripping of all 14,572 `core` terms across all categories)** | Measured live on frozen GLM N=100 outputs: strips 422/1,549 valid tags (27.2%), including controlled prompt-requested colors (`"red"`, `"navy blue"`, `"brown"`) and mediums (`"art"`, `"line art"`, `"vector"`). (Rejected via Codex Round 2 debate.) |
| **Deploy PR to production first, then benchmark** | Live `saveTags` deletes old `vision_ai` links under `vision-v2` and reverting code cannot restore them. Always benchmark frozen N=100 **before** merging/deploying (`Step 5` before `Step 6`). |
| **Duplicate `callTagAssetModel` HTTP/retry logic inside `popsg-ai-tag.ts`** | Bypasses `requirePooledModel`, z.ai Coding slot wait + overflow, `MODEL_NOT_FOUND_RETRY`, and content-filter host exclusion. |

---

## 8. Design Decisions — Locked (No Open Questions Remain)

All four design points from the 2026-12-10 `/ask-codex` (`gpt-6.2-astra` `low`) 2-round debate are **LOCKED** (`VERDICT: APPROVE`):

1. **Worker-local slim two-field contract (`popsg-tag-contract.ts`):**
   - Put PopSG's dedicated prompt, two-field JSON schema `{ asset_tags, character_ids }`, `popSGTagSchemaForCharacters(binding)`, and `validatePopSGTagData` in `apps/worker/src/handlers/popsg-tag-contract.ts` (zero Edge Function callers exist).
   - Thread optional `{ schema, schemaName, validate }` overrides through **all three validation paths** of `callTagAssetModel` (`ai-tagging-shared.ts:686, 736, 792`), leaving PopDAM's `tag-asset-contract.js` and callers unchanged.
2. **Omit folders from AI prompts only; keep DB resolver unchanged:**
   - Pass ONLY `filename` and `file_extension` (plus visual prompt rules and supplied `Characters` catalog) to `buildPopSGTaggingSystemPrompt` and the user message—omitting `relative_path`, `licensor_name`, `property_folder`, and `style_guide_folder`.
   - Include an explicit prompt rule: *"Use the filename and file extension only for format/layout cues (such as PSD layers, mockup, pattern, badge); never copy licensor, property, studio, brand, or character names from the filename into `asset_tags`."*
   - Keep `resolvePopSGGuide` folder matching, licensor-scoped `scrapeCharacterIds` (`popsg-catalog-guide.ts:91`), and `LICENSOR_CHARACTER_LIST_LIMIT = 400` unchanged.
3. **Option B2 source-precedence + exact whole-tag category allowlist (`loadLicensedNames` + `popsgVisionTags`):**
   - Preserve each normalized term's catalog source(s) (`licensor`, `property`, `character`, `character_alias`, plus `wordCount > 1` vs `=== 1`) instead of collapsing into a flat `Set<string>`.
   - **Rule precedence (strict):**
     1. Drop the `guide.allowedNames` exemption completely.
     2. **Always block** any `asset_tags` entry matching (exact or whole-word `containsName`) ANY `licensor` name, ANY `property` name, OR ANY **multi-word** `character` / `character_alias` name—regardless of `category`.
     3. When a match comes **exclusively** from one or more **single-word** `character` or `character_alias` entries (and does NOT match any `licensor`, `property`, or multi-word character/alias), allow the tag **if and only if** the **entire normalized tag** is present in the explicit approved visual allowlist for that exact category:
        - `category === "color"`: approved color words/phrases (exact color dictionary, e.g., `"red"`, `"navy blue"`, `"brown"`, `"gray"`, `"grey"`, `"silver"`, `"gold"`, `"rose"`, etc.). **A model-supplied `color` category label alone NEVER exempts a non-color word** (e.g., `{ tag: "Example Hero", category: "color" }` is still blocked).
        - `category === "file_type"` or `category === "technique"`: exact controlled visual format/medium terms from our prompt (e.g., `"art"`, `"source art"`, `"style guide art"`, `"character art"`, `"line art"`, `"vector"`, `"flat vector"`, `"vector illustration"`, `"product mockup"`).
     4. If a matched term overlaps both `licensor`/`property` and single-word `character` (e.g., a character sharing a property name), the `licensor`/`property` block wins unconditionally.
4. **Retain `POPSG_VISION_RULE_VERSION = "vision-v2"` in Phase 1 & benchmark BEFORE deploy:**
   - Do NOT bump `vision-v2` → `vision-v3` in Phase 1, and execute the frozen N=100 read-only benchmark (**Step 5**) **before** merging/deploying to Railway (**Step 6**).

---

## 9. Implementation & Verification Plan

### Phase 1 — Code Fix, Pre-Deploy Benchmark, and Deployment

#### Step 1 — Add `apps/worker/src/handlers/popsg-tag-contract.ts` (`lead-only`: defines production PopSG prompt & schema semantics)
- **Target:** New file `apps/worker/src/handlers/popsg-tag-contract.ts`.
- **Behavior:**
  - Export `POPSG_TAG_SCHEMA_NAME = "popsg_tag_asset"`, `POPSG_TAG_REQUIRED_FIELDS = ["asset_tags", "character_ids"]`, and `POPSG_TAG_ASSET_SCHEMA` (`additionalProperties: false`):
    - `asset_tags`: `array` (`minItems: 4`, `maxItems: 18`), item fields `tag`, `category` (`enum: ASSET_TAG_CATEGORIES`), `confidence` (`0..1`), `evidence` (non-empty `string[]`). Description explicitly requests concise visual/format search terms only and strictly forbids licensor, property, studio, brand, or character names.
    - `character_ids`: `array` of UUID strings matching the supplied catalog (`popSGTagSchemaForCharacters(binding)` produces `items: { type: "string", enum: ids }` or `{ maxItems: 0 }` when `binding` is `[]`, reusing `normalizeCharacterIds` from `ai-tagging-shared.js`).
  - Export `buildPopSGTaggingSystemPrompt({ filename, fileExtension, characters })`:
    - Pure PopSG instructions: describes visual qualities (`file_type`, `view`, `scene`, `color`, `visible_content`, `technique`, `other`) using PopSG controlled visual terms (`art`, `line art`, `vector`, `product mockup`, `packaging design`, `tech pack`, etc.); instructs character identification **only** via `character_ids` from the supplied taxonomy list (or `[]` if none); states explicitly to use `filename`/`fileExtension` only for format hints and never copy licensor, property, studio, or character names from `filename`. Zero `Path:`, zero ERP/SKU/`cover_description`/`ai_description`/`scene_description`/`character_names`, zero `admin_config.TAGGING_INSTRUCTIONS`.
  - Export `validatePopSGTagData(raw, binding?)`: first requires `Array.isArray(raw.character_ids)` on the original payload, then calls `normalizeTagAssetData(raw, dropped)` and checks `asset_tags` (`4..18` distinct non-empty items with valid category, confidence `0..1`, non-empty `evidence[]`) + calls `validateTagCharacterBinding(value.character_ids, binding)` when `binding !== undefined`. Returns `{ value, dropped }`.
  - Export exact Option B2 category allowlists (`POPSG_APPROVED_COLOR_TAGS`, `POPSG_APPROVED_MEDIUM_TAGS`) with clean unit-testable helper exports.
- **Dependencies:** None (all design decisions locked in Section 8).
- **Verification gate:** `cd apps/worker && npm run build` exits `0`.

#### Step 2 — Extend `callTagAssetModel` with schema/validator overrides (`lead-only`: shared multi-provider transport)
- **Target:** `apps/worker/src/handlers/ai-tagging-shared.ts:662-842`.
- **Behavior:**
  - Add optional trailing parameter `options?: { schemaName?: string; schema?: Record<string, unknown>; validate?: (raw: Record<string, unknown>, droppedOut: string[]) => Record<string, unknown> }` to `callTagAssetModel`.
  - Compute `effectiveSchemaName = options?.schemaName ?? "tag_asset"` and `effectiveSchema = options?.schema ?? tagAssetSchemaForCharacters(characterCatalogIds)`.
  - Pass `effectiveSchemaName`, `effectiveSchema`, and a unified validation helper honoring `options?.validate` into **all three execution paths**:
    1. `zaiCodingOnly` (`lines 702-707`)
    2. `zaiCodingBusyAwareCompletion` (`lines 717-724`)
    3. `anthropicDirect` (`lines 736-742`) plus the main `runOnce` (`lines 780-806`, used by OpenRouter, Meta Direct, and Google Colab).
  - Leave every existing PopDAM call site (`ai-tagging.ts`, `ai-tag-bakeoff.ts`) unchanged so PopDAM behavior stays identical.
- **Dependencies:** Step 1.
- **Verification gate:** `cd apps/worker && npm run build` + PopDAM tests (`ai-tagging.test.ts`, `ai-tagging-contract-repair.test.ts`, `character-reference-validation.test.ts`) pass with 0 failures.

#### Step 3 — Wire `tagPopSGFile`, `loadLicensedNames()`, and `popsgVisionTags()` in `popsg-ai-tag.ts` (`lead-only`: production PopSG output & DB tag writes)
- **Target:** `apps/worker/src/handlers/popsg-ai-tag.ts:50-100,241-317`.
- **Behavior:**
  - Replace flat `Set<string>` return from `loadLicensedNames()` with structured `LicensedNameCatalog` preserving source roles (`licensors: Set<string>`, `properties: Set<string>`, `multiWordCharacters: Set<string>`, `singleWordCharacters: Set<string>`) built from `core.licensor`, `core.property`, `core.character`, and `core.character_alias` (`>=3` normalized chars; keep `popsgVisionTags` accepting either a legacy `ReadonlySet<string>` for backward compatibility or `LicensedNameCatalog` so tests are clean).
  - Populate the property set from `core.property.name`, `short_name`, `nickname`, and `submission_property_name`, matching the guide resolver's name fields. Apply the same normalization to each non-empty value.
  - Add a PopSG-only run validation path in `handlePopSGAiTag` that accepts prefixed `meta-direct/<model>` selections in `AI_TAG_POPSG_RUN` alongside the existing routes. Keep the PopDAM parallel-run model policy unchanged. Pass the exact pooled ID through `getAiTaggingApiKey(model)` and `callTagAssetModel` so the existing Meta key lookup, pool enforcement, and Meta transport are used. Keep the model ID configurable.
  - Update `popsgVisionTags(tagData, model, licensedNames, guide)` to implement Locked Decision 3 (Option B2 strict source precedence + exact category allowlist), with zero `guide.allowedNames` exemption.
  - Update `tagPopSGFile`:
    - Keep `resolvePopSGGuide` + `scrapeCharacterIds` + `LICENSOR_CHARACTER_LIST_LIMIT = 400` unchanged.
    - Build prompt with `buildPopSGTaggingSystemPrompt({ filename: file.filename, fileExtension: file.file_extension, characters: guide.characters })` (via `deps.buildPrompt` if supplied for test mocking) — omitting `relative_path`, `licensor_name`, `property_folder`, and `style_guide_folder`.
    - Use clean user text: `"Analyze this style-guide artwork image and return structured tags matching the popsg_tag_asset schema."`
    - Pass `{ schemaName: POPSG_TAG_SCHEMA_NAME, schema: popSGTagSchemaForCharacters(catalogIds), validate: ... }` to `callTagAssetModel`.
    - **Retain `POPSG_VISION_RULE_VERSION = "vision-v2"` (`line 24`).**
- **Dependencies:** Steps 1 & 2.
- **Verification gate:** `cd apps/worker && npm run build` exits `0`.

#### Adversarial-Cases Table (Trust Boundary: External NAS metadata + External AI Model JSON)

| Boundary Input | Hostile / Edge Case | Expected Behavior | Proving Test (Step 4) |
|---|---|---|---|
| **AI Model JSON** (`tagData`) | Model emits own `licensor` or `property` name (`"Licensor A"`, `"Example Show"`, `"Example Show logo"`), or multi-word character/alias | Dropped unconditionally before persistence regardless of `category` (no `guide.allowedNames` exemption) | `popsg-ai-tag.test.ts`: `"drops licensor, property, and multiword character names across all categories (including compounds)"` |
| **AI Model JSON** (`tagData`) | Name appears in BOTH `licensor`/`property` AND single-word `character` catalog (`"Red"` as both property & character alias, tagged `category: "color"`) | `licensor`/`property` precedence wins and **blocks** the tag | `popsg-ai-tag.test.ts`: `"blocks single-word allowlisted term when it overlaps with a licensor or property name"` |
| **AI Model JSON** (`tagData`) | Single-word character/alias (`"Hero"`) mislabeled with `category: "color"` (`{ tag: "Hero", category: "color" }`) vs exact approved visual tag (`{ tag: "navy blue", category: "color" }`, `{ tag: "line art", category: "technique" }`) | Mislabeled `"Hero"` is **blocked** (category label grants no exemption); exact allowlisted `"navy blue"` and `"line art"` are **kept** | `popsg-ai-tag.test.ts`: `"allows single-word character collisions only for exact approved visual tags and rejects mislabeled characters"` |
| **AI Model JSON** (`tagData`) | Character alias (`>=3` chars) vs short string (`<3` chars) vs substring inside unrelated word (`"cat"` inside `"category"` or `"red"` inside `"centered"`) | Alias `>=3` chars blocked cleanly; `<3` char strings ignored by `loadLicensedNames`; word-boundary `containsName` preserves non-matching substrings | `popsg-ai-tag.test.ts`: `"enforces word boundaries and 3-char alias threshold without dropping unrelated substrings"` |
| **AI Model JSON** (`tagData`) | Post-filter strips all `asset_tags` and `character_ids` is `[]` (empty result) | `saveTags` throws `"No usable tags"` and records failed attempt rather than writing empty/zero-tag completion | `popsg-ai-tag.test.ts`: `"fails attempt cleanly when post-filter strips every usable tag"` |
| **AI Model JSON** (`tagData`) | Empty catalog (`guide.characters = []`) returns foreign/invented `character_ids`, or slim output omits PopDAM fields (`ai_description`, `scene_description`, `content_type`) | Slim validator accepts missing PopDAM fields; `popSGTagSchemaForCharacters([])` enforces `maxItems: 0` and rejects foreign UUIDs | `popsg-ai-tag.test.ts`: `"accepts slim PopSG payload and enforces empty catalog & foreign character UUID rejection across validation paths"` |
| **Transport** (`callTagAssetModel`) | PopSG validation & schema overrides executed under each of the 3 branches (`zaiCodingOnly`, `zaiCodingBusyAwareCompletion`, `anthropicDirect`/`runOnce`) | All 3 branches invoke PopSG `schema`, `schemaName`, and `validate` rather than PopDAM's hardcoded schema/validator | `ai-tagging-shared` / `popsg-ai-tag.test.ts`: `"threads PopSG schema and validator overrides through z.ai, Anthropic direct, and OpenRouter/Meta paths"` |
| **NAS File Metadata** (`file`) | Hostile folder/path (`relative_path: "LicensorA/PropertyB/StyleGuide/art_01.psd"`, `licensor_name: "LicensorA"`, `property_folder: "PropertyB"`) | System + user prompts exclude all folder/path strings and explicitly warn against copying names from `filename` | `popsg-ai-tag.test.ts`: `"tagPopSGFile prompt excludes folder metadata and carries explicit no-copy-from-filename rule"` |

#### Step 4 — Write & run unit tests (`helper-ok` with lead review)
- **Target:** `apps/worker/src/handlers/popsg-ai-tag.test.ts` (and `apps/worker/src/handlers/popsg-catalog-guide.test.ts` check).
- **Behavior:**
  - Replace the licensed Character fixture at `popsg-ai-tag.test.ts:50` with a synthetic fixture (`"Synthetic Hero"`).
  - Update the `"Example Show logo"` assertion (`line 61`) to match Locked Decision 3 (Option B2 drops `"Example Show logo"`).
  - Add all 8 test cases from the Adversarial-Cases Table above (using synthetic names only!).
  - With four valid tags, verify that a JSON-object response missing `character_ids` fails validation and that the same payload with explicit `character_ids: []` passes. Keep the foreign-ID rejection case.
  - Exercise the property-name loader and filter together. Give a synthetic property distinct name fields and verify that a compound tag such as `Example Nickname logo`, whose only match is the nickname, is dropped.
  - Exercise the pooled `meta-direct/muse-ember-1.1` config through `handlePopSGAiTag` with a matching run ID and a mocked candidate page and Meta transport. Assert the file reaches the Meta call with the configured ID and Meta key, and assert the bare ID is rejected before candidate fetch.
- **Stop-and-ask trigger:** If any PopDAM test fails after Step 2/3 edits, OR if `zaiCodingBusyAwareCompletion` / `anthropicDirect` mocking requires refactoring non-exported helpers in `ai-tagging-shared.ts`, stop and ask the lead.
- **Dependencies:** Steps 1–3.
- **Verification gate:**
  - `cd apps/worker && npm run build && npm test` (all worker tests pass, 0 failures)
  - Root: `npm run typecheck` and `npx vitest run src/test/worker-tag-contract-sync.test.ts src/test/tag-asset-contract.test.ts` pass 100%.

#### Step 5 — **Pre-deploy** frozen N = 100 A/B benchmark (`lead-only`: fair model comparison before touching production)
- **Target:** Scratch benchmark suite reusing the exact frozen N = 100 `dataset.json` + thumbnails from Task 2, running against the branch's compiled `buildPopSGTaggingSystemPrompt`, `popSGTagSchemaForCharacters`, and `popsgVisionTags` (Option B2) **before** merging/deploying to Railway.
- **Behavior:**
  - Recover the original 2026-12-09 Task 2 manifest and original thumbnail bytes from that evaluation's owner. The STATUS table and benchmark record give the verified bundle location and digest. Before running either model, deposit the recovered bundle in an access-controlled artifact store, record its authorized retrieval locator and SHA-256 in the Step 5 evidence, and verify that a reviewer can retrieve it and reproduce the digest. Include `dataset.json` and a checksum inventory for all 100 thumbnails, and verify the manifest IDs against the original Task 2 run records. Keep licensed files and manifest contents out of Git. Hold Step 5 and the implementation merge if the original inputs cannot be recovered and verified.
  - Have two reviewers independently label the visible in-catalog character IDs for each frozen thumbnail while blinded to model outputs. Adjudicate disagreements and freeze a separate label file keyed by manifest file ID, with an explicit empty array for images with no visible in-catalog character. Record its SHA-256 with the private bundle evidence. Score both models against this same label file, counting predictions missing from the reference as false positives and missed reference IDs as false negatives. Use candidate lists for output validation.
  - Run both `z-ai/glm-5.3-flash` and `meta-direct/muse-ember-1.1` on all 100 frozen items using the tested worker routes.
  - Measure: schema pass %, errors, raw rule-break leak rate (`licensor`/`property`/`character` names emitted in raw `asset_tags`), post-B2 saved visual tag count, **residual motif losses** (count & examples of visual motif nouns like `"fish"`, `"star"`, `"flower"`, `"crown"` dropped by single-word character collisions across both models), `character_ids` recall/precision, latency (`p50`/`p95`), and cost per 1k.
  - Run blind shuffled dual judging (`Claude Opus 5.5` medium + `Gemini 4 Neon`) and save a dedicated updated benchmark report artifact.
- **Dependencies:** Step 4 green.
- **Verification gate:** Verified private retrieval locator and input and label digests, `100/100` completions per model, `100/100` dual blind judge evaluations, and exact residual-motif-loss metrics documented.

#### Step 6 — Branch PR, CI, merge, and Railway deploy (`lead-only`: GitHub PR/merge & production verify)
- **Behavior:** After verifying Step 5 confirms clean prompt behavior without unacceptable regressions: verify `GIT_COMMITTER_IDENT = Albert Hazan <u2giants@users.noreply.github.com>`, commit only owned files on a feature branch off `origin/main`, run `ai-doc-safety`, open signed PR (`ai-gh-signature`), wait for green CI (`CI` + `shared-db guard` + `Task Gates`), merge (never `--admin` or `--squash`), and verify Railway `apps/worker` deployment succeeded at the merge SHA (`POPSG_VISION_RULE_VERSION` still `"vision-v2"`, zero automatic 221k re-tag).
- **Dependencies:** Step 5.
- **Verification gate:** `gh pr view` `MERGED`, CI green on merge SHA, Railway deployment `SUCCESS` on merge SHA.

---

### Phase 2 — Gated Model Decision & Optional Re-Tag (Only After Phase 1 Step 6)

#### Step 7 — Owner decision gate (`lead-only`: business/model choice)
- **Behavior:** Present Step 5's clean apples-to-apples PopSG benchmark (`z-ai/glm-5.3-flash` vs `muse-ember-1.1`, raw vs post-B2 leakage, quality scores, residual motif loss, latency, cost) to Albert:
  - Decide whether to switch `AI_TAG_POPSG_RUN` model in config/Model Pool (zero code hardwiring).
  - Decide whether to bump `POPSG_VISION_RULE_VERSION` to `"vision-v3"` to re-tag existing `~221k` `vision-v2` files (or stay on `vision-v2` forward-only).
- **Dependencies:** Step 6.
- **Verification gate:** Explicit owner decision recorded in `docs/decisions/`.

#### Step 8 — Search test set gate & approved rollout (`lead-only`: mandatory live regression proof)
- **Behavior:** If owner approves switching model and/or bumping `POPSG_VISION_RULE_VERSION` to `"vision-v3"`:
  1. Confirm the chosen model's exact routed ID is in the Model Pool. Hold automatic queueing with `AUTO_TAG_NEW_FILES = {"enabled": false}` and record its prior value. Stop queued, running, or auto-resumable `ai-tag-popsg` work, wait for in-flight batches to finish, and suspend manual discover starts. Take and save a scored **Search test set** baseline for both PopSG surfaces before any sample or rollout writes.
  2. For either approval, freeze 50–300 unique eligible file UUIDs and use a dedicated run ID with an explicit PopSG sample mode. Implement and test this mode in `handlePopSGAiTag` before starting the sample. Require the run ID and a validated ID list, query active files with thumbnails using an ID predicate on every page, and finish at exhaustion of that set. Fail closed on missing or invalid sample configuration, and refuse discover operations while the sample config is active. Allow intentional re-tagging of completed files within the set so a model-only sample exercises existing artwork. Test malformed IDs, out-of-set rows, pagination and restart behavior, and the refusal to fall back to discovery. Keep the automatic hold in place.
  3. Compare before/after PopSG vision state and `vision_ai` file links by file ID, including failed attempts and partial writes. Require zero changed IDs outside the frozen set, report attempted and completed counts against the selected count, and review any missing files or failures. Verify the sampled writes are searchable and score both PopSG surfaces against baseline before releasing the run. Require both scores to meet or beat baseline and reach at least `65/65`, and require owner review confirming at least 90% visual/character accuracy and zero cross-licensor leaks. If a full re-tag is approved, deploy `vision-v3` with automatic queueing held and start it separately with a new discover run ID. For model-only approval, keep the rollout forward-only after the sample.
  4. After the approved writes finish (the full re-tag when approved, otherwise the model-only sample, whose post-sample scorecard serves as the final result), verify keyword cache catch-up for that write scope and confirm changed tags are searchable through the live PopSG search path. Record the post-write **Search test set** result using the same cases and scoring as the baseline. For a full re-tag, run it again after the full set of writes is searchable. Require both `sg_guides` and `sg_files` to meet or beat baseline and score at least `65/65`. Keep automatic queueing held through this gate, clear the sample configuration, and independently verify and record `meta-direct/muse-ember-1.1` in both `AI_TAG_POPSG_RUN` and the POP Admin Portal’s `vision_tagging` assignment. Restore the prior automatic setting only after all Step 8 checks and owner review pass.
  5. On completion, mark all `STATUS` rows ✅ with artifact/SHA/run evidence, update `docs/POPSG.md`, run `ai-doc-health --repo . --fix-index`, and delete the paired handoff.
- **Dependencies:** Step 7.
- **Verification gate:** Recorded sample ID and count reconciliation, baseline and post-write **Search test set** workflow URLs with both PopSG scores, proof that the approved writes are searchable, and verified Railway deployed SHA.

---

## 10. Tests Required

1. **New/updated unit tests in `apps/worker/src/handlers/popsg-ai-tag.test.ts`** (all synthetic names):
   - Replace the licensed Character fixture at `line 50` with `"Synthetic Hero"`; update `"Example Show logo"` expectation (`line 61`) to match Option B2.
   - Option B2 source-precedence & allowlist checks: drops licensors, properties, multi-word characters/aliases unconditionally; blocks overlapping `licensor`/`property` + `character` even if allowlisted; blocks single-word character mislabeled `category: "color"`; allows exact allowlisted color/medium tags (`"navy blue"`, `"line art"`, `"art"`, `"vector"`); enforces `>=3`-char alias threshold + whole-word boundaries; fails cleanly (`"No usable tags"`) when all tags are filtered out.
   - Schema & transport checks: `validatePopSGTagData` accepts slim `{ asset_tags, character_ids }` without PopDAM fields; `popSGTagSchemaForCharacters([])` enforces `maxItems: 0`; foreign `character_ids` rejected; **all three** `callTagAssetModel` validation paths (`ai-tagging-shared.ts:686, 736, 792`) honor PopSG `schema`/`validate` overrides.
   - Prompt hygiene check: `tagPopSGFile` / `buildPopSGTaggingSystemPrompt` contains zero `Path:`, zero licensor/property/style-guide folder strings, zero contradictory PopDAM instructions, and includes the explicit no-copy-from-filename rule.
2. **Existing regression suites that must stay green:**
   - `cd apps/worker && npm run build && npm test`
   - Root: `npm run typecheck` and `npx vitest run src/test/worker-tag-contract-sync.test.ts src/test/tag-asset-contract.test.ts`

---

## 11. Constraints, Standing Rules, and Gotchas

1. **Public repo IP hygiene:** Never put real licensor, property, character names, SKUs, or real NAS filenames into code, comments, tests, PRs, or plans (`ai-doc-safety` checks prose changes).
2. **PopDAM contract untouched:** `supabase/functions/_shared/tag-asset-contract.js` and `apps/worker/vendor/tag-asset-contract.js` must remain unchanged and identical (`worker-tag-contract-sync.test.ts`).
3. **Never hardwire model names:** Always read from `AI_TAG_POPSG_RUN` / `requirePooledModel`.
4. **No `shared-db` DDL here:** All DB structure changes belong exclusively in `popcre/shared-db`.
5. **Pre-deploy benchmark safety (`saveTags` deletion hazard):** Live `saveTags` (`popsg-ai-tag.ts:152`) deletes old `vision_ai` links even under `vision-v2`; reverting worker code cannot restore deleted links. Run the frozen N=100 benchmark (**Step 5**) **before** merging/deploying (**Step 6**), and retain `POPSG_VISION_RULE_VERSION = "vision-v2"` throughout Phase 1.
6. **Worktree & Git workflow:** Never edit canonical `d:\repos\popdam3`; always work in a dedicated worktree off `origin/main`, verify `GIT_COMMITTER_IDENT = Albert Hazan <u2giants@users.noreply.github.com>`, sign PRs with `ai-gh-signature`, never use `--admin` or `--squash`, and wait cleanly for CI/deploy (no hold >30 min). Quote human-facing times in EST.

---

## 12. Access and Environment

- **Repository:** `u2giants/popdam3` (`main` branch), worktree under `d:\repos\popdam3-worktrees\`.
- **Supabase project:** `qsllyeztdwjgirsysgai` (Service Role Key in 1Password vault `vibe_coding`, item `"Supabase Runtime Keys - shared POP database (production)"` — never print values).
- **AI provider keys:** 1Password vault `vibe_coding` / `admin_config` (OpenRouter, Meta Model API, Anthropic, OpenAI, Google) — never print values.
- **Deploy / CI verification:** `gh` CLI (authenticated as `u2giants`) for CI & GitHub Actions (`Search test set`), Railway CLI/MCP for worker deploy SHA confirmation.
- **Local verification commands:**
  - `npm run typecheck` (repo root)
  - `npx vitest run src/test/worker-tag-contract-sync.test.ts src/test/tag-asset-contract.test.ts` (repo root)
  - `cd apps/worker && npm run build && npm test`

---

## 13. Definition of Done, Risks, and Rollback

### Definition of Done
- **Phase 1 Done:** Prompt/schema/Option-B2 filter code & unit tests green, pre-deploy frozen N=100 A/B benchmark complete with residual motif-loss measurement and Opus 5.5 + Gemini 4 Neon blind report, PR merged, CI green, Railway worker deployed SHA verified (`vision-v2` retained), zero PopDAM regression.
- **Overall Plan Done:** Step 8 passes with both PopSG scores at least 65/65 and no regression, live proof that sampled tags are searchable, Albert’s acceptance of at least 90% visual/Character accuracy and zero cross-Licensor leaks, and both model assignments verified. Keep `vision-v2` with no bulk re-tag. Record the evidence, complete STATUS, update the guide and index, and delete the paired handoff only then.

### Risks & Mitigation / Rollback
- **Residual motif losses under Option B2:** Step 5 explicitly measures ordinary visual motif words (e.g., `"fish"`, `"star"`, `"flower"`, `"crown"`) colliding with `character`/`character_alias` on both models' frozen N=100 outputs BEFORE live deployment so any needed motif allowlist expansion can be judged from real data.
- **Schema rejection on a provider:** Testing `popSGTagSchemaForCharacters` in unit tests across all 3 `callTagAssetModel` paths AND in Step 5 against both live APIs verifies structured-output compatibility before deploy.
- **Rollback:** Phase 1 changes have zero destructive DB effects until `ai-tag-popsg` runs; reverting the Phase 1 PR on `main` auto-redeploys the prior `apps/worker` build on Railway in ~2 minutes.

---

## Mandatory Self-Audit Answers

1. **Could a brand-new AI session with no project knowledge and no context from this conversation execute this plan to perfection, without asking anything?**
   The Step 5 benchmark requires the evaluation owner to recover and identify the original private inputs. Sections 1–4 explain PopDAM vs PopSG, the 2026-12-09 bug trigger, and strict boundaries; Sections 5–8 name every file/line, all five root-cause findings (including `loadLicensedNames` 14,572-term collision evidence and `saveTags` deletion hazard), rejected alternatives, and all four locked design decisions; Sections 9–10 provide ordered steps, exact Option B2 source-precedence + allowlist rules, a complete 8-row adversarial test table, and explicit verification gates.

2. **Does the plan carry every piece of background, nuance, and reasoning currently held — including what we ruled out and why?**
   **Yes.** Section 6–8 capture all four prompt/schema/user/filter contradictions, why Candidate A and unguarded B1 both failed, the Codex Round 1 & Round 2 critiques (`ai-tagging-shared.ts:686,736,792` 3-path validation, `popsg-catalog-guide.ts:91` scrape cap preservation, `popsg-ai-tag.test.ts:50` fixture replacement, `saveTags` pre-deploy benchmark ordering), and why `vision-v2` stays fixed during Phase 1.

3. **Is the ultimate goal stated clearly enough that the implementer could make a correct judgment call if a step turns out to be wrong?**
   **Yes.** Section 1 puts contradiction-free PopSG instructions, catalog-bound characters, clean visual tags, and fair pre-deploy A/B benchmarking upfront with the explicit rule: *"If a step conflicts with this goal, the goal wins — stop and flag it."*

---

## Lead Launch Prompt

Historical Phase 1 prompt only. Resume at the open Step 8 in STATUS.

```text
Read plan_popsg_prompt_alignment.md (STATUS table first) and AGENTS.md.
Work in a fresh worktree off origin/main (never edit the canonical checkout). All design decisions in Section 8 are locked. Execute Phase 1 in strict order: you (lead) perform every lead-only step (Step 1 contract, Step 2 callTagAssetModel 3-path hooks, Step 3 popsg-ai-tag.ts + Option B2 filter while keeping vision-v2, Step 5 pre-deploy frozen N=100 A/B benchmark measuring residual motif loss BEFORE touching production, and Step 6 PR/merge/Railway deploy verify).

For helper-ok Step 4 (unit tests in popsg-ai-tag.test.ts + provider validation tests), delegate strictly to your smaller helper model:
"Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model."
Model-tier delegation rules: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
Helpers must return finished work or an evidenced blocker, make no design decisions, never merge or post to GitHub, stop and escalate on any trigger, and be taken back if stuck for 30 minutes.

Complete Step 5's pre-deploy benchmark before merging and deploying implementation code. In Phase 2, hold automatic runs and capture the baseline before sample writes. Start a full-library re-tag only after owner approval and sample acceptance, then score search once the approved writes are searchable. Update the STATUS table at each step with concrete artifacts, commands, and commit SHAs.
```
