import { err, json } from "./http.ts";
import type { ServiceClient } from "./service-client.ts";

/**
 * Cancelling an invitation (issue #2033).
 *
 * "Pending" does not mean "never joined": a person can be invited and then get
 * their account another way. So revoking deletes a login account only when it
 * was created by the invitation and never used. Deletion cannot be undone and
 * cascades to roles and access, so every doubt keeps the account.
 */

export type KeptReason =
  | "no_account"
  | "several_accounts"
  | "different_email"
  | "older_than_invitation"
  | "already_used"
  | "other_sign_in_method"
  | "administrator";

export type AccountDecision =
  | { remove: true; reason: "unused_invited_account" }
  | { remove: false; reason: KeptReason };

/** The fields of a Supabase auth user this decision reads. */
export interface InvitedAccount {
  email?: string | null;
  created_at?: string | null;
  last_sign_in_at?: string | null;
  identities?: Array<{ provider?: string | null }> | null;
  app_metadata?: { provider?: unknown; providers?: unknown } | null;
}

export const normalizeEmail = (email: string | null | undefined) => (email ?? "").trim().toLowerCase();

/** Decide whether the account behind a pending invitation may be deleted. */
export function decideInvitedAccount(
  invitation: { email: string; created_at: string },
  account: InvitedAccount,
  roles: string[],
): AccountDecision {
  const keep = (reason: KeptReason): AccountDecision => ({ remove: false, reason });

  if (normalizeEmail(account.email) !== normalizeEmail(invitation.email)) return keep("different_email");

  // No clock margin on purpose. The invitation row is written first and the
  // account only exists after the person follows the email, so a real invited
  // account is always later. A margin could only delete an older account.
  // An unreadable date gives NaN, which fails the comparison and keeps it.
  if (!(Date.parse(account.created_at ?? "") >= Date.parse(invitation.created_at))) {
    return keep("older_than_invitation");
  }

  if (account.last_sign_in_at) return keep("already_used");

  // Authentik accounts are created with an "email" identity and are told apart
  // only by app_metadata, so both lists have to say email and nothing else.
  const identities = (account.identities ?? []).map((identity) => identity.provider);
  const metadata = account.app_metadata ?? {};
  const providers = [
    ...identities,
    ...(metadata.provider === undefined ? [] : [metadata.provider]),
    ...(Array.isArray(metadata.providers) ? metadata.providers : []),
  ];
  if (identities.length === 0 || providers.some((provider) => provider !== "email")) {
    return keep("other_sign_in_method");
  }

  if (roles.includes("admin")) return keep("administrator");

  return { remove: true, reason: "unused_invited_account" };
}

/** Ids of the accounts with this email, whatever the letter case. Throws if the lookup fails. */
export async function findAccountIdsByEmail(db: ServiceClient, email: string): Promise<string[]> {
  const wanted = normalizeEmail(email);
  const { data, error } = await db
    .from("profiles")
    .select("user_id, email")
    .ilike("email", wanted.replace(/[\\%_]/g, "\\$&"));
  if (error) throw new Error(error.message);
  // ilike is still a pattern match, so confirm the exact address here.
  return (data ?? [])
    .filter((row: { email: string | null }) => normalizeEmail(row.email) === wanted)
    .map((row: { user_id: string }) => row.user_id);
}

async function checkAccount(
  db: ServiceClient,
  invitation: { email: string; created_at: string },
): Promise<{ userId?: string; decision: AccountDecision }> {
  const ids = await findAccountIdsByEmail(db, invitation.email);
  if (ids.length === 0) return { decision: { remove: false, reason: "no_account" } };
  if (ids.length > 1) return { decision: { remove: false, reason: "several_accounts" } };

  const userId = ids[0];
  const { data: roles, error: rolesError } = await db.from("user_roles").select("role").eq("user_id", userId);
  if (rolesError) throw new Error(rolesError.message);
  // Read last, so the "never signed in" answer is as fresh as possible.
  const { data: account, error: accountError } = await db.auth.admin.getUserById(userId);
  if (accountError || !account?.user) throw new Error(accountError?.message ?? "account not returned");

  return {
    userId,
    decision: decideInvitedAccount(
      invitation,
      account.user as InvitedAccount,
      (roles ?? []).map((row: { role: string }) => row.role),
    ),
  };
}

/** Route: revoke-invite. */
export async function revokeInvitation(db: ServiceClient, invitationId: string): Promise<Response> {
  const { data: invite, error: inviteError } = await db
    .from("invitations")
    .select("email, created_at, accepted_at")
    .eq("id", invitationId)
    .maybeSingle();
  if (inviteError) return err(`The invitation could not be read: ${inviteError.message}`, 500);
  if (!invite) return err("Invitation not found", 404);
  if (invite.accepted_at) return err("Cannot revoke an already accepted invitation");

  let checked: Awaited<ReturnType<typeof checkAccount>>;
  try {
    checked = await checkAccount(db, invite);
  } catch (e) {
    console.error("revoke-invite: account check failed:", e instanceof Error ? e.message : e);
    return err("Nothing was changed, because the account for this invitation could not be checked. Please try again.", 500);
  }
  const { userId, decision } = checked;

  // The account goes first: if this fails the invitation is still listed, so
  // the administrator can see that it is unfinished and try again.
  if (decision.remove && userId) {
    const { error } = await db.auth.admin.deleteUser(userId);
    if (error) {
      console.error("revoke-invite: account deletion failed:", error.message);
      return err("The invitation was not cancelled, because its unused account could not be removed. Please try again.", 500);
    }
  }

  const { data: removed, error: deleteError } = await db
    .from("invitations")
    .delete()
    .eq("id", invitationId)
    .is("accepted_at", null)
    .select("id");
  if (deleteError) return err(`The invitation could not be cancelled: ${deleteError.message}`, 500);
  if (!removed?.length) return err("This invitation was accepted or cancelled a moment ago. Refresh the list.", 409);

  return json({ ok: true, account_removed: decision.remove, reason: decision.reason });
}
