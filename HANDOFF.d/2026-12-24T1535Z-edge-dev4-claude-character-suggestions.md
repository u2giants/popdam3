---
issue: popcre/designflow-frontend#836
status: OPEN
owner: claude/character-handoff
---

# Character suggestions for licensed SKUs: what is left (December 24, 2026, 10:35 AM EST)

This repository is public. SKUs, staff names, the chat id and Dropbox file names are in a private comment:
https://github.com/popcre/designflow-frontend/issues/836#issuecomment-8037999852 (called "the private comment" below).
Read it together with this file.

## 0. Business decisions only the owner can make

None. Nothing here needs the owner now.

Already settled, do not re-ask:

- December 24, 2026: the office is closed on Sunday, December 27. Check on Monday, December 28.
- December 23, 2026: the AI may hold a full conversation with the licensing contact named in the private comment, in the shared group chat only, without asking first.
- December 22, 2026: never write to staff privately.
- December 20, 2026: never ask staff for anything the AI can find. Only main characters count in scoring.
- December 20, 2026: keep the full character list as it is. No second pass, automatic learning or looser flags unless misses repeat.

## 1. What this application is

POP Creations makes licensed home products (Disney, Marvel, Warner and others). DesignFlow (https://designflow.app) is the product database staff use. The characters in the art of each new licensed SKU must be named before it is submitted to the licensor.

- PopDAM (this repository) runs a worker on Railway. It asks a model, `google/gemini-decision-2`, which characters are in the art of new licensed SKUs: [character-prefill.ts](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/character-prefill.ts).
- Suggestions are stored in the shared production database, table `plm.style_character_suggestion`. That database is managed in https://github.com/popcre/shared-db.
- DesignFlow shows them on the item page. A person clicks Confirm, or Edit and Save. The Disney form helper uses confirmed characters only.
- ColdLion is the company's ERP. It alone sets a SKU's property code (called MG06). DesignFlow copies it.

## 2. What we set out to do, and why

Save the licensing team from typing characters, without wrong characters reaching a licensor. The work left is to see staff confirmations and a picture check through, and then measure how good the suggestions are.

## 3. Current state

Everything built is merged and live. No code is unfinished.

- Worker: https://github.com/u2giants/popdam3/pull/2007, and pull requests 2010, 2012, 2013, 2015, 2017 and 2018 in the same repository.
- DesignFlow screens: https://github.com/popcre/designflow-frontend/pull/928 and https://github.com/popcre/designflow-item-master/pull/449.
- Database: https://github.com/popcre/shared-db/pull/7848, and pull requests 7857, 7906, 7940, 7942 and 7953 in the same repository.
- At 9:47 AM EST, December 24: 146 SKUs in the table; 33 confirmed, 72 suggested, 40 needs_review, 1 no_list.
- Of the first 6 confirmations that had a suggestion, 5 matched exactly and 1 had a character removed. Later ones have not been compared.
- Both picture-check workbooks are unchanged since they were made on December 19.
- The last message in the group chat is ours, sent 9:48 AM EST, December 24. No reply by 10:30 AM EST.
- A one-time scheduled report, `character-suggestions-week-check`, runs on the computer edge-dev4 on Monday, December 28, at 9:00 AM EST. It only reports. It does not write to staff.

Not started: comparing all confirmed characters with the suggestions.

## 4. What we tried that did not work

- Waiting in the background for a chat reply: three waits of about 25 minutes ended with nothing. Staff answer hours later. Check at set times instead.
- Relying on reply routing in a group chat: only a Teams Reply is routed, and staff often just type. Read the chat itself.
- Asking staff for character lists: the owner stopped it. The lists came from scrapes, past forms and item records.
- Offering Marvel designs only the licensing team's short list: guest stars were missed, 60 of 70 right. The wider list gave 69 of 70, with 16 flagged for a person.
- Scoring against submission forms alone: many forms do not match what is in the picture. See the [bake-off record](https://github.com/u2giants/popdam3/blob/main/docs/bake-offs/2026-12-18-all-licensor-character-picker.md).

## 5. Root causes and key findings

- A SKU with the wrong property offers the wrong characters, so staff cannot confirm it. The cure is the property code in ColdLion, never an edit in DesignFlow.
- In DesignFlow, DY/MM offers only its solo character. DY/MMF offers only Disney OPA Property 361. These codes stand for names and are not display labels.
- For Marvel, the property follows the style guide of the art on the licensing sheet. This is live in the database function `plm.style_guide_opa_property`.
- A needs_review mark is often by design: the character is real but is not on the licensing team's approved list.
- Two SKUs were confirmed with no characters. Their descriptions mention only buildings, so this was not treated as a fault.
- 57 licensed SKUs created since December 1 have no suggestion. The reason was not investigated.

## 6. Exact next steps

1. On Monday, December 28, 2026, read the group chat named in the private comment for anything newer than 9:48 AM EST, December 24. Done when you can say who answered and what.
2. If the property question on two SKUs is answered, post it on https://github.com/popcre/designflow-data-syncing/issues/371 and thank the person in the chat. Done when the comment is on that issue.
3. Answer any other question they asked, in that chat. If nobody has answered, tell the owner; send another reminder only if the owner asks for one. Done when no staff question is unanswered.
4. Read the property code of the SKU under "Promised" in the private comment. If it is now MMF, check that DesignFlow offers only the exact label shown for Property 361 on Disney’s live OPA site, then tell the licensing contact in the chat. The code change itself belongs to https://github.com/popcre/shared-db/issues/6208. Done when the message is sent.
5. Check issue 836 for the scheduled report first. If it is missing, count statuses with the query in section 8 and compare `confirmed_picks` with `suggested_picks` for every confirmed SKU: exact matches, names added, names removed, separately for "suggested" and "needs_review". Count properties with one fixed answer separately. Done when totals, with no SKUs, are on issue 836.
6. Look for the miss that matters: an unflagged SKU where a person added a main character. If names recur, send them to the licensing team as one short yes or no list. Done when each such name is listed, or there are none.
7. Find out why 57 licensed SKUs have no suggestion. Start with the queue function that [character-prefill.ts](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/character-prefill.ts) calls, and whether those SKUs have a picture in PopDAM. Done when each has a stated reason. Fix only a real fault.
8. When a picture-check workbook is filled in, re-score with its answers and correct the bake-off record by pull request. Done when the record shows the new figures.
9. When steps 1 to 8 are done, delete this file. Issue 836 covers other work too, so its state does not decide this.

## 7. Constraints and gotchas

- Every suggestion stays person-confirmed until accuracy reaches 95%.
- Never mark a character as approved by the licensing team unless they approved it.
- Never put licensed artwork, SKUs, character lists or row-level answers in a repository. Never store contract numbers. Never click Disney's final submit.
- Property codes change only in ColdLion, from a workbook that another session owns. Do not edit it from here.
- Use POP's terms exactly: say "SKU".
- The production database is read-only here. Structure changes go through https://github.com/popcre/shared-db.
- Off switch: `admin_config` key `CHARACTER_PREFILL`, set `enabled` to false. Do not use it without a fault.
- Times written to people are in EST. `created_time_date` values in the database are UTC.

## 8. Access and environment

- Database: 1Password vault `vibe_coding`, item `246sf23gymd64yudpmhswcnyle`, field `password`, passed as `PGPASSWORD` through the 1Password `op_run` tool. The full connection line is in the prompt of the scheduled report. Set `default_transaction_read_only=on`.
- Status query: `select status, count(*) from plm.style_character_suggestion group by 1`.
- Property codes: `dflow_prod."itemHeader"`, columns `item_num_id`, `udf_merchgroup05_fk`, `udf_merchgroup06_fk`.
- Teams: the `teams` tools, signed in as the company's Claude account.
- Workbooks: the company Dropbox. The folder is in the private comment.

## 9. Open questions and risks

- Staff may be slow over the holidays. Suggestions wait safely; nothing goes to a licensor unconfirmed.
- The scheduled report's prompt quotes an old starting count of 92. Use the counts in section 3.
- The table that links Marvel style guides to properties came from past forms (284 of 295 agree). The team did not approve it row by row.
