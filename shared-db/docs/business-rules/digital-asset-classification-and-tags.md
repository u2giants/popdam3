---
summary: "Proposed rules for digital-asset tags and classification: authority order, provenance, canonical tags, safety rules, and a settled product-code subsection."
kind: living
status: current
read-when: building or changing asset tagging and classification behavior
---

# Digital-asset classification, tags, and source evidence

**Status:** Proposed

Only the subsections below marked Settled are settled; all other rules remain Proposed.

## Purpose

Tags and classifications help people find and understand source artwork. They must describe supported business facts, retain how those facts were derived, and never silently turn folder noise or AI guesses into official Licensor, Property, Character, or product taxonomy.

## Authority order

- Manual reviewed decisions are preserved until explicitly changed.
- Official Licensor, Property, and Character identities follow Licensing Master Data.
- Exact controlled-taxonomy matches may create deterministic tags.
- Folder paths, filenames, embedded metadata, document text, and image analysis are evidence sources with recorded provenance, not authorities by themselves.
- AI output is a separate suggestion source and may not overwrite manual or deterministic evidence.

## Canonicalization and provenance

Display one canonical tag while retaining aliases and every supporting source. Each accepted or rejected tag retains enough evidence to explain the decision.

Removing an automatic tag records a rejection; it does not erase evidence. Manual tags survive automatic rebuilding.

## Safety rules

- Never create a Licensor or Property tag merely because of its folder location.
- Never use fuzzy similarity alone to establish Licensor, Property, or Character identity.
- Never propagate workflow state, language, or color to sibling files by default.
- Do not convert arbitrary frequent document words into tags.
- Store bounded evidence snippets, not complete copyrighted document bodies.
- File moves and renames recalculate path- and filename-derived evidence without destroying unrelated sources.
- Inactive files retain history but do not appear in normal browsing.

## Search and presentation

Search uses canonical names and reviewed aliases. Users must be able to distinguish manual, folder, filename, metadata, document, relationship, and AI sources. A Style Guide must not be described by a tag supported by only one outlier file unless the aggregation rule explicitly says so.

### Product-code searches

