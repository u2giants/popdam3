---
issue: 2033
status: OPEN
owner: claude/issue-2033-session-close
---

# Invitation messages: one look at the live Users screen is left

Issue 2033 is closed because its definition of done is met. This file stays only for the two small items in section 6.

## 0. Business decisions only the owner can make

None — nothing in this workstream needs a business ruling.

Already settled, do not ask again: an account that exists is always kept when its invitation is cancelled (December 24, 2026, [PR 2326](https://github.com/u2giants/popdam3/pull/2326)).

## 1. What this application is

PopDAM is POP Creations' library of artwork and product files, used by its staff at https://dam.designflow.app. It is a React website with Supabase server functions and a database shared with other POP applications. The code is in https://github.com/u2giants/popdam3. Database structure is changed only in https://github.com/popcre/shared-db.

An administrator invites a person under Settings, Users, Invitations. The invitation is a database row; it creates no login account.

## 2. What we set out to do, and why

A security audit found that cancelling an old invitation could permanently delete a working employee account and still report success. The goal was to make that impossible, to tell the administrator what happened, and to stop people who join through company sign-in from staying "Pending". Plan: https://github.com/u2giants/popdam3/blob/main/docs/plans/issue-2033-revoke-invite.md

## 3. Current state

All of this is merged and live:

- [PR 2124](https://github.com/u2giants/popdam3/pull/2124): the account check, the three messages, and refusal of an invitation to an address that already has an account.
- [popcre/shared-db PR 8230](https://github.com/popcre/shared-db/pull/8230): company sign-in marks the invitation accepted. In production since December 24, 2026, 5:02 PM EST.
- [PR 2326](https://github.com/u2giants/popdam3/pull/2326): the automatic review fixer made cancelling never delete an account. Its server deployment succeeded: https://github.com/u2giants/popdam3/actions/runs/51714512113
- [PR 2162](https://github.com/u2giants/popdam3/pull/2162): the delivery record.

Proved on the live service on December 24, 2026, before PR 2326: the refusal, and one test invitation sent and cancelled with every account total unchanged. Record: https://github.com/u2giants/popdam3/issues/2033#issuecomment-8047623253

Not done: nobody has seen the messages on the live screen. The closing comment on issue 2033 left that to the administrator check for issue 2032. That check, https://github.com/u2giants/popdam3/issues/2032#issuecomment-8052376870, covered five other screens and not Users.

## 4. What we tried that did not work

- Taking the screenshot on December 24: no signed-in administrator browser was available to that session.
- Proving live that an unused account is removed: impossible, because a new invitation creates no account. PR 2326 has since removed that behavior.
- Matching an account to an invitation by address and creation date: the reviewer showed in https://github.com/u2giants/popdam3/issues/2135 that this does not prove a link. Do not bring it back.

## 5. Root causes and key findings

- The server rule is `revokeInvitation` in https://github.com/u2giants/popdam3/blob/main/supabase/functions/_shared/invite-revocation.ts. It always answers `account_removed: false`.
- The screen text is `revokeMessage` in https://github.com/u2giants/popdam3/blob/main/src/components/settings/UsersTab.tsx. Its first message, "Invitation and unused account removed.", can therefore never appear now. It is harmless leftover text.
- The Microsoft and Authentik sign-up path accepting an invitation is proved by the database test only. No real sign-up had happened by December 24, 2026.

## 6. Exact next steps

1. Look at the live screen. Sign in as an administrator at https://dam.designflow.app, then open Settings, Users, Invitations.
   - Enter an address that already has an account and press Invite. No email is sent. Expected: "This person already has an account. Change their access in the user list."
   - Sending a test invitation emails a real mailbox, so get the owner's yes in chat first. Send it to a company test mailbox, never an employee, then cancel it at once. Expected: "Invitation cancelled." and the row disappears.
   - You'll know it worked when both messages are seen, no test invitation is left, and the result is a comment on https://github.com/u2giants/popdam3/issues/2033 without the address.
2. Remove the message that can no longer appear, with its test row in https://github.com/u2giants/popdam3/blob/main/src/test/invitation-section.test.tsx and the `admin-users` refresh that depends on it.
   - You'll know it worked when the invitation test passes with the two remaining messages and the pull request is merged.
3. Delete this file in the pull request of step 2.
   - You'll know it worked when the file is gone from main and both results are on issue 2033.

## 7. Constraints and gotchas

- Never test with an employee's invitation or account. Four pending invitations belonged to real people on December 24, 2026; do not cancel them.
- `supabase/functions/admin-api/index.ts` is shared with the open security issues 2039 and 2040. The steps above do not need it.
- Never push directly to `main`; use a branch and a pull request.

## 8. Access and environment

- An administrator sign-in to https://dam.designflow.app in a browser. The session for issue 2032 had one on December 24, 2026.
- GitHub access as `u2giants`. No secret is needed; credentials live in the 1Password vault `vibe_coding`.

## 9. Open questions and risks

- Low risk: the messages are covered by a component test, and the server side was proved live. Only their appearance is unseen.
- Decided December 24, 2026: the coordinator closed issue 2033 without the screen check, because the plan's definition of done does not include it.
