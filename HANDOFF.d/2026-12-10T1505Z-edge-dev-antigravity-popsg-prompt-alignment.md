---
summary: Open handoff for fixing PopSG vision tagging prompt contradictions and running a fair apples-to-apples PopSG model re-evaluation.
kind: handoff
status: open
read-when: Continuing or starting implementation of plan_popsg_prompt_alignment.md.
issue: none
repo: u2giants/popdam3
---

# Handoff — PopSG Vision Prompt Alignment & Fair Model Re-Test

- **Primary plan:** [`plan_popsg_prompt_alignment.md`](../plan_popsg_prompt_alignment.md) (read its `STATUS` table first; start at the first `⬜ open` row).
- **Repo / Base:** `u2giants/popdam3`, `main` at `bd04a4a25`.

## 0. Status Snapshot
- Planning and 2-round `/ask-codex` debate (`gpt-6.2-astra` low, `VERDICT: APPROVE`) are complete and incorporated into [`plan_popsg_prompt_alignment.md`](../plan_popsg_prompt_alignment.md).
- **No implementation code has been changed yet.** All work starts from **Phase 1, Step 1** in [`plan_popsg_prompt_alignment.md`](../plan_popsg_prompt_alignment.md).

## 1. Ultimate Goal
PopSG vision tagging (`ai-tag-popsg`) must run with a single, contradiction-free system prompt, slim two-field schema (`{ asset_tags, character_ids }`), and strict name-ban post-filter so models tag visual attributes cleanly, pick characters strictly from the supplied catalog (`character_ids`), and never get penalized for following contradictory PopDAM instructions — enabling an apples-to-apples pre-deploy re-test of `z-ai/glm-5.3-flash` vs `muse-ember-1.1`.

## 2. Current State of the Code (Verified at `bd04a4a25`)
- `apps/worker/src/handlers/popsg-ai-tag.ts:269-273` calls `buildImageTaggingPrompt` (PopDAM's contract) while passing raw `licensor_name`, `property_folder`, and `style_guide_folder` into the user message alongside *"never put licensor, property or character names in asset_tags"*.
- `supabase/functions/_shared/tag-asset-contract.js:22-208` (mirrored to `apps/worker/vendor/tag-asset-contract.js`) explicitly commands including licensor and property names in `asset_tags`, requests free-text `character_names`, and requires unused PopDAM fields (`ai_description`, `scene_description`, `content_type`).
- `apps/worker/src/handlers/popsg-ai-tag.ts:62-68,86` unions `licensor`, `property`, `character`, and `character_alias` into a flat set (`loadLicensedNames()`) and exempts `guide.allowedNames` in `popsgVisionTags`, letting own-licensor/property/unselected-character names leak into `style_guide_file_tags`. Conversely, unguarded whole-word removal of all 14,572 `core` terms drops 27.2% of valid colors/mediums (`red`, `navy blue`, `art`, `vector`) because `core.character`/`character_alias` contains ordinary English nouns; hence **Option B2** (source-precedence + exact category allowlist) is locked in Section 8 of the plan.
- `apps/worker/src/handlers/popsg-ai-tag.test.ts:50` still carries an older real-character test fixture (`"Batman"`); Step 4 replaces it with synthetic names (`"Example Hero"`, `"Example Show"`).

## 3. Immediate Next Step
Start at **Phase 1, Step 1** of [`plan_popsg_prompt_alignment.md`](../plan_popsg_prompt_alignment.md) in a fresh worktree off `origin/main`, update its `STATUS` table at each step, and complete **Phase 1, Step 5 (pre-deploy frozen N = 100 A/B benchmark)** **before** Step 6 PR merge / Railway deploy.

## 4. Traps & Constraints
- **Public repo:** never write real licensor, property, character names, SKUs, or NAS paths into code, docs, tests, issues, or PRs.
- **PopDAM parity:** `src/test/worker-tag-contract-sync.test.ts:14` compares `supabase/functions/_shared/tag-asset-contract.js` and `apps/worker/vendor/tag-asset-contract.js` byte/behavior-wise; keep PopDAM's contract untouched and test every `callTagAssetModel` validation path separately (`ai-tagging-shared.ts:686,736,792`).
- **Pre-deploy benchmark order:** `saveTags` (`popsg-ai-tag.ts:152`) deletes old `vision_ai` links unconditionally even under `vision-v2`, and reverting code cannot restore deleted links. Always benchmark the branch locally (**Step 5**) before merging/deploying (**Step 6**), and retain `POPSG_VISION_RULE_VERSION = "vision-v2"` throughout Phase 1.
- **Shared DB gatekeeper:** no DDL in `u2giants/popdam3`; structure lives in `popcre/shared-db`.
