---
issue: 7294
status: OPEN
owner: unassigned (plan written 2026-11-30 9:15 AM EST; no implementation started)
summary: Open plan to make DesignFlow, The Oracle, POP CRM and POP PIM obey the company-wide OpenRouter provider list at call time.
kind: handoff
read-when: picking up provider-list adoption for centrally managed apps, or changing core.get_app_ai_runtime_config.
---

# Provider-list adoption plan — open, unimplemented

- **The plan:** [plan_ai-provider-registry-adoption.md](../plan_ai-provider-registry-adoption.md) — read its STATUS table first; start at step 1.
- **Why:** AI settings moved to central admin (`u2giants/central_admin`), which edits the provider list, but only PopDAM's code reads the list when calling OpenRouter. Checked 2026-11-30 9:00 AM EST.
- **Card:** [#7294](https://github.com/popcre/shared-db/issues/7294) — claim-first there.
- **Issues:** contract `#7245`; adoption `popcre/designflow-backend#677`, `u2giants/theoracle#734`; POP CRM issue to be created in step 5 if absent.
- **Nothing committed** for steps 1–7. No claims taken.
