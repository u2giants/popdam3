---
summary: Business rule that a source file's original modified date must be preserved through scanning, copying, indexing and moves; processing time stays separate.
kind: living
status: current
read-when: handling file dates in asset scanning, copying or import workers
---

# Digital assets and source-file integrity

**Status:** Proposed

## Source-file date rule

The original modified date of a business source file is evidence about when the
file was created or last changed. POP systems must preserve it when scanning,
copying, moving, indexing, downloading, uploading, or processing the file.

An application's processing time belongs in separate audit fields. It must not
overwrite the source file's business date. If a platform cannot preserve the
date, the workflow must stop or report the loss loudly rather than silently
substituting the current time.

This rule applies to every application, worker, helper, import, and storage move
that handles business source files. It is not a PopDAM-only programming rule.

## Tech packs and licensing sheets made before 2020

**Status:** Settled (Albert Hazan, chat, 2026-12-24)

> "A"

He was asked: "Should PopDAM import tech packs and licensing sheets made before 2020?" Choice A read: "Import the old sheets, but only for styles already in PopDAM."

- PopDAM imports a tech pack or licensing sheet dated before January 1, 2020 when its style is already in PopDAM.
- Other files from before 2020, such as artwork, are not imported.

PopDAM imports tech packs and licensing sheets from before 2020 only for styles already in PopDAM.

Evidence: docs/business-rules/digital-assets-and-file-integrity.md

<!-- kb-decision {"id":"shared-db.pre-2020-sheet-import-tech-packs-and-licensing-sheets-made-before-2020","kind":"rule","scope":"pre-2020-sheet-import","authority":"owner","date":"2026-12-24","status":"settled","source":"docs/business-rules/digital-assets-and-file-integrity.md#tech-packs-and-licensing-sheets-made-before-2020","terms":["before 2020","tech pack","licensing sheet"],"bindings":[],"includes":["Tech packs and licensing sheets for styles already in PopDAM"],"excludes":["Other files from before 2020"],"exception_to":[],"supersedes":[]} -->

## Related evidence and implementation guidance

PopDAM's [project guide](https://github.com/u2giants/popdam3/blob/main/docs/PROJECT_BIBLE.md), [path guide](https://github.com/u2giants/popdam3/blob/main/docs/PATH_UTILS.md), and
[worker guide](https://github.com/u2giants/popdam3/blob/main/docs/WORKER_LOGIC.md) contain the detailed operating and implementation
requirements. Those documents must link to this rule and may explain how their
component complies, but they do not own a separate version of the business rule.