**Status:** Settled — Albert Hazan, November 11, 2026, amending his November 3,
2026 decision. The
[owner-decision record on PopDAM #689](https://github.com/u2giants/popdam3/issues/689#issuecomment-6621834367)
said to “Keep picture guesses” for code-looking searches absent from the catalog.
On November 11 a search for an item code that is not in the catalog returned
450 unrelated products, and the owner rejected them: “those results look
NOTHING like the item # i typed in”
([PopDAM #955](https://github.com/u2giants/popdam3/pull/955)).

A real product code, or a catalog-confirmed start of one, uses keyword matches
without picture guesses. Determine whether it exists from the current catalog,
not from the shape of the typed text. The
[completed code and prefix checks](https://github.com/u2giants/popdam3/issues/689#issuecomment-6621791572)
record that distinction.

A complete code written in a format the catalog uses, but which is not itself
in the catalog, is an item number that does not exist: it also uses keyword
matches without picture guesses, so the search reports no matches. It never
creates a catalog identity. Arbitrary nonsense must not be classified as a
product code, and other unfamiliar text keeps its picture search.

### A character in an example photo does not count

**Status:** Settled (Albert Hazan, chat, 2026-12-24)

> "No, remove them"

He was asked whether a character counts if it appears only in an example photo of another product on the sheet.

- A file is tagged with a character only when the product itself carries that character.
- A character seen only in a small example photo of a different product is not tagged, and such a tag is removed.

A character that appears only in an example photo of another product is not tagged on the file.

Evidence: docs/business-rules/digital-asset-classification-and-tags.md

<!-- kb-decision {"id":"shared-db.example-photo-character-tags-a-character-in-an-example-photo-does-not-count","kind":"rule","scope":"example-photo-character-tags","authority":"owner","date":"2026-12-24","status":"settled","source":"docs/business-rules/digital-asset-classification-and-tags.md#a-character-in-an-example-photo-does-not-count","terms":["example photo","character tag"],"bindings":[],"includes":["Characters carried by the product itself"],"excludes":["Characters seen only in an example photo of another product"],"exception_to":[],"supersedes":[]} -->

### A person's label wins over the computer's

**Status:** Settled (Albert Hazan, chat, 2026-12-24)

> "Q26: A"

He was asked, as question 26, whether the person's label should win when a person and the computer label the same
picture differently in PopDAM. Choice A was: "The person's label always wins, and the computer may never change it.
When the computer sees something different, it shows a suggestion that a person can accept."

- The person's label stays. A new computer run, however confident, never changes or removes it.
- The computer may show its different answer as a suggestion. It takes effect only when a person accepts it.
- A label that only the computer set may still be replaced by a newer computer run.

He first asked for a check of 50 pictures where the two disagreed. The person was right in 31, the computer in 9, both
were acceptable in 8 and neither in 2. The computer mostly helped when staff left out a character that is clearly shown.

When a person and the computer label the same picture differently in PopDAM, the person's label stays; the computer may only show a suggestion that a person can accept.

Evidence: docs/business-rules/digital-asset-classification-and-tags.md#a-persons-label-wins-over-the-computers

<!-- kb-decision {"id":"shared-db.picture-label-precedence-a-person-s-label-wins-over-the-computer-s","kind":"rule","scope":"picture-label-precedence","authority":"owner","date":"2026-12-24","status":"settled","source":"docs/business-rules/digital-asset-classification-and-tags.md#a-persons-label-wins-over-the-computers","terms":["person label","computer label","picture label","manual tag","AI tag"],"bindings":[],"includes":["Any label a person set on a picture in PopDAM"],"excludes":["Labels that only the computer set, which a newer computer run may replace"],"exception_to":[],"supersedes":[]} -->

### A character named like an ordinary word is not tagged from a folder name

**Status:** Settled (Albert Hazan, chat, 2026-12-25)

> "Q139: A"

Question 139 asked whether, in PopSG, a character whose name is an ordinary word should be tagged from folder and file
names. Choice A was: "No, never from a folder or file name alone."

- Examples of such names are Star, May, Island and Holiday. In a folder or file name they usually mean something else.
- A few real characters with such a name, such as Flash, Angel and Beast, are then not tagged this way.
- The picture AI or a person may still tag them.
- Names of two or more words are not part of this rule.

In PopSG, a character whose name is an ordinary word is never tagged from a folder or file name alone; the picture AI or a person may still tag it.

Evidence: docs/business-rules/digital-asset-classification-and-tags.md

<!-- kb-decision {"id":"shared-db.popsg-ordinary-word-character-names-a-character-named-like-an-ordinary-word-is-not-tagged-from-a-folder-name","kind":"rule","scope":"popsg-ordinary-word-character-names","authority":"owner","date":"2026-12-25","status":"settled","source":"docs/business-rules/digital-asset-classification-and-tags.md#a-character-named-like-an-ordinary-word-is-not-tagged-from-a-folder-name","terms":["ordinary word character name","PopSG character tag"],"bindings":[],"includes":["Characters whose whole name is one ordinary word, such as Star, May, Island or Holiday, found in a folder or file name"],"excludes":["Names of two or more words","Tags from the picture AI or a person"],"exception_to":[],"supersedes":[]} -->

### Harry Potter, Peanuts and Tom and Jerry are Properties

**Status:** Settled (Albert Hazan, chat, 2026-12-25)

> "Harry Potter is a property and a character, Peanuts is a property, Tom & Jerry is a property."

This was part of the answer to question 140. The rest of that question, about other names that are missing from the
official Property list, is still open.

- Harry Potter is a Property and also a Character. It is not a Licensor: see
  [ruling 6.34](../owner-rulings-part-4.md#634-owner-ruling--dc-and-harry-potter-are-properties-under-warner-bros-albert-hazan-2026-11-01).
- Peanuts and Tom & Jerry are Properties.

Harry Potter, Peanuts and Tom & Jerry are Properties, and Harry Potter is a Character too.

Evidence: docs/business-rules/digital-asset-classification-and-tags.md

<!-- kb-decision {"id":"shared-db.popsg-property-and-character-names-harry-potter-peanuts-and-tom-and-jerry-are-properties","kind":"rule","scope":"popsg-property-and-character-names","authority":"owner","date":"2026-12-25","status":"settled","source":"docs/business-rules/digital-asset-classification-and-tags.md#harry-potter-peanuts-and-tom-and-jerry-are-properties","terms":["Harry Potter","Peanuts","Tom & Jerry"],"bindings":[],"includes":["Harry Potter as a Property and as a Character","Peanuts and Tom & Jerry as Properties"],"excludes":["Other names missing from the official Property list, which are not decided"],"exception_to":[],"supersedes":[]} -->

### Every style-guide file also gets the official Property of its record

**Status:** Settled (Albert Hazan, chat, 2026-12-26)

> "Q154: A"

Question 154 asked whether a PopSG file should take the official Property from the licensor's own record of the same
file. Choice A was: "Yes, all files, and add the official Property beside the folder name."

- The folder's own Property tag stays. The official one is added beside it.
- It counts only when the file name and the licensor match, and every record with that name gives the same Property.
- Mickey and Minnie art gets no official Property this way, because
  [ruling 6.44](../owner-rulings-part-4.md#644-owner-ruling--solo-minnie-goes-under-minnie--minnie--me-the-mickey-mouse-family--minnie--me-placement-is-deleted-albert-hazan-2026-11-25) divides it into three Properties. A file whose name also belongs to a
  record without a Property gets none either.
- A file that would lose its Property under the stricter name rules keeps the one it has.
- No paid AI is used for this.

In PopSG, every file also gets the official Property from the licensor's own record of the same file, beside the Property from its folder name.

Evidence: docs/business-rules/digital-asset-classification-and-tags.md

<!-- kb-decision {"id":"shared-db.popsg-official-property-every-style-guide-file-also-gets-the-official-property-of-its-record","kind":"rule","scope":"popsg-official-property","authority":"owner","date":"2026-12-26","status":"settled","source":"docs/business-rules/digital-asset-classification-and-tags.md#every-style-guide-file-also-gets-the-official-property-of-its-record","terms":["official Property","PopSG Property tag","style-guide file record"],"bindings":[],"includes":["PopSG style-guide files whose name and licensor match official records that all give the same Property"],"excludes":["Mickey and Minnie art","Files whose name also belongs to a record without a Property"],"exception_to":[],"supersedes":[]} -->

## Unknown or Proposed decisions

Who may create new manual vocabulary, which non-taxonomy facets are official, propagation thresholds, year treatment, and the threshold for AI enrichment remain Proposed until approved. Application plans may test options but must not present them as Settled.

## Implementation and evidence

PopDAM and PopSG implementation plans, including [the tagging plan](https://github.com/u2giants/popdam3/blob/main/fix_add_tags.md), may contain pipelines, thresholds, performance goals, and UI designs. Those are implementation proposals or evidence. Apart from the explicitly Settled product-code subsection above, the rules on this page remain Proposed until approved.
