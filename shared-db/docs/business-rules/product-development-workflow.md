---
summary: "Proposed business model for product development: projects, products, designs, submissions, samples, POs, and required properties of a workflow rule."
kind: living
status: current
read-when: defining or changing product-development stage and status transitions
---

# Product-development workflow business rules

**Status:** Proposed

**Why this exists:** the only detailed account of POP's product-development
workflow currently lives in an old PM/PIM implementation plan. A plan is not a
safe permanent rulebook. This page is the companywide collection point for the
workflow, regardless of which application presents it.

Individual sections may carry their own status. A section marked **Settled**
below is current authority for that subject even though the page as a whole is
still Proposed.

## Consolidated proposed business model

Product-development work is organized around real business objects, not generic
tasks alone:

- projects and offers;
- products, SKUs, and style numbers;
- designs and design collections;
- submissions and approvals;
- samples and revisions;
- pricing and factory requests;
- purchase orders and production orders;
- stage history, lifecycle state, evidence, and next-action ownership.

Applications may present different views for different jobs, but the underlying
business object and lifecycle remain the same. A status must say what happened
to the business object, not merely which screen or task list currently shows it.

## Required properties of a workflow rule

A workflow transition is not complete unless its rule states:

- the business object moving;
- the starting and ending state;
- who is allowed to move it, expressed as a job or role rather than a person's name;
- required evidence or approval;
- who owns the next action;
- what happens when the transition is rejected or reversed;
- which related objects must be notified or updated.

## Licensing status — backwards moves

**Status: Retired. Authority: Albert Hazan, chat 2026-10-21 and 2026-10-25.**

