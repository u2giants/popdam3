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

## Superseded design files

**Status:** Settled (Albert Hazan, chat, 2026-12-25)

> "A. a design file is superseded if it had something appended onto the end signifying it's a new modification (v2, ver2, (1), (2), or any other common way of showing an updated file)."

He was asked: "In PopDAM, when should a file be labelled 'Superseded' instead of 'Current version'?" Choice A read: "Show 'Discontinued' on discontinued files, and stop showing 'Current version' and 'Superseded', because PopDAM does not know that."

- An ending on the file name such as v2, ver2, (1) or (2) marks an updated file.
- Discontinued means the product is no longer in production. It does not mean the file was replaced.
- Until PopDAM can read these endings, it shows neither label.
- **Unknown:** the ruling does not say in so many words which file of a pair gets the label. The likely reading is that the older file, without the ending or with a lower number, is superseded by the newer one. Confirm this before building a label on it.

An ending on a design file name such as v2, ver2, (1) or (2) marks an updated file; that, not Discontinued, is what superseded means.

Evidence: docs/business-rules/digital-assets-and-file-integrity.md

<!-- kb-decision {"id":"shared-db.superseded-design-files-superseded-design-files","kind":"incident","scope":"superseded-design-files","authority":"owner","date":"2026-12-25","status":"settled","source":"docs/business-rules/digital-assets-and-file-integrity.md#superseded-design-files","terms":["superseded","current version","discontinued","newer version of a design file"],"bindings":[],"includes":["An ending on a design file name such as v2, ver2, (1) or (2) marks an updated file; that, not Discontinued, is what superseded means."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## Related evidence and implementation guidance

PopDAM's [project guide](https://github.com/u2giants/popdam3/blob/main/docs/PROJECT_BIBLE.md), [path guide](https://github.com/u2giants/popdam3/blob/main/docs/PATH_UTILS.md), and
[worker guide](https://github.com/u2giants/popdam3/blob/main/docs/WORKER_LOGIC.md) contain the detailed operating and implementation
requirements. Those documents must link to this rule and may explain how their
component complies, but they do not own a separate version of the business rule.

