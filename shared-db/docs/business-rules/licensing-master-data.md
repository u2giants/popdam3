---
summary: "Settled rules for Licensors, Properties, Characters, Style Guides and Franchises: source authority (ColdLion vs licensor scrapes), owner rulings 2026-08 to 11."
kind: living
status: current
read-when: deciding which source owns a Licensor or Property name, status or relationship
---

# Licensing Master Data

**Status:** Settled

**Controlling owner rulings:** Albert Hazan, 2026-08-16, 2026-08-19, 2026-08-23, 2026-08-25, 2026-09-06, 2026-09-14, 2026-11-29, 2026-11-30, 2026-12-04, and 2027-01-01. The 2027-01-01 ruling records [POP's only sports license and the classification of non-licensed sports art](#sports-licenses-and-non-licensed-sports-art). The 2026-12-04 ruling (§6.50) reaffirms that the live licensor submissions site (and current compliance) outranks both ColdLion MG06 and old approval PDFs, and retires the November 12 specificity heuristic. The 2026-11-30 ruling (§6.48) moves SA under NASA and reaffirms ColdLion status authority. The 2026-11-29 Marvel ruling records that Marvel uses Disney OPA for submissions and Disney DCP Vault for all current style-guide and creative assets. The 2026-09-14 ruling records that Disney, Marvel, and Lucasfilm / Star Wars are three separate Licensors. The 2026-09-06 ruling records that Paramount, Viacom Multi and Nickelodeon are one Licensor. The 2026-08-23 ruling establishes signed-contract authority for Warner Bros. licensing membership. The 2026-08-25 ruling records the Marvel portal-authority split effective December 2025.

**Structure at a glance:** [One-page structure map](../licensing-master-data-structure-map.md) — layers, live table counts, relationship rules, and where each mapping stands.

## Sports licenses and non-licensed sports art

**Status: Settled. Authority: Albert Hazan, 2027-01-01.**

Albert's Q13 chat answer at 9:56 AM EST:

> yes. keep in mind (and document this) we don't have any sports licenses aside from WWE. we make sports art that is similar to licensing (Chicago Bulls, Michael Jordan, Kobe, etc.) but not using any IP.

- WWE is POP Creations' only sports license. Artwork covered by the WWE license follows the licensed-product rules.
- Other sports artwork, including basketball or team- or player-inspired art, uses no licensed IP and belongs in Edge (`EH001`, called Spruce Generic in older material) as non-licensed (generic) product. Leave Licensor and Property blank in ColdLion, DesignFlow, and PopDAM. See [A non-licensed division with no Licensor is not a data gap](merchandise-and-product-taxonomy.md#a-non-licensed-division-with-no-licensor-is-not-a-data-gap).

A sports theme alone never establishes a license or a Licensor or Property assignment.

Evidence: docs/business-rules/licensing-master-data.md#sports-licenses-and-non-licensed-sports-art

<!-- kb-decision {"id":"shared-db.sports-licenses-sports-licenses-and-non-licensed-sports-art","kind":"incident","scope":"sports-licenses","authority":"owner","date":"2027-01-01","status":"settled","source":"docs/business-rules/licensing-master-data.md#sports-licenses-and-non-licensed-sports-art","terms":["sports licenses","WWE","basketball art","non-licensed sports art","sports art without IP","Michael Jordan","Kobe","Chicago Bulls"],"bindings":[],"includes":["WWE is POP Creations' only sports license.","Other sports artwork without licensed IP belongs in EH001 with Licensor and Property blank in ColdLion, DesignFlow, and PopDAM."],"excludes":["Team or player inspiration alone does not qualify artwork for a Licensor or Property.","Artwork using licensed IP does not qualify as generic sports art."],"exception_to":[],"supersedes":[]} -->

## Official business objects

Licensing Master Data consists of Licensors, Properties, Characters, Style Guides, licensed Asset metadata, and Franchises or equivalent source-defined families.

## Authority

- ColdLion owns official Licensor names.
- Inside an authorized licensor scrape's Property coverage, that source owns official Property names, ownership, entities, and direct relationships it publishes.
- For a ColdLion-only Property under a Licensor that has no authorized scrape data, ColdLion's Property name and owning Licensor are canonical truth.
- ColdLion owns whether POP currently carries a Property except where Albert identifies a signed agreement and amendments as the controlling entitlement schedule. Warner Bros. is the first such exception; its signed contract schedule controls Active/Inactive licensing membership. (§6.48 reaffirms that ColdLion mistakes are corrected at the source in ColdLion rather than overridden in Supabase.)
- DesignFlow's old imported licensing data has no authority for names, ownership, relationships, or Active/Inactive status.
- Internal spelling may be retained as an alias but must not replace a source-owned official name.
- Absence from a source never proves that an entity ceased to exist. Preserve the row and flag disappearance for review.
- Property codes are unique only with their owning Licensor. Never resolve a Property from its code alone.
- Item or Property letters do not identify a Licensor without the accompanying description. `CC`, for example, can refer to Disney's DY/CC or Coca-Cola depending on the description.
- `DY` and `DS` both describe the same Disney company for licensing identity. They must not create two Disney Licensors.

### Disney, Marvel, and Lucasfilm / Star Wars are three separate Licensors
<!-- kb-decision {"id":"shared-db.licensor-identity","kind":"rule","scope":"licensor-identity","authority":"owner","date":"2026-09-14","status":"settled","source":"docs/business-rules/licensing-master-data.md#disney-marvel-and-lucasfilm--star-wars-are-three-separate-licensors","terms":["Disney","Marvel","Lucasfilm","Star Wars","Licensor","royalties","minimum guarantee","OPA"],"bindings":[],"includes":["Separate Licensor identities, royalty reporting and Minimum Guarantee tracking"],"excludes":["Merged or subordinate Licensor identities","Shared portal or corporate parent as identity","Cross-collateralized Minimum Guarantees"],"exception_to":[],"supersedes":[]} -->

**Status: Settled. Authority: Albert Hazan, 2026-09-14.**

- Disney, Marvel, and Lucasfilm / Star Wars are three separate Licensors, even though they share a corporate parent and a submissions portal.
- Their Minimum Guarantees are not cross-collateralized with each other. Each Licensor's Minimum Guarantee is tracked and recouped on its own.
- Royalties must be reported separately for each of the three Licensors.
- Never combine them into one Licensor, or treat one as a sub-Licensor of another, in data, presentation, royalty reporting, or Minimum Guarantee tracking.
- This does not change "OPA cannot separate Marvel from Disney" below. OPA filing Marvel submissions under its Disney branch is a portal limitation, not Licensor identity.
- `FR` was not a real Licensor in the ColdLion source. Do not promote it to one from an old code alone.

## Submission Property identity and the ColdLion cutover

**Status: Settled. Authority: Albert Hazan, October 11, 2026, direct chat clarification recorded on [#2541](https://github.com/popcre/shared-db/issues/2541).**

DesignFlow PLM's intended outcome is to populate the fields of an Item's submission in each Licensor's system automatically. The Item's assigned Property must match exactly the Property that the Licensor's submission system shows. The authorized scraped submission vocabulary retained in Supabase is the source for that match, with its Licensor and source identity preserved; a creative-asset vocabulary is not automatically a submission vocabulary.

ColdLion's current MG06 Property choices are to be replaced with those approved submission Property values. Existing pre-switchover Items must be mapped to the new Property list; the licensing team is working on that mapping. New Items will select from the new MG06 values. This is the target cutover, not evidence that the mappings or the ColdLion update are already delivered.

Under the 2026-12-04 ruling ([§6.50](../owner-rulings-part-4.md#650-owner-ruling--live-licensor-submissions-site-outranks-coldlion-mg06-and-old-approval-pdfs-albert-hazan-2026-12-04)), the live scraped licensor submissions site (and its current compliance/selectability) outranks both ColdLion MG06 and old approval PDFs, and the informal November 12 specificity heuristic is retired. Any non-compliant ColdLion MG06 code must move to the compliant submissions-site Property using the division's active MG06 code; when both ColdLion and an old approval PDF name valid, compliant submissions-site Properties, the old PDF does not automatically override ColdLion without an owner or licensing decision.

### What this changes

The historical proposal to admit all unmatched ColdLion codes into canonical Properties does not by itself implement this outcome. An existing ColdLion value must not enlarge or override an authorized submission vocabulary merely because it is unmatched. Preserve historical identity and provenance while applying approved mappings; do not infer a Property from spelling similarity or an unresolved old code.

The owner described existing Item links as MG05. In the licensed divisions, the settled [merchandise-group meanings](merchandise-and-product-taxonomy.md#division-changes-the-meaning) remain MG05 Licensor and MG06 Property. An existing Licensor link is context for the Item mapping, not a one-to-one Property decision: one Licensor can have many Properties. The licensing team's qualified mapping must settle the actual Item-to-Property choice. This ruling does not reinterpret MG05/MG06 in generic or retired divisions, merge Licensors, or replace source-specific entitlement rules.

**Unknown / not yet delivered:** the complete approved legacy Item mapping, the final qualified submission Property set for each Licensor, the cutover date, and verified ColdLion selection/update behavior. The owner reported the mapping work in progress; no independently verified last activity time was supplied. The old admission count is not authority to bypass these requirements.

## Scraped submission Properties are canonical

**Settled - Albert Hazan, 2026-10-26.** Verbatim: "properties scraped from the submissions sites are 100% canonical. that should also have been well-documented. If these are not in a place you can easily find them, then the place you looked should link to them."

Every Property scraped from a Licensor's submission system is a canonical Property of that Licensor, under its exact submission name. Create it in `core.property` when it is missing. Never rename it to a Creative or art-library spelling; those stay provenance only. Several ColdLion MG06 codes may point to one submission Property. A code is a mapping, not a reason to merge or invent a canonical Property. A ColdLion code with no submission match stays unmapped and preserved, never deleted or guessed. Record: [owner-rulings §6.31](../owner-rulings-part-4.md#631-owner-ruling-scraped-submission-properties-are-100-canonical-albert-hazan-2026-10-26).

Where the canonical submission lists and reviewed mappings live (private repository `u2giants/licensor-source-data`; paths only, rows never copied here):

- Paramount / Viacom Multi (`VM`) TrackerPlus submission Properties: `paramount/properties-canonical.csv` (method in `paramount/README.md`; production load receipts in `paramount/load-receipts/trackerplus-production-*.json`; production table `plm.pmt_trackerplus_submission_property`).
- Licensing team's reviewed ColdLion MG06 → submission Property mapping, received 2026-10-15: `outputs/eight-issues-01a13fd0-6bf1-7a80-b1cc-818fe11cec0b/mg06-to-submissions-mapping-20261015-received144149EDT.xlsx` (sha256 `32917567f1f57c78346922361faf0792e4a1fc3142c1bb82747141f4278ee724`; qualification note `2541-oct15-exact-key-division-qualification.md` beside it). Tracked on [#2541](https://github.com/popcre/shared-db/issues/2541).
- Other licensors' scraped submission vocabularies: `api.db_data_admin_scraped_source_inventory('property')` in production, rows with `source_purpose='Submissions'`.
- Paramount = Viacom = Nickelodeon is the one `VM` Licensor: [licensing-master-data.md § Licensor naming aliases](licensing-master-data.md#licensor-naming-aliases).

## DY/MM and DY/ME solo art: which submission Property and Character

**Settled - Albert Hazan, 2026-11-25 (ruling 6.44), refining 6.38 and 6.43. Verbatim 2026-11-25: "'property d0cffef7-0ad9-4c86-9773-29472b5a393d > DY/ME'. delete the 'DY/MM family (OPA 372) > DY/ME' decision."** Records: [owner-rulings §6.38, §6.43, §6.44](../owner-rulings-part-4.md).

- **DY/MM alone** (ColdLion MG06 `MM`, "DY/MM"): Disney OPA property **"DY/MM family (OPA 372)"**, character **"DY/MM"**. Never the root "property 9d21dead-7f6f-4ba2-abd1-b49c9adfe84f" property for solo DY/MM art.
- **DY/ME alone** (ColdLion MG06 `ME`, "DY/ME"): Disney OPA root property **"property d0cffef7-0ad9-4c86-9773-29472b5a393d"**, character **"DY/ME"**. Never under "DY/MM family (OPA 372)".
- **DY/MM plus anyone else** (ColdLion MG06 `MMF`, "DY/MMF"): Disney OPA property **"DY/MMF (OPA 361)"**.
- Separate properties: never merge them or link one to another's OPA property. The database already carries these paths (migration `20261204000500`).

## Characters named on a Marvel submission

**Settled - Albert Hazan, 2026-12-20. Verbatim: "missing ancillary characters that are hard to see is fine. you can drop those. i think marvel mainly wants to know the main characters in the art when we submit."** Record: [popcre/designflow-frontend#836](https://github.com/popcre/designflow-frontend/issues/836).

On a Marvel submission, name the main characters in the art. Ancillary characters that are hard to see may be left out; a clearly visible main character may not.

Evidence: docs/business-rules/licensing-master-data.md#characters-named-on-a-marvel-submission

<!-- kb-decision {"id":"shared-db.marvel-submission-characters-characters-named-on-a-marvel-submission","kind":"incident","scope":"marvel-submission-characters","authority":"owner","date":"2026-12-28","status":"settled","source":"docs/business-rules/licensing-master-data.md#characters-named-on-a-marvel-submission","terms":["main characters","ancillary characters","characters on submission","Marvel characters"],"bindings":[],"includes":["On a Marvel submission, name the main characters in the art. Ancillary characters that are hard to see may be left out; a clearly visible main character may not."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## Freddy Krueger and MV/VN: which submission Character entry

**Settled - Ilona (Licensing), 2026-12-28, 5:08 PM EST, in the shared Licensing group chat.** Verbatim on Krueger: "If the artwork is a movie poster or features photography of the character Fred Krueger, then I select "Robert Englund" version." Verbatim on MV/VN: "When DesignFlow doesn't know the style guide, it should continue to suggest "MV/VN ( MV/SP)"". Record: [popcre/designflow-frontend#836](https://github.com/popcre/designflow-frontend/issues/836).

- **Krueger, movie poster or photography of the character:** "Fred Krueger As Portrayed By Robert Englund".
- **Krueger, other artwork:** plain "Fred Krueger". This is inferred from the entries Ilona confirmed; Ilona did not state it as a rule.
- **MV/VN, style guide unknown:** suggest "MV/VN ( MV/SP )" first. When the style guide is known, it decides the entry.
- Both are suggestions only. A person on the licensing team confirms every one.

**Unknown: art from the 2010 film.** Warner Bros. lists that film as its own Property, with Freddy played by Jackie Earle Haley, not Robert Englund. Ilona was not asked about it. Do not apply the Robert Englund entry to 2010 film art without asking.

## Licensor naming aliases

**Settled - Albert Hazan, 2026-09-06.** The Licensor recorded as `VM` / "Viacom Multi" is Paramount, and is also the Nickelodeon licensor. Paramount, Viacom and Nickelodeon are one Licensor under this single record, not three. Any item, property or asset whose description names Paramount or Nickelodeon resolves to this Licensor. Never create a separate Paramount or Nickelodeon Licensor, and never report such an item as having an unknown Licensor because the word "Paramount" does not appear in the Licensor list.

## Creation and status

A Property discovered by an authorized licensor source starts Potential. A ColdLion-only Property under a Licensor with no authorized scrape data may be created from ColdLion's name and ownership as canonical truth, subject to identity and collision safeguards. Guarded ColdLion membership then makes it Active or Inactive (§6.48: ColdLion status is authoritative; mistakes in ColdLion are fixed at the source in ColdLion). A ColdLion Property inside a scrape-covered Licensor's scope still waits for the authorized scrape or Licensing review when its canonical match is unresolved.

No refresh hard-deletes licensing Master Data.

### Requesting a Property that is off or missing

**Settled - Albert Hazan, 2026-12-30.** Carlos, admins and the staff an admin turns on may ask in DesignFlow for a Property that is switched off or missing in ColdLion. It is picked from the licensor's own submission site list, never typed, and ColdLion adds it exactly as that site spells it. An admin approves. When ColdLion sends it, our side links it to its Licensor and fills in the licensor's Property ID by itself.

Not included: a Property that is already on, one whose licensor is not settled, and one the licensor lists as not allowed, unless the owner recorded an exception for that exact ID. This ruling is about Properties; who requests product codes is unchanged. Source: `popcre/designflow-backend` `docs/decisions/2026-12-24-request-mg-code-rules.md` (private).

## On the licensor's site and in ColdLion means we have the rights

**Status: Settled. Authority: Albert Hazan, 2026-08-18, 7:55 PM EDT.**

> "if they're available on the licensor's website (via the scrape) and Coldlion, then we have the rights to them. use this same logic for all Property questions going forward"

- A Property that is both in the captured data from its Licensor's own site and in ColdLion is one POP has the rights to. Do not ask Albert or look for paperwork.
- He said it about Paramount and NBCUniversal questions and applied it to all Property questions.
- **Being in only one of the two is not covered by this rule.** It is an open question, not proof that POP has no rights.

**These more specific rulings go first:**

- **Disney, Marvel, Lucasfilm / Star Wars:** being in the OPA submissions system is enough by itself. Whether a Property may be used for new work also depends on OPA listing it as compliant. See [OPA submissions presence is authority for entitlement](#opa-submissions-presence-is-authority-for-entitlement).
- **Warner Bros.:** the signed contract schedule decides. See [Warner Bros. contract entitlement](#warner-bros-contract-entitlement).
- **A Property the licensor lists as not allowed** is not requested, unless the owner recorded an exception for that exact ID. See [Requesting a Property that is off or missing](#requesting-a-property-that-is-off-or-missing).

## Warner Bros. contract entitlement

**Status: Settled. Authority: Albert Hazan, 2026-08-23, based on the countersigned Warner Bros. agreement and Amendments 1-3.**

- For POP's Warner Bros. agreement, the signed agreement plus countersigned Amendments 1, 2, and 3 are the controlling authority for which Properties are licensed. They form one continuous schedule of 163 Licensed Properties.
- The exact confidential list lives only in the private `u2giants/licensor-source-data` repository at `warner-bros/contract-properties.csv`. This public Business Logic Library intentionally points to that file instead of reproducing licensed rows.
- `warner-bros/contract-property-canonical-mapping.csv` connects every signed contract entry to one canonical STARLABS Submissions Property identity. Submissions remains the canonical Warner name and identity vocabulary; the contract controls licensing membership.
- Creative Assets or Art Assets visibility is not evidence of entitlement. A Property, file, or style guide being reachable in STARLABS does not make it licensed.
- **"360" means the Art Assets vocabulary only.** The Warner Creative source holds two separate Property vocabularies, and a count is meaningless without saying which one. As re-measured read-only against production on 2026-09-04: the Art Assets vocabulary holds **360** identities (227 identified by the source's own id, 133 by a natural-key fallback) and the Product Catalogue vocabulary holds a further **165**, for **525** Warner Creative Property identities in total. Wherever this page or a review package says 360, it means the Art Assets vocabulary; a 525 figure means both vocabularies together. Neither number is wrong.
- `warner-bros/creative-property-license-status.csv` is the private operational decision file for the 360 **Art Assets** Creative Property identities. As verified on 2026-08-23, it records 261 licensed identities, 97 inactive identities absent from the signed schedule, 2 inactive portal utility values that are not licenses, and 0 unresolved. **The 165 Product Catalogue identities are not covered by that file** and carry no licensing decision yet.
- Inactive or non-license Creative Assets identities remain preserved as source evidence, but they must not create canonical Property, Asset, or Style Guide links. Portal-presence status is separate: a source record may remain active in a capture manifest while its licensing status is inactive.
- A future signed amendment changes Warner entitlement only after the private contract schedule and mappings are updated and revalidated. A portal refresh, ColdLion change, or newly visible asset cannot supersede the signed schedule by itself.

## WildBrain Strawberry Shortcake property scope

**Status: Settled. Authority: Laura, POP licensing team, confirmed 2026-09-25 and relayed by Albert Hazan the same day.**

- For POP Creations, the Licensor WildBrain has exactly **one** Strawberry Shortcake Property: **SS/SSH**, the option of that name in WildBrain CPLG's MediaBox Product Approvals (Submissions) system.
- The Submissions system also offers `Strawberry Shortcake Bitty` and `Strawberry Shortcake Publishing`, and the rest of the WildBrain CPLG agency roster. None of these is ingested as a POP Property. The capture is kept only as private source evidence.
- From the WildBrain Creative site (the WildBrain DAM Franchise / Era hierarchy), the eras `Strawberry Shortcake: 2003`, `Strawberry Shortcake: Berry in the Big City`, and `Strawberry Shortcake: Bitty` are **not ingested**.
- The Creative-site root `Strawberry Shortcake`, and `SS/SSH`, both map to the Submissions Property `SS/SSH`. This is an explicit owner-reviewed equivalence, not a name match.
- The exact source identities and decisions live only in the private `u2giants/licensor-source-data` repository at `wildbrain/creative-to-submissions-strawberry-shortcake.csv` and `wildbrain/submissions/README.md`.

## Relationships

- One Licensor may own many Properties; each Property has one owning Licensor at a time.
- A Character may belong to multiple Properties.
- A Style Guide may contain multiple Characters, and a Character may appear in multiple Style Guides.
- Asset, Property, Character, Style Guide, and Franchise relationships become canonical only when the authorized source publishes the relationship directly.
- Co-occurrence, filename similarity, internal lists, or absence of better data do not prove a direct relationship.
- Sub-licensing routes stay flat in the current Licensor model. A sub-licensor such as Desperate or FanCreations remains an ordinary Licensor record and must not be merged with the underlying brand owner merely because the names are related.

## Marvel portal authority
<!-- kb-decision {"id":"shared-db.marvel-portal-purpose","kind":"exception","scope":"marvel-portal-purpose","authority":"owner","date":"2026-11-29","status":"settled","source":"docs/business-rules/licensing-master-data.md#marvel-portal-authority","terms":["Marvel","Disney","OPA","DCP Vault","creative assets","style guide","submissions"],"bindings":[],"includes":["DCP Vault for current Marvel creative assets and style guides","Disney OPA for Marvel submissions, approvals and submission vocabulary","Approved crosswalk for Creative label to OPA Property"],"excludes":["DCP Vault as submission authority","Shared source systems as canonical licensor identity","Unapproved creative to submission mapping"],"exception_to":["shared-db.licensor-identity"],"supersedes":[]} -->

**Status: Settled. Authority: Albert Hazan, November 29, 2026. Destination verified December 3, 2026.**

- Search [Marvel in Disney DCP Vault](https://dcpvault.disney.com/content/disney/en_US/homepage/marvel.html) for current Marvel style guides, creative assets, and asset filenames. Choose **Assets** for filename searches and **Style Guides** to browse.
- Use Disney OPA for Marvel submissions, approvals, and submission-side vocabulary. Marvel uses the Disney creation branch. The signed contract determines Marvel versus Disney studio placement.
- Keep OPA submissions, Vault creative records, and historical portal captures under their original source identities. Assign a Creative label to an OPA Property only through an approved crosswalk.

## Disney source-purpose authority

**Status: Settled. Authority: Albert Hazan, 2026-08-26 and 2026-08-27.**

- OPA is the Submissions workflow for Disney, Marvel, Lucasfilm / Star Wars, and Pixar. Marvel submissions remain under the Disney OPA branch by business rule.

### Which OPA submission form a product goes on

**Settled for the products named here - Ilona (Licensing), in the shared Licensing group chat, 2026-12-29 and 2026-12-31.** On 2026-12-29, 1:31 PM EST, verbatim: "The right template depends on two things 1) the licensing properties 2) the type of product. 3) is it print on demand submission?" Paperweights "are expected to be submitted under template Stationary Products should be North America > Stationary > Standard."

- **Paperweights:** Disney's "Stationery Standard (NA)" form, never Home. Ilona described them as "home office"; the current Disney contract lists paperweights in its Stationery product category, which agrees with the form.
- **Desktop organizer with a phone holder: Stationery. Recipe box: Home. Memo holder: Stationery.** Asked which template Licensing uses for each, Ilona answered on 2026-12-31, 9:46 AM EST: "a. Stationery b. Home c. Stationery". A desk organizer set that includes a phone stand counts as the first. A phone stand sold on its own does not: it stays on Toys.
- **Recipe boxes and memo holders share one code pair** (Stationery org > Single item Holder) with magazine holders and other desktop organizers. The code alone never picks the form there; read the description. The products Ilona did not name stay with the Licensing employee.
- **Other products (Historical, read from 172 past submissions, December 2026):** desk mats, sticky note holders, pencil cups, headphone stands and canvas paint kits went on Stationery; phone stands on Toys; perpetual calendars, hanging organizers and everything outside the MG01 types T and S on Home.
- **Property:** it chose only the brand version of the form. Every Star Wars submission used the "(Lucas)" version, and every Disney and Marvel one the plain version. No other effect of the property was found.
- **Print on demand (Historical):** six desk mat submissions were marked print on demand. All six used the ordinary Stationery form, with print on demand written in the text. Whether it changes the form for any other product is **Unknown**.
- **Desk organizer sets with pencil cups and no phone holder (Proposed):** Stationery, because the contract's Stationery category names desk organizers and pencil cups. No past submission shows it.
- **Unknown:** any other T or S type with no past submission, including magazine holders and desk organizers with no phone holder. The Licensing employee chooses. Do not guess from the product name.

DesignFlow applies this in `helpers/licensorSubmissionForm.js` of `designflow-item-master`.

### OPA cannot separate Marvel from Disney
<!-- kb-decision {"id":"shared-db.opa-disney-branch","kind":"exception","scope":"opa-disney-branch","authority":"owner","date":"2026-11-12","status":"settled","source":"docs/business-rules/licensing-master-data.md#opa-cannot-separate-marvel-from-disney","terms":["Disney","Marvel","OPA","submission branch","signed contract","Lucasfilm"],"bindings":[],"includes":["Marvel submissions use Disney creation branch","Signed contract schedule governs Disney versus Marvel Property placement","Lucasfilm retains its separate OPA branch and contract agreement rule"],"excludes":["Disney branch label as proof of Disney ownership","Portal grouping as canonical licensor identity"],"exception_to":["shared-db.licensor-identity"],"supersedes":[]} -->

**Status: Settled. Authority: Albert Hazan, 2026-08-31. Reaffirmed 2026-11-12 — do NOT ask Albert again whether the contract may place OPA Properties ([owner-rulings §6.36](../owner-rulings-part-4.md#636-owner-ruling--the-signed-contract-places-opa-properties-under-disney-marvel-or-star-wars-do-not-re-ask-albert-hazan-2026-08-31-reaffirmed-2026-11-12)).**

- Disney OPA includes Marvel submissions within the Disney creation branch. Lucasfilm / Star Wars has its own branch.
- This is confirmed in the captured OPA data, not assumed. Every captured OPA Property carries exactly one branch, and only two branch values exist: `disney` (1,445 Properties) and `lucasfilm` (74). Marvel Properties such as MV/AV, MV/BP, and MV/DP sit under `disney` and are identical to non-Marvel Disney Properties on every other captured axis (region, line of business, product type, template, workflow). No hidden backend separator exists behind the OPA front end.
- Consequence: OPA branch membership can prove that a Property is *not* Lucasfilm / Star Wars, but it can never distinguish Marvel from Disney. Direct OPA scope is therefore insufficient authority for the Disney-versus-Marvel question.
- Ruling: for the Disney and Marvel split only, the signed contract schedule is the controlling authority. Contract section membership decides Marvel versus Disney, and an OPA `disney` branch value must not be treated as a contradiction of a contract clause that places the Property under Marvel. Lucasfilm / Star Wars is unaffected and keeps the existing contract-and-OPA agreement rule.
- Because OPA cannot separate them, every scrape or generated list that groups OPA rows by Licensor must run the plausibility check in [`../licensor-assignment-sanity-check.md`](../licensor-assignment-sanity-check.md). Without it, four Marvel properties sat under Disney in the 2026-10-15 mapping workbook.

### OPA submissions presence is authority for entitlement

**Current-rights refinement (owner issue #2703, 2026-09-10):** OPA's paired
`Show Compliant Only` and `Show All` observations distinguish current selection
rights for the exact Property, route and authenticated account scope. Only the
newest approved complete explicit `compliant` observation permits new styles or
new introduction into ColdLion. An explicit `non_compliant` observation blocks
those new uses, while retaining historical styles, existing ColdLion identities
and source records. OPA does not distinguish formerly-held from never-held rights.
Legacy observations without two-view evidence are `unknown`, not current-rights
proof. A later explicit compliant observation may reactivate selection; omission
from a newer Show All never deletes or deactivates a Property. Evidence review
approval and compliance are separate facts. Studio placement and historical
Creative/Submissions mapping remain governed by their independent authority rules.
See [the structural and private-loader contract](../app-migration-notes/opa-route-compliance-loader-contract.md).

**Status: Settled. Authority: Albert Hazan, 2026-09-05.**

- Ruling: "If they appear in the OPA submissions system we have rights, regardless of the contract and we'll go by the submissions system." A Disney-family Property present in the captured OPA submissions system is licensed to POP, whether or not a signed contract clause names it.
- This governs ENTITLEMENT only - whether POP holds rights to a Property. It does not disturb the 2026-08-31 ruling above, which governs STUDIO PLACEMENT: whether a Property is Marvel or Disney is still decided by the signed contract schedule, because OPA branch membership cannot distinguish them.
- Consequence for DCP Creative: a DCP Vault source identity may acquire studio placement through an approved exact-source-identity crosswalk to OPA `licensed_property_id` values alone, with no contract assertion. The resolution ledger records this by leaving the contract assertion columns null; a null there now means "authority is the submissions system", not "authority is missing".
- Why this was needed: the K2557 crosswalk only ever created resolution rows for contract-named Properties. 180 captured DCP Vault identities had no ledger row at all, so they presented as "DCP Creative - unresolved authority" permanently while being invisible to the review queue, which lists only identities that already carry a pending row. property 44809937-39ab-4ea8-8354-ed25b2d00f3f was the owner-reported example - matched to OPA Properties 115 and 959 by name, named by no clause.
- Applied 2026-09-05: 96 of those 180 resolve to exactly one OPA Property and were recorded as approved on submissions-system authority. The remaining 84 have no OPA Property at all and are therefore NOT covered by this ruling; they are mostly shorts, umbrella and marketing slugs. Absence from OPA is not by itself a ruling that POP lacks rights - it is an open question.
- A Property absent from OPA gains nothing from this rule. Entitlement for those still needs a contract clause or a separate owner ruling.
- Signed agreements and schedules govern POP entitlement and every explicit Property-to-Licensor relationship they state. Direct captured OPA creation-branch membership governs submissions-system Property scope and relationships. Neither authority may be inferred from normalized names, canonical Master Data ownership, source labels, or landing-table families. Contract and direct OPA disagreement fails closed with both concrete assertions retained for Licensing review.
- DCP Vault is Creative style-guide and asset evidence for Disney, Lucasfilm / Star Wars, and Marvel; it cannot assign Property ownership on its own. DCP Creative presentation may acquire studio placement only through an explicit approved exact-source-identity crosswalk to one or more OPA `licensed_property_id` values and an authoritative signed-contract assertion, direct latest-approved OPA scope, or both in agreement. Missing authority, conflicting direct OPA scopes, and contract/OPA disagreement fail closed. Legacy multi-licensor / mixed-guide DCP rows (under the 2026-10-02 multi-licensor exclusion) remain excluded from Marvel Creative presentation; any earlier portal captures remain historical audit evidence.
- The historical DCP presentation-resolution ledger remains immutable evidence but is no longer current Property-to-Licensor/Studio authority. Its old contract, canonical, name, and source-title decisions must not drive current presentation.
- The known OPA Property-to-Character extract does not prove that other portal hierarchy relationships are absent. Capture direct hierarchy selectors when available; never synthesize them from `brandPropertyID`, constant `optionSourceID`, names, or table families.

## Source-purpose presentation

DB Data Admin presents scraped Property vocabularies by Licensor and business
purpose, not by landing-table family. Every section is either `Submissions` or
`Creative`; a Licensor with both has two sections because their vocabularies
may differ.

Source-internal labels do not create Licensors. Sega is one Licensor with two
source-purpose sections. Peanuts' source field named `property` means Art
Program, not a POP licensing Property.

Disney, Marvel, and Lucasfilm / Star Wars are three separate Licensors (Settled,
Albert Hazan, 2026-09-14). Each shows exactly two sections of its own,
Submissions and Creative (style guide); they are never merged into one Disney
Licensor group. Marvel's Submissions section still draws on OPA's Disney branch,
split by the contract schedule, because that is a portal limitation only.

Creative-to-Submissions equivalence requires authoritative direct evidence or
an explicit reviewed decision. Similar names are not a mapping. Every
unresolved Creative Property stays visible and is highlighted red in DB Data
Admin. Contract evidence remains separate and reports incomplete document
chains explicitly rather than inferring missing terms.

## Disney DCP Vault artwork withdrawal signals

**Settled: operational practice reported by Ilona, 2026-09-25** (Licensing;
relayed by Albert Hazan). Provenance and full quotation: issue
[#3347](https://github.com/popcre/shared-db/issues/3347)
(DCP capture qualification). This is how POP confirms that
Disney withdrew style-guide artwork. It is not a Disney written policy document
and is not a legal-rights ruling.

- Disney usually sends **no formal withdrawal notice**. A notice is the
  exception for a huge change, not the normal path. Do not design process
  around waiting for a letter.
- The normal operational signal is a style-guide image marked **"UPDATED"**.
  POP must notice what got removed and then **manually remove** the
  corresponding item. Withdrawal confirmation is that observation plus our
  manual action — not a vendor message.
- Alternate path: the style guide carries a **sunset date from the moment it
  is created**. That pre-existing date is the withdrawal signal.

**Separation of facts still in force:** disappearance from a portal is not by
itself verified Disney withdrawal, nor proof of legal entitlement, termination
or lack of rights. Observed source absence, confirmed vendor withdrawal (the
UPDATED-removal or sunset-date signals above), and legal rights remain three
separate facts. Missing identities are marked, never deleted; reappearance
preserves first-seen and first-withdrawal history.

This rule does not weaken the #3347 engineering contract (authenticated
exhaustive coverage, immutable retained provenance, zero failed fetches,
rejection of incomparable captures). It settles only what the business treats
as withdrawal confirmation.

## Licensing contract terms (royalty, FOB, CMF, term, channels)

**Status: Settled. Authority: Albert Hazan, 2026-12-16 (renewal rule) and 2026-12-17 (lookup route).**

- POP's current contract terms for every Licensor live only in the private `u2giants/pop_work` repository. This public library never reproduces rates, guarantees or confidential terms.
- Numbers: [`docs/licensing/contract-terms.csv`](https://github.com/u2giants/pop_work/blob/main/docs/licensing/contract-terms.csv), one row per Licensor, contract or schedule, rate type and property scope (wholesale, FOB, direct to consumer, distributor, CMF, minimum guarantee). Read it with `gh api repos/u2giants/pop_work/contents/docs/licensing/contract-terms.csv -H "Accept: application/vnd.github.raw"`.
- Channels, licensed products, properties and exceptions: [`docs/licensing/key-terms.md`](https://github.com/u2giants/pop_work/blob/main/docs/licensing/key-terms.md). The file register is `docs/licensing/README.md` in the same repository.
- A renewal replaces the earlier deal from the renewal's start date. Pick the row whose dates cover the date in question, then check property scope, channel and condition. A date match alone is not enough: a renewal can drop a Property, and some rates apply only to one Property, channel or period.
- Marvel talent likeness adds to the contract rate; see *Talent likeness and royalty* below.
- If the files do not answer the question, report it as Unknown. Do not infer a rate from another Licensor or an older contract.

## Talent likeness and royalty

Marvel charges two additional royalty percentage points when artwork contains talent likeness. Marvel is the only Licensor with this confirmed rule. The likeness flag belongs to the specific Style Guide Asset file, never to the Character or Property.

## `source_licensor_id` is attribution provenance, never current ownership

`core.taxonomy_source_ref.source_licensor_id` records **who attributed a row**: which Licensor's source data first supplied the name. It never records who owns the entity now. When a Character is re-licensed, the Character moves to the new Licensor and the provenance row's stamp deliberately stays at the old one. That behaviour is intentional and is enforced by contract D7d in [`supabase/tests/character_alias_and_source_provenance_contracts.sql`](https://github.com/popcre/shared-db/blob/main/supabase/tests/character_alias_and_source_provenance_contracts.sql): a freshness-only update must never re-derive `source_licensor_id` from the re-licensed target.

Any consumer that needs **current** ownership must read the live Licensor linkage on the entity itself — the Character's or Property's owning Licensor — never the source-ref stamp. This binds royalty and revenue reporting above all: attributing a royalty on the strength of `source_licensor_id` pays the Licensor that originally supplied the name instead of the Licensor that now owns the Character, and the failure would be silent, with no error and no test on the read side. Reading this column as current ownership is a defect even when nothing fails, because the D7d contract guards the write, not every downstream read.

This reading was flagged as a policy judgement — not a mechanical fact — by an independent reviewer during the #2426 adjudication, and is recorded here as the stated companywide contract (issue #2827). The column's behaviour is correct as designed and is not changed by this rule; only its interpretation is settled.

## Refresh cadence and conflict handling

Authorized licensor sources run at least weekly. Within their Property coverage, an authorized source wins disagreements about Property spelling or ownership. Outside that coverage, ColdLion-only Property data under a Licensor with no scrape data is canonical. ColdLion remains authoritative for Licensor names and normally for Property Active/Inactive, except where a signed entitlement schedule is explicitly controlling, as it is for Warner Bros. The §6.48 ruling directs corrections to ColdLion. When identity or coverage is ambiguous, retain evidence and send it to review rather than guessing.

## Disney diversity question: which characters count as women

**Settled, owner ruling by Albert Hazan, 2026-12-14.** On Disney's diversity question, only human or mostly human female characters count as women. That includes mermaids, mutants and humanoid aliens.

- **Do not count:** anthropomorphic female animals, creatures, puppets and droids.
- Albert's words, 1:15 PM EST: "i don't think we're going to do anthropomorphic female characters as women", followed by two well-known examples, an animal and a puppet, which are left out here under [ruling 6.51](../owner-rulings-part-4.md).
- **Evidence:** the ruling and its use in the live suggestions are recorded on popcre/designflow-backend#842.

## Implementation and evidence

The detailed source matrix, entity model, provenance rules, and structural contract remain in [`../core-master-data-consolidation-aim.md`](../core-master-data-consolidation-aim.md). This page is the companywide business authority.
