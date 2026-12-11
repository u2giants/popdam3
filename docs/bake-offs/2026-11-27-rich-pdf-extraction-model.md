---
summary: Rich PDF extraction bake-off on 250 PDFs (#1488); Claude Haiku 5.5 at low effort chosen by owner decision 2026-11-27.
kind: proof
status: superseded
read-when: changing the rich PDF extraction model or comparing a new candidate
---

# Rich PDF extraction model (2026-11-27)

Muse Ember 1.1 replaced this choice in the [December 9 evaluation](2026-12-09-muse-ember-1-1-evaluation.md).

Source: moved from docs/RICH_PDF_EXTRACTION.md on 2026-12-11.

Bake-off on issue #1488, 250 PDFs. Claude Haiku 5.5 at low effort scored 99.6%
main-material accuracy at about $0.60 per 1,000 PDFs before the Message Batches
discount. On 2026-11-27, the owner chose Claude Haiku 5.5 for `rich-pdf-extract`
(`claude-haiku-5-5`) at low effort through the Anthropic Message Batches API.
See [Rich PDF Extraction](../RICH_PDF_EXTRACTION.md) for how it runs.
