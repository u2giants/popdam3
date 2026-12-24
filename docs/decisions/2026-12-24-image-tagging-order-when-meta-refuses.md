---
summary: "Owner ruling 2026-12-24: when Meta refuses for billing, key or limit, image tagging moves automatically through the second Meta key, OpenRouter's Muse Ember 1.1, then the backup model."
kind: decision
status: current
read-when: changing which model or key tags images, when the backup model may be used, or what happens when Meta refuses
---

# Image tagging order when Meta refuses

**Date:** 2026-12-24, about 5:15 PM EST ([#2091](https://github.com/u2giants/popdam3/issues/2091)). Meta was refusing PopDAM's key for billing and new files were not tagged. Albert said: "we have 2 meta keys, try both first, then if both don't work, try Muse Ember 1.1 through openrouter, if that doesn't work go to the backup. automatically."

When Meta refuses for a key, billing or limit reason (HTTP 401, 402, 403 or 429), tagging moves on by itself:

1. The first Meta key.
2. The second Meta key.
3. The same model through OpenRouter.
4. The backup model assigned to image tagging.

- A refused key is tried again after 30 minutes, so tagging returns to the first key by itself.
- The refused file was never sent, so the run continues from the same place and no file is tagged twice.
- Each file records the model that tagged it: `meta-direct/muse-ember-1.1`, `meta/muse-ember-1.1` (OpenRouter) or the backup.
- In step 3, a file whose OpenRouter call fails goes to the backup.
- An owner Stop still holds.

This adds to the rulings of 2026-11-26 and 2026-11-27, which allow the backup when the main model returns too few tags or fails on two different endpoints. Those still apply.

Everything is set in the POP Admin Portal (AI Settings → PopDAM), as [ruled the same day](2026-12-24-models-only-in-central-admin.md): the two keys ("Meta Muse (Direct)" and "Meta Muse (second key)"), the model and backup (Image Tagging), and the approved list. Unticking `meta/muse-ember-1.1` there removes step 3.

Code: `apps/worker/src/meta-refusal.ts`; restarts are in `apps/worker/src/auto-tag-new.ts`.
