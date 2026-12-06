---
issue: 7070
status: OPEN
repo: popcre/shared-db
---

# Factory Approvals: prove a real form upload on the live site

Written 2026-12-06 2:57 PM EST from the Nov 25 handoff `2026-11-25T1514Z-edge-dev3-claude-factory-approvals-followups.md`, after re-checking GitHub. Self-contained; no chat context assumed.

## Goal
DesignFlow's live site (https://designflow.app) has a "Factory Approvals" screen where staff upload factory approval forms (Disney FAMA, NBCUniversal LMS, Dollar General, Walmart). It is released and works for reading. The one thing never proven live is an upload by a real staff member.

## Done when
After a licensing or production person uploads a real FAMA form on live: (1) a row exists in `core.factory_approval_form`, (2) the form-reading worker (Indra) has filled the name, number and expiry, (3) GET `.../forms/<id>/link` on the live API returns a link that serves a PDF. Then post signed proof on https://github.com/popcre/shared-db/issues/7070 and close it.

## Current verified state (2026-12-06)
- Issue https://github.com/popcre/shared-db/issues/7070 is OPEN. Last comment 2026-11-26 5:57 PM EST: `core.factory_approval_form` had 0 rows, so no staff upload exists yet. Nothing newer.
- Released and live: backend API (https://github.com/popcre/designflow-backend/pull/567), frontend (PRs 645, 647), production grants/policies (shared-db 7113, 7116, 7119 all merged), factory mapping task (#7127), the form reader (https://github.com/u2giants/popdam3/pull/1340 merged 2026-11-25).
- Everything else in the old handoff is resolved on #7070: Ilona's "admin access" report (cause was the old `users.level` copied into the token; fixed, Ilona now resolves as licensing, checked live 11:24 PM EST Nov 25), Admin Editor removed from licensing (12:43 AM Nov 26), production coordinators already had edit rights, the Factory Approvals menu was verified on sandbox and live, vendor RFQ 403 fix is on main.
- No AI login with an edit role exists on live and test data must not go on live, so only a real staff upload counts.

## Remaining steps in order
1. Read the latest comments on #7070 and recheck read-only: `select count(*) from core.factory_approval_form` on production (project qsllyeztdwjgirsysgai; read-only login via 1Password vault `vibe_coding` through op_run; use `BEGIN READ ONLY`). If rows now exist, go to step 3.
2. If still 0, put one line to Albert: ask one licensing or production person (Ilona or a production coordinator) to upload one real FAMA form on https://designflow.app/apps/factory-approvals. Do not upload anything yourself and write no synthetic rows. Then stop; that is the only wait.
3. Verify the three done-when points; check the Indra reader actually ran (form status moves off "Waiting to be read"). If it stays waiting, look at the popdam3 reader worker, not the DesignFlow API.
4. Post signed proof on #7070 and close it.
Minor leftover: the sandbox NBCU expiry on factory 92 is a manual test value (2026-12-20); the real value is 2027-05-28. Optional cleanup on sandbox only.

## Traps and learnings
- Live API path is `/api/core/api/factory-approvals/...`; `/api/factory-approvals/...` returns 404.
- The live backend login `designflow_prod_backend_runtime` form rows are insert-only: never add a form UPDATE.
- Production DB is read-only for AI. Secrets only through op_run; never print them.
- Waiting on CI: use `ai-pr-wait <n> --repo popcre/<repo> --fit-tool-call`; never `gh run watch` or sleep loops.
- Commit as Albert's verified identity; DesignFlow release rules are in each repo's GATEKEEPER.md (no code change is expected here).

## Windows notes
Nothing here uses Linux-only paths. Tools needed: gh, gcloud, 1Password op_run, psql or the Supabase management API. `ai-pr-wait` was installed in `~/.local/bin` on edge-dev3; only needed if a PR appears (use the WSL/ai-devops installed copy).

## Source handoffs this replaces
- 2026-11-25T1514Z-edge-dev3-claude-factory-approvals-followups.md

## Next-session prompt
```
Repo: popcre/shared-db (live proof also touches popcre/designflow-backend and designflow-frontend, read-only). Read the handoff 2026-12-06T1957Z-edge-dev3-claude-factory-approvals-live-upload-proof.md from HANDOFF.d on the repo's default branch on GitHub (if absent, it is in the ai-devops scratch output; ask for it). Issue: https://github.com/popcre/shared-db/issues/7070. First: read the issue's latest comments, then check read-only whether core.factory_approval_form on production has any rows. If none, send Albert one line asking a licensing or production person to upload one real FAMA form on live, and stop. If rows exist, verify the reader filled the fields and the file link serves a PDF, post signed proof on #7070 and close it. Never upload test data to live.
```
