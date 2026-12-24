---
issue: 2032
status: OPEN
owner: claude/vigorous-leakey-b9d680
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

All plans are at step 1. Code references are to `origin/main` at `1196c7b2`.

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

1. Do issue 2033 step 2 first. It is small, needs no database change, and stops permanent account loss. You'll know it worked when the revoke tests in its plan pass.
2. Do issue 2032. You'll know it worked when a write through the query tool is refused by the database in the shared-db preview.
3. Do issue 2038 steps 1, 2 and 4. You'll know it worked when the GitHub API shows the protections on.
4. Do issue 2034 step 1, which decides whether that finding rises to High. You'll know it worked when the answers are on the issue.
5. Take the rest in the order of the table. You'll know each worked when its plan's section 13 is met; close its issue then.
6. Delete this file when all eleven issues are closed.

Only one session at a time should edit `supabase/functions/admin-api/index.ts`: issues 2032, 2033, 2035 and 2041 all touch it. Issues 2036 and 2039 both touch the bridge agent, and 2036 waits for 2037 before changing the helper.

## 7. Constraints and gotchas

- Use a branch and pull request; never push to `main`. Database structure changes start in `popcre/shared-db`.
- Post no secret values, staff names, licensed names, SKUs, NAS paths or working attack input. The repository is public.
- Do not remove a working feature as a fix. Remote update, the database inspector and Authentik sign-in all stay.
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
