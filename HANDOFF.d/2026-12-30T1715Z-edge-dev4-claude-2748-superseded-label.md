---
issue: 2748
status: BLOCKED
owner: claude/2748-superseded-plan
summary: "Issue 2748: the plan for the Superseded label is written. Not approved for building: Albert starts the build himself."
kind: ops
read-when: Starting or continuing issue 2748, the Superseded label
---

# HANDOFF: the "Superseded" label, planned and not built (December 30, 2026, edge-dev4/claude)

The plan is [docs/plans/issue-2748-superseded-label.md](../docs/plans/issue-2748-superseded-label.md). Read its STATUS first. It holds the full detail; this file only says where things stand.

## 0. Business decisions only the owner can make

- **Whether and when to build.** Not approved for building. The owner decides, and starts the build in a separate session himself. His words, December 30, 2026, 12:02 PM EST: "Q203 is a No. as i said, it needs a full plan written out and it will NOT be built here".
- **A or B:** do the 138 files in OLD-type folders that are newer than every same-named file outside get the label (A) or not (B)? Plan, section 8.
- Already settled, do not ask again: the older file gets the label, and which terms and folders count (question 136, "Q136: A", December 30, 2026).

## 1. What this application is

PopDAM (https://dam.designflow.app) is POP Creations' library of product artwork. Plan, section 2.

## 2. What we set out to do, and why

Show staff which design files a newer one has replaced, so nobody works from an old file. Albert wants it built in its own session, from this plan.

## 3. Current state

- **Done:** the ruling is recorded in [shared-db](https://github.com/popcre/shared-db/blob/main/docs/business-rules/digital-assets-and-file-integrity.md#superseded-design-files) ([pull request 8681](https://github.com/popcre/shared-db/pull/8681)), and the plan is written.
- **Done:** a reference script reproduces the December 25 list. Choice A labels 4,811 files, choice B 4,673.
- **Not started:** all building. No table, code, setting or job exists. This session changed nothing in production.

## 4. What did not work

- The first script's folder test was too wide and its name list lacked "round 2" and names ending in "old". The reference script corrects both. Rejected designs: plan, section 7.

## 5. Key findings

- Only administrators can change a file record today, so only they can correct a label, unless Albert says otherwise.
- A test in the website forbids the word "Superseded". It must change on purpose. More: plan, section 6.

## 6. Exact next steps

1. Wait. No AI session starts the build. *Ready when Albert opens a session for it himself.*
2. That session uses the launch prompt at the end of the plan and starts at step 0.

## 7. Constraints

Plan, section 11. The repository is public: no real file names. Shared-database structure starts in popcre/shared-db. Never `gh pr merge --auto` here.

## 8. Access

Plan, section 12. Private evidence: the owner's Dropbox folder `ai/popdam3-superseded-file-names-2026-12-25`.

## 9. Open questions and risks

The two owner decisions in section 0. Risks: plan, section 13.
