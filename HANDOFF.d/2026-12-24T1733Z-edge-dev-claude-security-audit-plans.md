---
issue: 2032
status: OPEN
owner: claude/security-audit-coordinator
---

# Security audit: eleven fix plans, none started

The audit is complete. Every finding has an issue and a plan. No fix has been written.

## 0. Business decisions only the owner can make

None. Every step is technical and goes through the normal merge path.

## 1. What this application is

PopDAM is POP Creations' internal library of product artwork and documents; PopSG is its style-guide side and shares the code. It has a React website (https://dam.designflow.app), Supabase edge functions on a database shared with other POP applications, a Railway worker, a bridge agent on the NAS, Windows render agents and a desktop helper.

## 2. What we set out to do, and why

On December 24, 2026 Albert asked for a senior-level security audit, with a fix plan for each issue filed on GitHub. The report is [docs/audit-2026-12-24-security.md](../docs/audit-2026-12-24-security.md).

## 3. Current state

| # | Severity | Issue | Plan |
|---|---|---|---|
| 1 | High | [Make the admin "read-only" database query actually read-only](https://github.com/u2giants/popdam3/issues/2032) | [plan](../docs/plans/issue-2032-readonly-query.md) |
| 2 | High | [Stop "revoke invitation" from deleting a working account](https://github.com/u2giants/popdam3/issues/2033) | [plan](../docs/plans/issue-2033-revoke-invite.md) |
| 3 | Medium | [Verify identity properly in the Authentik sign-in endpoint](https://github.com/u2giants/popdam3/issues/2034) | [plan](../docs/plans/issue-2034-authentik-email-trust.md) |
| 4 | Medium | [Check PopDAM access, not just sign-in, on file and tag services](https://github.com/u2giants/popdam3/issues/2035) | [plan](../docs/plans/issue-2035-dam-access-gates.md) |
| 5 | Medium | [Upgrade packages with published security flaws](https://github.com/u2giants/popdam3/issues/2036) | [plan](../docs/plans/issue-2036-patched-dependencies.md) |
| 6 | Medium | [Lock the package versions used to build the desktop helper and embedding service](https://github.com/u2giants/popdam3/issues/2037) | [plan](../docs/plans/issue-2037-reproducible-helper-build.md) |
| 7 | Medium | [Turn on GitHub protections for this public repository](https://github.com/u2giants/popdam3/issues/2038) | [plan](../docs/plans/issue-2038-repository-security-settings.md) |
| 8 | Medium | [Separate the design-file reader from control of the file server](https://github.com/u2giants/popdam3/issues/2039) | [plan](../docs/plans/issue-2039-container-privileges.md) |
| 9 | Low | [Stop admin services accepting rejected sign-ins](https://github.com/u2giants/popdam3/issues/2040) | [plan](../docs/plans/issue-2040-claims-fallback.md) |
| 10 | Low | [Limit what the thumbnail download service will fetch](https://github.com/u2giants/popdam3/issues/2041) | [plan](../docs/plans/issue-2041-thumbnail-fetch.md) |
| 11 | Low | [Make the embedding service refuse to run without its key](https://github.com/u2giants/popdam3/issues/2042) | [plan](../docs/plans/issue-2042-embed-service-key.md) |

All plans are at step 1. The report and plans merged in https://github.com/u2giants/popdam3/pull/2044. Code references are to `origin/main` at `1196c7b2`. On December 24 at about 2:07 PM EST all eleven weaknesses were rechecked on `4346aeb9` and were still present, with nobody working on them.

## 4. What did not work

- The keyword filter in the database query function looked safe on reading. A local test showed it never matches.
- A concern that outside pull requests could reach secrets through the review workflow was checked and dropped.
- `npm view` failed on this machine with a cache error. Versions were read from the npm registry address instead.
- The Supabase, Railway and NAS connectors did not connect, so nothing live was inspected beyond the embedding service and GitHub settings.

## 5. Root causes and key findings

- Security that depends on inspecting text failed; the database must enforce it (issue 2032).
- "Pending" on an invitation does not mean the person has not joined (issue 2033).
- Several services check sign-in but not PopDAM access (issue 2035).
- The repository is public, so issues and commits are visible to everyone.

## 6. Exact next steps

Albert asked on December 24, 2026 for "a new session to act as coordinator and have individual nested subsessions fix each". The coordinator starts one nested session for each issue, in the order below, and writes no fix itself.

| Start when | Issue | Why it waits |
|---|---|---|
| At once | 2033 | Nothing. It stops permanent account loss, so it merges first |
| At once | 2032, steps 1 and 2 only | These are database work. Steps 3 to 5 wait for 2033 to merge |
| At once | 2034 | Nothing. Step 1 decides whether the finding rises to High |
| At once | 2038 | Nothing. Do step 5 when no other pull request is waiting to merge |
| At once | 2042 | Nothing |
| 2042 merged and 2038 step 4 merged | 2037 | Shares the embedding service and the workflow files |
| 2032 merged | 2035 | Shares `admin-api/index.ts` |
| 2037 merged | 2036 | The helper needs its lockfile first |
| 2035 merged | 2041 | Shares `admin-api/index.ts` |
| 2041 merged | 2040 | Shares the administrator sign-in check |
| 2036 and 2037 merged | 2039 | Shares the bridge agent and the embedding service |

1. Read this file and the audit report, then check that no issue has been claimed, fixed or closed since. You'll know it worked when each of the eleven has a current state.
2. Start the five sessions marked "At once". Give each one its issue link, its plan link, the files it may edit and the condition it must wait for. You'll know it worked when each reports the plan step it is on.
3. When a session finishes, check its merged pull request and its live proof before starting whatever was waiting for it. You'll know it worked when the plan's section 13 is met.
4. Close an issue only after its live proof is on the issue. You'll know it worked when the issue is closed with that evidence.
5. When all eleven are closed, mark the plans done, update the audit report to say what was fixed, and delete this file.

Only one session at a time may edit `supabase/functions/admin-api/index.ts`. The order for that file is 2033, 2032, 2035, 2041, 2040.

## 7. Constraints and gotchas

- Use a branch and pull request; never push to `main`. Database structure changes start in `popcre/shared-db`.
- Post no secret values, staff names, licensed names, SKUs, NAS paths or working attack input. The repository is public.
- Do not remove a working feature as a fix. Remote update, the database inspector and Authentik sign-in all stay.
- Each nested session uses its own worktree and branch, and updates its own plan's STATUS table in its own pull request. Only the coordinator edits this file.
- This repository has no automatic merging or merge queue. Wait for the checks, then squash merge.
- Issues 2032 and 2033 both need database changes. Each claims its own objects in `popcre/shared-db`.
- If the history scan in issue 2038 finds a real secret, replace that secret before anything else and never print it.
- Issue 2035 must confirm every employee's access row before its gate goes live.

## 8. Access and environment

- GitHub: `gh` is signed in as `u2giants`. Sign posts with `$AI_GH_SIGNATURE`.
- Secrets are in the 1Password vault `vibe_coding`. Never print a value.
- NAS work: load the `synology-nas` skill.

## 9. Open questions and risks

- How many invitations are affected today (issue 2033, step 1).
- Whether Authentik lets people register or change their own email (issue 2034, step 1).
- Whether an old secret exists in git history (issue 2038, step 3).
- Some long files were not read line by line; the report lists them.
