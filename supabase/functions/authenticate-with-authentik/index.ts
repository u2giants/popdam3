/**
 * authenticate-with-authentik
 *
 * Mothballed by owner ruling (December 24, 2026): Microsoft 365 is the company single sign-on.
 * Kept but switched off: do not turn it on without a new ruling from Albert.
 *
 * Exchanges a validated Authentik id_token for a Supabase session token_hash.
 * The rules, and how to turn this on, are in docs/AUTHENTICATION.md (Path 2).
 *
 * Flow:
 *   1. Frontend completes PKCE code exchange with Authentik (public client, browser-side)
 *   2. Frontend POSTs { id_token, nonce } to this function
 *   3. This function validates the id_token via Authentik's JWKS and matches the nonce
 *   4. Opens the account already linked to the token's subject, or creates a linked
 *      account for an invited person. An email address alone never opens an account.
 *   5. Generates a magic-link OTP and returns { token_hash }
 *   6. Frontend calls supabase.auth.verifyOtp({ token_hash, type: 'email' })
 */

import { logger } from "../_shared/logger.ts";
import { requiredEnv } from "../_shared/env.ts";
import { createClient } from "../_shared/supabase-js.ts";
import type { Database } from "../_shared/typed-client.ts";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.10.0";
import { corsServe, err, json } from "../_shared/http.ts";

const AUTHENTIK_ISSUER = "https://auth.designflow.app/application/o/popdam/";
const AUTHENTIK_CLIENT_ID = "q779goioDDC4P9QzTZM9GiO7SGUraIwPlMvFPb6j";
const AUTHENTIK_JWKS_URL = "https://auth.designflow.app/application/o/popdam/jwks/";

const USERS_PER_PAGE = 1000;

// One answer for every refusal, so it does not tell a caller which addresses have accounts.
const refuse = () => err("Authentik sign-in is not available for this account. Use your normal sign-in, or ask an administrator.", 403);

const normalizeEmail = (value: unknown) => (typeof value === "string" ? value.trim().toLowerCase() : "");

async function sha256Base64url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

corsServe(async (req) => {
  // Off unless the AUTHENTIK_LOGIN_ENABLED secret is exactly "true" (docs/AUTHENTICATION.md).
  // Checked before the request is read, so a switched-off endpoint does nothing else.
  if (Deno.env.get("AUTHENTIK_LOGIN_ENABLED") !== "true") {
    return err("Authentik sign-in is turned off.", 403);
  }

  let body: { id_token?: unknown; nonce?: unknown } | null;
  try {
    body = await req.json();
  } catch {
    return err("Invalid JSON body");
  }

  const id_token = body?.id_token;
  const nonce = body?.nonce;
  if (!id_token || typeof id_token !== "string") {
    return err("id_token is required");
  }

  // Validate id_token against Authentik's JWKS
  let claims: Record<string, unknown>;
  try {
    const JWKS = createRemoteJWKSet(new URL(AUTHENTIK_JWKS_URL));
    const { payload } = await jwtVerify(id_token, JWKS, {
      issuer: AUTHENTIK_ISSUER,
      audience: AUTHENTIK_CLIENT_ID,
    });
    claims = payload as Record<string, unknown>;
  } catch (e) {
    return err(`Invalid id_token: ${(e as Error).message}`, 401);
  }

  // The token carries only the nonce's hash, so holding a copied token is not enough.
  if (!nonce || typeof nonce !== "string" || claims.nonce !== await sha256Base64url(nonce)) {
    return err("This sign-in was not started in this browser. Please try again.", 401);
  }

  const email = normalizeEmail(claims.email);
  if (!email) {
    return err("id_token does not contain an email claim", 400);
  }
  const subject = claims.sub;
  if (claims.email_verified !== true || typeof subject !== "string" || !subject) {
    return refuse();
  }

  const admin = createClient<Database>(requiredEnv("SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // The admin API has no exact email filter, so compare every account here.
  let emailAccountId: string | undefined;
  let subjectAccountId: string | undefined;
  for (let page = 1;; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: USERS_PER_PAGE });
    if (error) {
      logger.error("Authentik account lookup failed", { error });
      return err("Failed to look up the account", 500);
    }
    for (const user of data.users) {
      if (normalizeEmail(user.email) === email) emailAccountId = user.id;
      if (user.app_metadata?.authentik_sub === subject) subjectAccountId = user.id;
    }
    if (data.users.length < USERS_PER_PAGE) break;
  }
  // The address and the permanent Authentik id must point at the same account, or at none.
  if (emailAccountId !== subjectAccountId) {
    return refuse();
  }

  let accountId = subjectAccountId;
  if (!accountId) {
    // No app_metadata.provider here: the sign-up trigger then requires a pending invitation,
    // because the invitation list, not Authentik, decides who may join.
    const { data, error } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      app_metadata: { authentik_sub: subject },
      user_metadata: {
        full_name: (claims.name ?? claims.given_name ?? email) as string,
      },
    });
    if (error || !data.user) {
      logger.error("Authentik account not created", { error: error ?? undefined });
      return refuse();
    }
    accountId = data.user.id;
  }

  // Generate a magic-link OTP — does not send email, just produces a token_hash
  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  if (linkErr || !linkData?.properties?.hashed_token) {
    return err(`Failed to generate session: ${linkErr?.message ?? "no token"}`, 500);
  }
  if (linkData.user?.id !== accountId) {
    logger.error("Authentik session belongs to a different account");
    return refuse();
  }

  return json({ token_hash: linkData.properties.hashed_token });
});
