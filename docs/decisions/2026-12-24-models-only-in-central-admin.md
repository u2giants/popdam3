---
summary: "Owner ruling 2026-12-24: allowed models, model choices and backups are set only in POP central admin; PopDAM keeps no second list."
kind: decision
status: current
read-when: changing which AI model PopDAM uses, allows or falls back to, or where that choice is stored
---

# AI models are chosen only in central admin

**Date:** 2026-12-24, about 3:22 PM EST ([#1863](https://github.com/u2giants/popdam3/issues/1863)). PopDAM kept its own list of allowed models, so four models it used were missing from the list shown on the screen. Albert said: "anything to do with allowed ai models or which models to use, or which are backups is all done through central_admin."

- The allowed list, the model for each job and its backup come only from the POP Admin Portal (AI Settings → PopDAM).
- PopDAM has no local setting and no built-in default. A job with no model chosen stops and says where to choose one.
- If the portal cannot be read, PopDAM keeps the last good copy. With no copy it runs no model and retries by itself.
- PopDAM's screens show or link to the portal.
- The old PopDAM rows `AI_MODEL_POOL`, `AI_TASK_MODELS`, `PDF_EXTRACTION_CONFIG` and `AI_MODELS` are no longer read, and saving them is refused.

How it works: [Model rules](../MODEL_RULES.md#where-models-are-chosen).
