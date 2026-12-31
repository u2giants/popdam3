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
- **Which file gets the label:** the older one, so "Superseded" means "a newer version of this file exists". Settled (Albert Hazan, chat, 2026-12-30, 11:26 AM EST: "Q136: A"). This settles what the December 25 ruling left open.

He was asked: "Shall PopDAM get a 'Superseded' label that uses this list of terms, and does the older file get the label?" Choice A read: "Yes. The older file gets the label. A file in an OLD, archive, previous or 'do not use' folder gets it too. (1) and (2) count only on design files that are newer and have a different size. You see a short plan first."

**What counts:**

- By name: the older of two design files with the same name when the newer one ends in one of these terms:
  - a date, such as 051224 or 05-12-24 (the most used);
  - rev, revised, R1, R2, updated, new, final, edit, edited;
  - v2, v3 and up, ver2, version 2, but only beside the same name without the ending;
  - corrected, fixed, remake, replacement, round 2 (rare).
- (1) or (2), only on a design file that is newer than the plain one and has a different size.
- "old" at the end of the name, and usually v1: that file itself is the old one.
- By folder: a design file in a folder named OLD, archive, previous or "do not use".

**What does not count:**

- A pair whose saved dates disagree with the names, such as a marked file that is older than the plain one. Neither file gets the label.
- A design file in an OLD, archive, previous or "do not use" folder that is newer than every file of the same name outside such folders. Someone may have put the newest file in the wrong folder, so the date decides. Settled (Albert Hazan, chat, 2026-12-30, 2:03 PM EST: "Q213: B"). He was asked: "Should a design file that sits in an OLD-type folder get PopDAM's new 'Superseded' label even when it is newer than every file of the same name outside that folder?" Choice B read: "No, they do not. The date decides (4,673 files in total)." A file in such a folder with no file of the same name outside still gets the label.
- "copy", a bare 2 or _2, single letters, "wip", "approved", and conflict files made by the file sync.
- v1, v2, v3 without a full style number. These are usually different design ideas, not versions.
- Numbered photos, and plain copies of the same size.
- Discontinued. It is a separate label about the product, not the file.

**Live in PopDAM since December 30, 2026.** Staff see the "Superseded" label, its reason and a link to the newer file in the Library list, the file panel and a Style Group's file list. PopDAM compares all design files once a day. An administrator can mark a file "Not superseded"; the daily check keeps that correction. Built under [u2giants/popdam3#2748](https://github.com/u2giants/popdam3/issues/2748), with the [live proof](https://github.com/u2giants/popdam3/issues/2748#issuecomment-8234152397).

An ending on a design file name such as v2, ver2, (1) or (2) marks an updated file; that, not Discontinued, is what superseded means.

Evidence: docs/business-rules/digital-assets-and-file-integrity.md

<!-- kb-decision {"id":"shared-db.superseded-design-files-superseded-design-files","kind":"incident","scope":"superseded-design-files","authority":"owner","date":"2026-12-25","status":"superseded","source":"docs/business-rules/digital-assets-and-file-integrity.md#superseded-design-files","terms":["superseded","current version","discontinued","newer version of a design file"],"bindings":[],"includes":["An ending on a design file name such as v2, ver2, (1) or (2) marks an updated file; that, not Discontinued, is what superseded means."],"excludes":[],"exception_to":[],"supersedes":[]} -->

The older file of a pair gets the Superseded label, and so does a design file in an OLD, archive, previous or do not use folder; the saved dates must agree with the names.

Evidence: docs/business-rules/digital-assets-and-file-integrity.md#superseded-design-files

<!-- kb-decision {"id":"shared-db.superseded-design-files-which-design-file-is-superseded","kind":"incident","scope":"superseded-design-files","authority":"owner","date":"2026-12-30","status":"superseded","source":"docs/business-rules/digital-assets-and-file-integrity.md#superseded-design-files","terms":["superseded label","older file","OLD folder","newer version of a design file"],"bindings":[],"includes":["older file with a newer dated or revised twin","design file in an OLD, archive, previous or do not use folder","(1) or (2) on a newer design file of a different size"],"excludes":["pairs whose saved dates disagree with the names","copy, wip, approved, single letters, sync conflict files","v1 v2 v3 without a full style number"],"exception_to":[],"supersedes":["shared-db.superseded-design-files-superseded-design-files"]} -->

The older file of a pair gets the Superseded label, and so does a design file in an OLD, archive, previous or do not use folder, unless it is newer than every file of the same name outside such folders; the saved dates must agree with the names.

Evidence: docs/business-rules/digital-assets-and-file-integrity.md#superseded-design-files

<!-- kb-decision {"id":"shared-db.superseded-design-files-newer-file-in-an-old-folder","kind":"incident","scope":"superseded-design-files","authority":"owner","date":"2026-12-30","status":"settled","source":"docs/business-rules/digital-assets-and-file-integrity.md#superseded-design-files","terms":["superseded label","older file","OLD folder","newer version of a design file"],"bindings":[],"includes":["The older file of a pair gets the Superseded label, and so does a design file in an OLD, archive, previous or do not use folder, unless it is newer than every file of the same name outside such folders; the saved dates must agree with the names."],"excludes":[],"exception_to":[],"supersedes":["shared-db.superseded-design-files-which-design-file-is-superseded"]} -->

## Related evidence and implementation guidance

PopDAM's [project guide](https://github.com/u2giants/popdam3/blob/main/docs/PROJECT_BIBLE.md), [path guide](https://github.com/u2giants/popdam3/blob/main/docs/PATH_UTILS.md), and
[worker guide](https://github.com/u2giants/popdam3/blob/main/docs/WORKER_LOGIC.md) contain the detailed operating and implementation
requirements. Those documents must link to this rule and may explain how their
component complies, but they do not own a separate version of the business rule.

