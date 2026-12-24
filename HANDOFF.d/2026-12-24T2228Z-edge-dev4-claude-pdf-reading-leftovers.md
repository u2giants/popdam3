---
issue: 2045
status: OPEN
owner: unassigned (written by claude/pdf-reading-review-findings)
summary: Two small PDF-reading notes and the remaining live proofs for the Meta-direct tasks, after the seven PDF reading review issues closed.
kind: handoff
read-when: Working on issue 2045, the Rich PDF model picker, the Indra-first paid-AI gate test, or live proof of Meta-direct PDF and ERP tasks.
repo: u2giants/popdam3
---

# Handoff: PDF reading leftovers (issue 2045)

Replaces the December 10 handoff for issue 1897. Its six blocking fixes shipped; everything still open in it is carried here.

## 0. Business decisions only the owner can make

None: nothing in this workstream needs the owner.

Already settled, do not re-ask:

- December 9, 2026: Muse Ember 1.1 is the selected model for the tasks it clearly won, set in the Model Pool and settings, never hardcoded.
- Owner rule: the paid AI page reader runs only after Indra (the text reader that goes first) has read the page.
- A paid mass AI run needs Albert's yes. None is needed here; let ordinary work produce the live proofs.
- December 7, 2026: fix only Blocking review findings; Notes go to a follow-up issue. That is why issue 2045 exists.

## 1. What this application is

