---
summary: "Albert Hazan chose Muse Ember 1.1 for PopSG vision tagging from this rollout onward, with vision-v2 and no bulk re-tag of existing files."
kind: decision
status: current
read-when: choosing the PopSG vision tagging model, preparing its rollout, or deciding whether to re-tag existing files
---

# PopSG vision tagging uses Muse Ember 1.1 forward-only

Albert Hazan's ruling in chat on 2027-01-01:

> "Q43: Switch PopSG vision tagging to Muse Ember 1.1 and don't re-tag existing files"

After [Phase 2 Step 8](../../plan_popsg_prompt_alignment.md#step-8--search-test-set-gate--approved-rollout-lead-only-mandatory-live-regression-proof) passes, PopSG uses `meta-direct/muse-ember-1.1` in the `AI_TAG_POPSG_RUN` configuration for administrator runs and in the POP Admin Portal's `vision_tagging` assignment for automatic runs. Keep `POPSG_VISION_RULE_VERSION = "vision-v2"`. Existing completed files in the library of about 221,000 files are excluded from bulk re-tagging.

The rollout requires a frozen sample of 50–300 eligible files and a scored Search test set baseline before sample writes. Only those named files may be deliberately re-tagged for verification. Both PopSG Search test set surfaces must score at least 65/65 and meet or beat baseline after the sample. Step 8 also requires confirmation that the sample's updated tags are searchable and owner review of its accuracy and cross-licensor leakage before automatic queueing resumes.

[December 31 PopSG prompt alignment benchmark](../bake-offs/2026-12-31-popsg-prompt-alignment-benchmark.md)

An explicit sample with a matching run ID can re-tag completed vision-v2 files from its frozen list. Each read requests at most 100 IDs and requires active files with thumbnails. Missing IDs are skipped and the cursor advances to the last requested ID. Sample configurations refuse discovery requests and sample batches never record a whole-library pass.

Evidence: apps/worker/src/handlers/popsg-ai-tag.test.ts

<!-- kb-decision {"id":"popdam3.popsg-bounded-vision-sample-bounded-popsg-vision-tagging-sample","kind":"rule","scope":"popsg-bounded-vision-sample","authority":"application","date":"2027-01-01","status":"settled","source":"docs/decisions/2027-01-01-popsg-vision-tagging-uses-muse-ember-forward-only.md#popsg-vision-tagging-uses-muse-ember-11-forward-only","terms":["PopSG sample mode","sample_file_ids","AI_TAG_POPSG_RUN","vision-v2"],"bindings":[],"includes":["Active files with thumbnails requested on the current sample page, including completed files"],"excludes":["Files outside the requested page, missing or ineligible files, automatic or manual discovery requests"],"exception_to":[],"supersedes":[]} -->
