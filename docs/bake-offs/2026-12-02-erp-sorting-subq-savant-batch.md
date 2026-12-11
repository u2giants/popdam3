---
summary: Held-out test of SubQ Savant 1.4 batch sorting for ERP product categories against GLM 5.3 Flash per-item (2026-12-02).
kind: proof
status: superseded
read-when: comparing ERP product-category sorting models
---

# ERP sorting: SubQ Savant 1.4 batch mode (2026-12-02)

Source: moved from docs/MODEL_RULES.md on 2026-12-11.

Held-out test 2026-12-02: SubQ Savant 1.4 in batch mode (up to 60 items per call,
past decisions sent as examples) matched 192/199 past decisions and 15/19
human-reviewed items; GLM 5.3 Flash per-item scored 8/19 on the human-reviewed
items. Cost was about one cent per batch. Owner decision 2026-12-02: "Yes, switch
to Savant". Later superseded by the
[2026-12-08 decision-model bake-off](2026-12-08-erp-sorting-decision-model.md).