PopDAM (https://dam.designflow.app) is POP Creations' library of design files; PopSG is its style-guide side. Repository: [u2giants/popdam3](https://github.com/u2giants/popdam3). It has a React web app, Supabase edge functions, a Railway cloud worker ([apps/worker](https://github.com/u2giants/popdam3/tree/main/apps/worker)), and two on-site programs that read files: the bridge agent on the Synology storage server and the Windows agent. The agents read text out of PDFs. Indra reads first; if a page still has too little text, a paid AI model transcribes the page image. "Rich PDF" is a separate worker job that extracts structured details from PDFs. "Meta-direct" means calling Meta's own API with models such as Muse Ember 1.1.

## 2. What we set out to do, and why

Resolve seven automatic review issues about PDF reading: [1873](https://github.com/u2giants/popdam3/issues/1873), [1879](https://github.com/u2giants/popdam3/issues/1879), [1882](https://github.com/u2giants/popdam3/issues/1882), [1886](https://github.com/u2giants/popdam3/issues/1886), [1891](https://github.com/u2giants/popdam3/issues/1891), [1897](https://github.com/u2giants/popdam3/issues/1897), [1980](https://github.com/u2giants/popdam3/issues/1980). The main risks were the Meta key being sent to the on-site agents and PDF reads being lost or run on the wrong model.

## 3. Current state (December 24, 2026)

- All seven issues are closed. [PR 2046](https://github.com/u2giants/popdam3/pull/2046) merged at 1:05 PM EST as [978e554](https://github.com/u2giants/popdam3/commit/978e5540a219017d4ea3ee982353b69e27167bd0). The automatic fixer's [PR 2074](https://github.com/u2giants/popdam3/pull/2074) merged at 1:24 PM EST and closed review issue [2047](https://github.com/u2giants/popdam3/issues/2047).
- Deployed and seen live that afternoon: edge functions, the worker, Windows agent 0.17.7, bridge agent 1.17.19. The hourly PDF re-check ran at 1:09 PM and 2:10 PM EST without errors.
- Proven live earlier: image tagging on Muse Ember 1.1 (December 10). The PDF page reader has one production row, also December 10, by the old route.
- Not started: the two notes in steps 1 and 2 of section 6.
- Not seen live: a scanned page through the new server route; Rich PDF on its selected Meta model; per-item ERP sorting on its selected Meta model; the Settings page check for Rich PDF Extraction.

## 4. What did not work

- The automatic fixer failed on issue 1897 (commit failed), so it was fixed by hand.
- Publishing a bridge change without raising the version in [apps/bridge-agent/package.json](https://github.com/u2giants/popdam3/blob/main/apps/bridge-agent/package.json) leaves the storage server on the old build. Always raise it.
- Installs and full suites on edge-dev4's D: drive crawled because the drive was saturated. A copy on C: ran quickly.
- Two Windows maintenance-lease tests fail on edge-dev4 without administrator rights. Bridge stale-record and watchdog tests fail there on main too. Rely on CI for those.
- Watching ordinary work on the afternoon of December 24 showed no paid page read by the new route.

## 5. Findings

- The agents no longer receive the Meta key. They call `transcribe-pdf-page` in [agent-api](https://github.com/u2giants/popdam3/blob/main/supabase/functions/agent-api/index.ts); its access rule is in [MODEL_RULES.md](https://github.com/u2giants/popdam3/blob/main/docs/MODEL_RULES.md).
- `modelAllowedForTask` in [ai-model-options.ts](https://github.com/u2giants/popdam3/blob/main/src/lib/ai-model-options.ts) has no rule for `rich_pdf_extraction`, while `richPdfModelFromSetting` in [rich-pdf.ts](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/rich-pdf.ts) accepts only Meta-direct and Claude models. An unsupported choice stops the job with a clear reason, so nothing is read wrongly.
- The Indra-first gate is [indra-first.ts](https://github.com/u2giants/popdam3/blob/main/packages/agent-common/src/indra-first.ts). Only that helper is tested, in [indra-first.test.ts](https://github.com/u2giants/popdam3/blob/main/packages/agent-common/src/indra-first.test.ts). Its callers are not: the `pdf-backfill.ts` and `pdf-text-sampler.ts` files in [the bridge](https://github.com/u2giants/popdam3/tree/main/apps/bridge-agent/src) and [the Windows agent](https://github.com/u2giants/popdam3/tree/main/apps/windows-agent/src).

## 6. Next steps

1. In `modelAllowedForTask`, allow only `meta-direct/*` and Claude models for `rich_pdf_extraction`. Match every form `richPdfModelFromSetting` accepts, including `anthropic/` and `anthropic-direct/` prefixes and bare `claude-` names. You'll know it worked when tests in [ai-model-options.test.ts](https://github.com/u2giants/popdam3/blob/main/src/test/ai-model-options.test.ts) accept those and refuse another provider.
2. Add a test that drives an agent's real extraction path with a fake paid provider while Indra is missing, then while it has failed. You'll know it worked when both cases record zero paid calls, and the test fails if the gate is removed.
3. Ship both by pull request and confirm the deploy. You'll know it worked when CI passes on main and the live site carries the commit.
4. Look, read-only, for the live proofs: a `pdf_text_samples` row with `extraction_method = 'ai_vision'` dated after December 24, 2026 1:05 PM EST; a `style_groups` rich metadata write by a Meta-direct model; and an ERP item sorted by a Meta-direct model. Check the selected models first, since settings may have changed. You'll know it worked when each has one production row.
5. Open Settings, AI Settings on the live site. You'll know it worked when Rich PDF Extraction shows its selected model with no error.
6. Update section 4 of [the evaluation record](https://github.com/u2giants/popdam3/blob/main/docs/bake-offs/2026-12-09-muse-ember-1-1-evaluation.md), close [issue 2045](https://github.com/u2giants/popdam3/issues/2045), and delete this file. You'll know it worked when the issue shows closed and the file is gone from main.

## 7. Constraints

- Public repository: no secrets, item numbers, licensed names, private filenames or storage paths.
- Branch and pull request only. Database structure changes go through popcre/shared-db; none is needed here.
- Production is read-only for the proofs. Never hardcode a model name.
- Update, restart or scan the on-site agents only by [the deployment guide](https://github.com/u2giants/popdam3/blob/main/docs/deployment.md), and first check that no other session is running a scan.

## 8. Access

- GitHub login u2giants. Production database project `qsllyeztdwjgirsysgai`; its address and key are in 1Password vault `vibe_coding`, item "Supabase Runtime Keys - shared POP database (production)". Never print values.
- Worker version is in `admin_config` key `WORKER_HEARTBEAT`; agent versions are in `agent_registrations`.

## 9. Risks and open questions

- A real page may not need the paid reader for some time. That delays proof; it is not a fault.
- If the first paid read fails, start with the `transcribe-pdf-page` access rule in MODEL_RULES.md: it limits which PDFs may be read.
- Decision, December 24, 2026: the seven issues closed on tests, deploys and the live re-check; the three unseen paid paths were moved openly to issue 2045.
