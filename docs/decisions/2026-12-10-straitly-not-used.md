---
summary: "Owner ruling 2026-12-10: Straitly is not used for now (too many errors); admin_config.STRAITLY_ROUTING is \"off\", so non-OpenAI/Anthropic chat models go to OpenRouter."
kind: decision
status: current
read-when: changing STRAITLY_ROUTING, Straitly routing in apps/worker/src/openrouter.ts, or considering Straitly as a provider again
---

# Straitly is not used for now

**Date:** 2026-12-10, 8:37 PM EST. Albert's words: "straitly errors out too much so for the time being we are not using it."

- `admin_config.STRAITLY_ROUTING` changed from `"share:48"` to `"off"`. With it off, chat models that are not OpenAI or Anthropic go to OpenRouter only. Before the change, Straitly also took the overflow whenever OpenRouter hit its credit limit.
- At the time of the change, no regular PopDAM job routed through Straitly. GLM uses the Z.ai coding plan (`ZAI_CODING_ONLY=on`). The other tasks run on Muse Ember, SubQ, Liquid D1.3 Ultra, or Anthropic or OpenAI direct.
- The Straitly account also had no credit left: a live call on 2026-12-10 returned HTTP 402.
- The Straitly key stays sealed in the POP Admin Portal. The routing code stays in place. To turn it back on, set `STRAITLY_ROUTING` to `"share:N"` or any value other than `"off"`, and add credit first.
