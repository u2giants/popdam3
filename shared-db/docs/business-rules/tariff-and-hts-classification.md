---
summary: "Business rules for HTS tariff classification: authority order, Sourcing ownership, festive-article visual review, risky-item chat, and duty components."
kind: living
status: current
read-when: changing HTS classification, festive-article handling, risky-item review workflow, or duty-component handling
---

# Tariff and HTS classification

**Status:** Proposed

## Business purpose

Tariff classification determines landed cost and compliance exposure. The system supports a human decision; it must not silently turn an uncertain AI suggestion into an authoritative classification.

## Authority and reasoning order

1. A directly applicable binding customs ruling is the strongest classification evidence.
2. The current official tariff schedule supplies heading text and rates.
3. Product identity, primary function, material, use context, construction, and installed-versus-portable distinctions support classification reasoning.
4. AI and internal precedent retrieval are decision support, not legal authority.

Some internal product names are not usable for customs, such as "glass shadowbox" and "molded shadowbox". Those items need a Customs Core Product Type approved by Sourcing. See [Internal, Customs and Licensor Core Product Type](merchandise-and-product-taxonomy.md#internal-customs-and-licensor-core-product-type--settled-owner-ruling-by-albert-hazan-2026-12-25) (Settled, 2026-12-25).

The reasoning must compare plausible headings and apply the governing interpretation principles. A product-to-code shortcut is not a durable rule merely because it worked once.

## DesignFlow and ColdLion HTS conflicts

**Status:** Settled (Albert Hazan, chat, 2026-12-22)

> "use our database of 220,000+ rulings to find out what you think the HTS number should be and let that be the tie breaker. or find it in our database of our customs broker's previous rulings."

- When an item's HTS number differs between DesignFlow and ColdLion, neither system wins automatically. Customs rulings decide, or our customs broker's previous filings.
- This covers conflicts between the two systems only. It does not authorize filling or changing other items' HTS numbers.
- A chapter 99 code (such as 9903.88.15) is a surcharge, not a classification.

### Known wrong HTS numbers stay in ColdLion

**Status:** Settled (Albert Hazan, chat, 2026-12-23)

> "leave the wrong numbers in coldlion"

He was asked who should correct 45 wrong HTS numbers in ColdLion: 41 MDF pencil cups and 4 framed or canvas pictures that DesignFlow already had right.

- DesignFlow keeps the corrected number. Nobody is asked to correct those numbers in ColdLion.
- A difference on those items is known and accepted, so it is not reported again as a new fault.
- **Limit:** he decided those 45 items. It does not make ColdLion's number right, and the tie-break above still decides any other conflict.

The 45 known wrong HTS numbers stay in ColdLion; DesignFlow keeps the corrected numbers.

Evidence: docs/business-rules/tariff-and-hts-classification.md

<!-- kb-decision {"id":"shared-db.coldlion-known-wrong-hts-known-wrong-hts-numbers-stay-in-coldlion","kind":"rule","scope":"coldlion-known-wrong-hts","authority":"owner","date":"2026-12-24","status":"settled","source":"docs/business-rules/tariff-and-hts-classification.md#known-wrong-hts-numbers-stay-in-coldlion","terms":["wrong HTS number","ColdLion HTS"],"bindings":[],"includes":["The 45 items reviewed in December 2026"],"excludes":["Any other HTS conflict"],"exception_to":[],"supersedes":[]} -->

## Leave brand and character names out of customs-ruling searches

**Status:** Settled (Albert Hazan, chat, 2026-11-23, 10:48 AM EST)

> "absolutely Leave brand and character names out of the ruling search - they don't appear in rulings and have no bearing on a products HTS classification."

- A search of customs rulings describes the physical product, such as what it is and what it is made of. Licensor, Property, brand and character names are left out of the search.
- **Limit:** this is about the ruling search. Whether an article is festive still depends on the artwork, see [Festive articles](#festive-articles-heading-9505-require-visual-artwork-review).

## Confidence and questions

If required product facts are missing, the workflow asks a focused question. It must not present medium- or low-confidence output as a completed classification. Human correction remains visible and should improve general reasoning, not create an unexplained one-product exception.

### Fix the system, not 20,000 items one by one

**Status:** Settled (Albert Hazan, chat, 2026-11-06)

> "this is just one small example. i don't want to correct 20,000 items one-by-one. i want the llm to use common sense so i don't have to correct. how do we do that?"

- A wrong or needless customs question is repaired in the classification system, so that similar products are handled too. People are not asked to correct items one by one, and no list of single-item exceptions is built.
- **Limit:** a person still answers a question about a fact that is really missing, and [Sourcing still reviews duty](#who-owns-duty-and-product-cost-review).
- **Source:** the exact words and date are in `popcre/designflow-backend` `plan_hts-ruler-and-intake.md` (private), written down by the session he said them to. The original chat was not found when it was looked for on 2026-12-31.

### The 90% accuracy goal covers every answer

**Status:** Settled (Albert Hazan, chat, 2026-12-24)

> "no. to all where it was given the opportunity to ask at most 3 clarification questions and had all its questions answered"

He was asked whether the 90% HTS goal should cover only the answers the AI marks high confidence.

- The goal is 90% right across all answers, not only the high-confidence ones.
- It is measured where the AI could ask at most three clarification questions and got an answer to every one it asked.
- **Limit:** this is how accuracy is measured. It does not say that any method has reached the goal.

The 90% HTS accuracy goal covers all answers where the AI could ask at most three clarification questions and had them answered.

Evidence: docs/business-rules/tariff-and-hts-classification.md

<!-- kb-decision {"id":"shared-db.hts-accuracy-goal-the-90-accuracy-goal-covers-every-answer","kind":"rule","scope":"hts-accuracy-goal","authority":"owner","date":"2026-12-24","status":"settled","source":"docs/business-rules/tariff-and-hts-classification.md#the-90-accuracy-goal-covers-every-answer","terms":["HTS accuracy goal","90%","clarification questions"],"bindings":[],"includes":["All answers, whatever their confidence"],"excludes":["A goal measured only on high-confidence answers"],"exception_to":[],"supersedes":[]} -->

## Classification answers belong to the product

**Status:** Settled (Albert Hazan, chat, 2026-12-20)

> "classification answers (in so much as they describe an attribute of the product) should be associated with the product."

- An answer that states a fact about the product, such as its main material or whether it hangs or stands, is kept with the product. It is not kept only with the quote or chat where it was given.
- The rule covers only answers that describe an attribute of the product.

## Duty components

Base duty, trade-remedy duty, reciprocal/country duty, and any specific dollar-per-unit duty are separate components. Store the components and the resulting total so a later reviewer can explain the number. A compound or non-percentage rate must not be forced into a percentage field.

Country defaults may prefill an empty field but must not overwrite a user's reviewed quote-specific value.

## External-data freshness

Government tariff schedules, trade-remedy lists, rulings, and country rates can change. Every operational dataset must retain source and effective date. Repository documentation may preserve historical rates as evidence, but it is not authority for today's legal rate.

## AI and precedent safety

Internal precedent search remains suggestion-only until measured comparison proves it safe. Revoked rulings cannot support a recommendation. AI failures, missing evidence, and fallback paths must be visible.

**Settled, November 20, 2026.** Albert authorized saving Luna-only results as accepted internal precedents when verified rulings support the result. A second model vote is unnecessary for this path. An accepted internal precedent remains decision support and does not authorize applying its classification to an item or quote.

## Who owns duty and product-cost review

**Settled, December 13, 2026 (owner statement, Albert Hazan, chat).** POP Creations does not have "buyers." **Sourcing personnel** are responsible for all product costs — including duty, freight, licensor royalty, customer dilution, and related landed-cost inputs — and are the internal staff who review and confirm RFQ duty classifications.

**Named exception, settled December 21, 2026 (owner statement, Albert Hazan, chat):** "give yuchen the ability to populate or change duty rates and to use the HTS ai classification system (and obviously to see the duty rate field)."

- Yuchen Zhou, who is outside sourcing, may see, fill in and change RFQ duty rates and use HTS AI classification.
- The exception is for Yuchen by name. Other production staff outside sourcing do not get the RFQ duty rate field.
- Sourcing still owns duty and product-cost review.

## Festive articles (Heading 9505) require visual artwork review

**Settled, December 13, 2026 (owner statement, Albert Hazan, chat).**

- Festive-article classification (Heading 9505) has very specific, subjective requirements that are hard to put on paper and **require looking at the actual artwork**.
- Selling "spooky" art around Halloween time is **not enough** — the artwork must be **explicitly holiday (Halloween) related**.
- The same rule applies to all holidays: for example, harvest-themed art is **not** festive unless it **explicitly invokes Thanksgiving**.
- Because recognizing "festive" is subjective and artwork-dependent, AI cannot currently be taught reliably to classify an article as festive from text descriptions alone. Text-only heuristics or keyword lists (such as matching "spooky", "fall", or generic seasonal words) must not automatically assert Heading 9505 as settled truth; festive determinations require human visual review of the actual artwork.

## Risky items are resolved in chat with the requester

**Settled, December 13, 2026 (owner statement, Albert Hazan, chat).** Risky HTS classifications (such as overruled or contradicted past filings, high-tariff material/substrate conflicts, large rival duty spreads, incomplete tariff lookups, or subjective festive-article calls) **should be hashed out in a chat with the user requesting the classification**, rather than treated as a static warning without interactive discussion.

## Implementation and evidence

DesignFlow's [classification reference](https://github.com/popcre/designflow-frontend/blob/develop/docs/ai-classification.md), backend HTS documents, and RFQ implementation files record system behavior and historical data-import choices. They must link here and remain implementation evidence, not a second business-rule source.