Albert Hazan's exact words (2026-10-21): “completely remove the backwards
licensing prevention. it's doing more damage than it's helping”. Confirmed
retired on 2026-10-25. Licensing statuses may now move in any order; no
application may block, or require a reason or role for, a backwards move.
The one exception is the PopPIM Licensed lists, which have their own limits on
moving forward and back ([step order below](#poppim-licensed-lists--step-order)).
Everything below in this section is historical record only and must not be
implemented.

**Former status: Settled 2026-10-09 (retired 2026-10-21).**

A licensing item may move backwards only when **all** of the following hold:

1. **From:** an approval state — Approved, Approved with changes, or Approved
   with revisions (including the stage-qualified forms Concept / 3D /
   Pre-production / Production Approved and their with-changes / with-revisions
   variants).
2. **Reason (required):** `buyer requested changes` OR `factory cannot
   mass-produce as approved`. No other reason permits a backwards move.
3. **Requested by:** Sales or Design only.
4. **Approved and applied by:** a Licensing Manager. The requester alone cannot
   apply the move.
5. **To:** a Resubmitted state only — Concept Resubmitted, 3D Resubmitted, or
   Pre-production Resubmitted — the stage that must be redone. Never an
   arbitrary earlier status.

If any condition is missing, the status does not move backwards.

### PopPIM Licensed lists — step order

**Status: Settled. Authority: Jessica Cortazar, Teams group with Albert Hazan,
2026-12-24 (question Q-UJZJ, step order) and 2026-12-28 (question Q-VNC6, moving
back). Albert Hazan sent both questions to Jessica, the second one as “the
expert for all things” Project Management.**

**Question:** should products on the new Licensed lists follow the steps in
order (A), or may staff move them to any step (B)?

**Jessica's answer:** “OPTION A The products can only move forward to the next
step, or back to the previous step. The skippable steps can be skipped forward
or backwards.” Jessica added one exception: a product may go back several steps
only when it goes to step 11, Ready to Submit.

- **Forward (Settled):** to the next step only. A step may be passed over only
  if it is marked *can be skipped* below.
- **Back (Settled 2026-12-28):** to the previous step only, passing over steps
  marked *can be skipped*, or straight back to step 11, Ready to Submit. The app
  stops any other move back.
- **Fixing a mistake (Settled 2026-12-28):** the person who made the last change
  may correct it, even where the limit would stop the move. Nobody else may go
  around the limit. Jessica's words: “A. The same person who made the last change
  can fix it in case it was a mistake”.
- **Scope:** only the PopPIM Licensed lists. Every other licensing status keeps
  the any-order rule from Albert's 2026-10-21 ruling above. The lists are
  designed but not built
  ([popcre/shared-db#7214](https://github.com/popcre/shared-db/issues/7214)).

| Steps | Track | Can be skipped |
|---|---|---|
| 1 Sales/Buyers Insight, 2 Design Brief, 3 Design In Progress, 4 Design Complete, 5 Fwd Sales/Buyer, 6 Buyer Picks (the SKUs are created here) | Once per project | None |
| 7 Licensing Sheet Creation, 8 Packaging Creation, 9 Licensing Sheet Revisions, 10 Licensing Sheet Approval | Per SKU | 8 and 9 |
| 11 Ready to Submit, 12 Concept Submitted, 13 Concept Needs Revisions, 14 Concept Approved w Comments, 15 Concept Approved | Per SKU, concept approval | 13; 15 when 14 was reached |
| 11 Ready to Submit, 12 Factory Choice, 13 Techpack for Factory Creation, 14 Sample Requested, 15 PPS Received | Per SKU, sampling, at the same time | None |
| 16 PPS Submitted, 17 PPS Needs Revisions, 18 PPS Approved w Comments, 19 PPS Approved by Licensor, 20 PPS Ship to USA, 21 PPS Approved by Buyer, 22 Pre-production Approved, 23 Production Approved | Per SKU, both tracks joined | 17, 18, 20, 21 and 22; 19 when 18 was reached |

- A SKU reaches step 16 only when its concept is Approved or Approved w Comments
  **and** PPS Received is done.
- Concept Approved w Comments is not marked as skippable in Jessica's list, but
  it and Concept Approved are alternatives: a SKU needs one of them, not both.

### Packaging and product are separate workstreams

**Status: Settled. Authority: Albert Hazan, chat 2026-10-20. Effective: 2026-10-20.**

Packaging and product are separate licensing workstreams and are never
evaluated against each other for moves. A product status is compared only with
product statuses, and a packaging status only with packaging statuses. Moving
from a product status to a packaging status, or the reverse, is never a
backwards move. The separation still holds. The backwards restriction that once
applied within each workstream was retired on 2026-10-21.

### Verified delegated requests

**Status: Settled. Authority: Albert Hazan, direct human reply in the
coordinating Codex chat, 2026-10-14.** Source reference: question call
`call_6614409938fe4a20b440bf6d2004976a`, item 0 (no clock time recorded).

**Exact business question:** “For licensing requests, may an authorized
employee submit on behalf of a named Sales or Design employee, provided that
person’s identity and role are verified?”

**Albert’s exact answer:** “Yes, allow verified requests on their behalf.”

An authorized employee may submit a licensing request for a named Sales or
Design requester when that person’s identity and role are verified. The named
person is the requester for condition 3 above; the employee submitting the
request does not supply or replace that person’s role.

#### What this changes

This settles the requester side of the licensing-status rule: a verified
delegate may submit for a named Sales or Design requester. It leaves the other
conditions above unchanged, which at the time included a Licensing Manager
approving and applying a backwards move (retired 2026-10-21). The business decision does not prescribe a
technical verification method.

### What this changes

**Historical (retired 2026-10-21).** This described the retired restriction. It must not be applied.

This was the only controlling rule for backwards licensing-status movement. It
replaces earlier long enumerations of allowed status pairs and any reading that
permits free jumps to an arbitrary earlier status. Applications must implement
all five conditions; a business reason alone is not enough, and a Licensing
Manager action alone is not enough.

### Historical examples (not separate rules)

The following pairs, previously circulated as a standalone list, are
**examples of condition 5**, retained as Historical. They do not compete with
the rule above and are not an exhaustive allowlist. Two refinements from the
2026-10-09 owner statement apply: the requester is Sales **or Design** (not
Sales only), and the factory-cannot-mass-produce reason is equally valid (the
list only named buyer requested changes).

| From | To | Illustrates |
|---|---|---|
| Production Approved | Pre-production Resubmitted | later approval, pre-pro must be redone |
| Production Approved with changes | Pre-production Resubmitted | same |
| Pre-production Approved | Concept Resubmitted | concept must be redone |
| Pre-production Approved with changes | Concept Resubmitted | same |
| Concept Approved | Concept Resubmitted | same stage redone |
| Concept Approved with changes | Concept Resubmitted | same |
| 3D Approved | Concept Resubmitted | concept must be redone |
| 3D Approved with revisions | Concept Resubmitted | same |
| Pre-production Approved | 3D Resubmitted | 3D must be redone |
| Pre-production Approved with changes | 3D Resubmitted | same |

## Licensor approval / submission number (BA#)

**Settled - Albert Hazan, 2026-11-27 ([owner-rulings §6.45, §6.46](../owner-rulings-part-4.md)).**

Every licensor gives each of our submitted styles its own approval / submission
number. POP calls it the **BA#** (Brand Assurance number) whatever the licensor
calls it. One concept, one field; the licensor's name for it is only a label.

| Licensor | What the licensor's approval sheet calls it |
|---|---|
| Disney, Marvel, Lucasfilm / Star Wars | "Disney Ref" (older Marvel Brand Assurance receipts: "Submission ID") |
| Warner Bros | No name: the number is printed in a box on the sheet (for example S1459335) |
| NBCUniversal, Peanuts, Sesame Street, WildBrain / Strawberry Shortcake | "Project Number" |
| Paramount (Viacom, Nickelodeon) | "Component #" |
| Sega | "Submission #" |
| Coca-Cola | "Item" |
| Aardman | No name: a 5-digit number printed before our SKU# |
| Paul Frank | "Article SKU" |
| WWE | "Submission Number" (older sheets), "Submission Reference" (newer) |
| One Piece (Toei) | Our own SKU# |
| Any other licensor | "Brand Assurance #" (BA#) |

ZAG is a defunct license and is ignored.

**Authority: DesignFlow is the source of the BA#.** DesignFlow PLM is the
authoritative record of each style's BA#. DesignFlow pushes it to ColdLion;
ColdLion's copy is downstream and must never be pulled back into DesignFlow
as truth. A blank DesignFlow BA# must never erase a number ColdLion already has.

## Starting production before licensor approval

**Settled - Albert Hazan, 2026-12-17.** Albert's words: "me or sales decides,
but licensing has to know to bring it to our attention. it should be rare if
we're doing our job right. designflow PLM tracking functions are supposed to
alert us in advance when it looks like there will be trouble. If we keep
running into a problem, the system should automatically find a pattern, for
example: every time we do a 3D product we budget (in the stages lists) 15 days
for sampling and it takes on average 21 days. suggest us to change the stage,
and why."

- **Who decides:** only Albert or Sales may decide to start production before
  the licensor's approval arrives. Licensing does not make that decision.
- **Licensing's duty:** Licensing must bring each such case to Albert's or
  Sales' attention before production starts.
- **It should be rare.** Frequent cases mean the schedule is wrong, not that
  the exception is normal.
- **Where timelines live:** licensor approval timelines are budgeted in the
  DesignFlow PLM Stages. DesignFlow tracking should warn in advance when an
  approval looks late, and should suggest a stage change (with the reason)
  when actual approval times keep exceeding the budget.

Evidence test: an "internal approval" (a DesignFlow licensing status value, or
the phrase in mail) given by Licensing alone does **not** prove the start was
authorized. It qualifies only when Albert or Sales approved first. Say
"approval", never "sign-off".

## Late samples

**Settled - Albert Hazan, 2026-12-24.** Albert's words:

> "late samples are someone not doing their job correctly. did the factory take too long? did the licensor take too long with their approvals? Did designers not send the design files in time? This is the type of thing we need The Oracle to be looking at and telling us where our process is falling short. This is the perfect use-case for The Oracle."

- **A late sample is a process failure.** It is not a one-time allowance to
  file under exceptions, even when the late sample is accepted.
- **The question to answer is which step took too long:** the factory, the
  licensor's approval, or the design files being sent.
- **The Oracle carries this out.** It reports where the process falls short, by
  pattern, and suggests a stage change with the reason when a stage keeps
  running over (see
  [Starting production before licensor approval](#starting-production-before-licensor-approval)).
- **Unknown:** whether one-time allowances other than late samples are counted
  as exceptions. He was offered two choices about that and picked neither.

Evidence test: name a step only when dated evidence shows it. Otherwise say
"cause not known".

A late sample is a process failure, not a one-time allowance: The Oracle finds which step took too long (factory, licensor approval, or design files) and reports the pattern.

Evidence: docs/business-rules/product-development-workflow.md#late-samples

<!-- kb-decision {"id":"shared-db.late-samples-late-samples","kind":"incident","scope":"late-samples","authority":"owner","date":"2026-12-24","status":"settled","source":"docs/business-rules/product-development-workflow.md#late-samples","terms":["late sample","sample delay","design files sent late"],"bindings":[],"includes":["A late sample is a process failure, not a one-time allowance: The Oracle finds which step took too long (factory, licensor approval, or design files) and reports the pattern."],"excludes":[],"exception_to":[],"supersedes":[]} -->

### Time to send the design files to the factory

**Status: Confirmed by staff, December 28, 2026, 5:28 PM EST,** in the shared Teams group with
Albert Hazan (Teams reference Q-PSN7), to a question asked on Albert's instruction. It is staff's
statement of the normal time, not a ruling by Albert.

- **Normal time: two working days**, counted from the Licensor's concept approval.
- **Both conditions must hold:** a factory is already chosen, **and** no RFQ line has to be made.
- **Condition not met, or not known:** this rule gives no time. Do not call the design files late
  because of it. No normal time has been stated for those cases.
- **Who acts:** Design sends the files. Albert Hazan chooses the factory (see
  [The factory for a sample](#the-factory-for-a-sample)).

## The factory for a sample

**Status: Settled. Authority: Albert Hazan, typed in chat, 2026-12-25 (EST).** He was asked
whether the person who types the sample request date in Master Data may also pick the factory
(Q145). His words:

> "'Sample Vendor' = Factory from albert. I (albert) choose this."

- The **Sample Vendor** column in Master Data is the **factory**.
- **Albert Hazan chooses it.** The person who types the sample request date does not, and
  neither does Oracle.
- A factory name that Oracle reads in an email is evidence of where a sample was made. It is
  not the choice, and must be marked as read from email.

## Proposed rules awaiting confirmation

The historical PM/PIM plan describes detailed POP and Spruce transitions,
including concept approval, sample requests and receipts, factory resamples,
Licensor submission, pre-production approval, production approval, buyer
selection, price requests, and factory waiting states.

Those sequences are valuable evidence of intended process but remain **Proposed**
here until Albert or the responsible business authority confirms them as the
current company workflow. Do not silently promote a sequence merely because a
screen or database status already implements it.

The workflow-rules section of the [source plan](https://github.com/u2giants/poppim-web/blob/main/docs/architecture-update-implementation-plan.md)
is historical evidence, not the official current rule.

## Unknowns to collect

- The complete current POP lifecycle, including required approvals. (Licensing
  status may move in any order, as settled above, except on the PopPIM Licensed
  lists; rollback for other statuses is still open.)
- The complete current Spruce lifecycle.
- Which job owns each next action.
- Which transitions are allowed to skip stages and who may approve the exception.
- How CRM opportunities, DAM assets, DesignFlow items, samples, and orders join the same lifecycle.

