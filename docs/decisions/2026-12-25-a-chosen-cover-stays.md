---
summary: "Owner ruling 2026-12-25: a cover a person picks with \"Set as cover\" stays until that file is deleted or leaves the style."
kind: decision
status: current
read-when: changing how a style group's cover is picked, or what "Set as cover" does
---

# A cover a person picked stays

**Date:** 2026-12-25, about 8:37 AM EST. The nightly rebuild replaced covers people had picked with "Set as cover" ([#2293](https://github.com/u2giants/popdam3/issues/2293)). Asked whether a person's choice should stay until that file is deleted or leaves the style, Albert said: "Yes, keep it".

- The person's choice wins over the automatic order of 2026-11-10 on every automatic path.
- When that file is deleted or leaves the style, the automatic order picks again.
- Styles where nobody picked a cover are unchanged. Choices lost before this fix cannot be restored, because they were never stored.

How it works: [Style groups](../STYLE_GROUPS.md#primary-asset-selection).
