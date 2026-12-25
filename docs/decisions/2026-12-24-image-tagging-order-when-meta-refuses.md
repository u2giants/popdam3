---
summary: "Owner ruling: when Meta refuses, every job on a Meta model tries the second Meta key, then OpenRouter, then the backup model, automatically."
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

## PopSG follows the same order

**Date:** 2026-12-24, about 10:23 PM EST ([#2312](https://github.com/u2giants/popdam3/issues/2312)). Albert was asked (Q110) whether PopSG style-guide tagging should follow this order too. He said: "Q110: A. But should we make the tagging module function one module that they both share? or does tagging do different things in each portion of the app?" A means:

- PopSG uses the same four steps for its automatic runs. The refused file itself moves to the next step at once.
- A refusal uses none of a file's three attempts. When every step refuses, the run stops and the files wait for the next automatic check.
- Attempts that the refusals of December 24, 2026 used up are given back.

Choosing the key and model and noting a refusal is one shared step. Saving stays separate, because the two libraries store tags differently. A run started by an administrator keeps the models named in its own settings.

## Every other job follows the same order

**Date:** 2026-12-25, about 8:49 AM EST ([#2467](https://github.com/u2giants/popdam3/issues/2467)). Albert was asked (Q135) which order to use when Meta refuses the account. He said: "A, do that everywhere". A means the four steps above, with step 3 only on hosts that keep no text.

- Style group profiles, Rich PDF extraction, short item descriptions, item sorting one at a time, and PDF page reading for the office agents follow it.
- Every OpenRouter call for a `meta/` model asks for `zdr: true` and `data_collection: deny`, and never goes to Straitly.
- The saved result names the model that answered. The office agents save only the text of a page.
- A job without a backup in the POP Admin Portal stops after step 3 and reports it.
- One shared step does this in the worker: `metaRoutedCompletion` in `meta-refusal.ts`. PDF pages use `transcribePdfPageAlongRoute` in `supabase/functions/_shared/popsg-pdf-vision.ts`, which has no memory between calls and so asks both keys each time.

This adds to the rulings of 2026-11-26 and 2026-11-27, which allow the backup when the main model returns too few tags or fails on two different endpoints. Those still apply.

Everything is set in the POP Admin Portal (AI Settings → PopDAM), as [ruled the same day](2026-12-24-models-only-in-central-admin.md): the two keys ("Meta Muse (Direct)" and "Meta Muse (second key)"), the model and backup (Image Tagging), and the approved list. Unticking `meta/muse-ember-1.1` there removes step 3.

Code: `apps/worker/src/meta-refusal.ts` (shared by both taggers); PopDAM's restarts are in `apps/worker/src/auto-tag-new.ts`.
