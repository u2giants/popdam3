/**
 * Keeps the Supabase sign-in alive (#1396).
 *
 * Supabase access tokens expire after one hour. The refresh token stored at
 * sign-in is exchanged for a new pair before expiry, or after a 401, so the
 * Helper stays signed in until the user signs out or the refresh token is
 * revoked.
 */

import { getConfig } from "./config";
import { CredentialStoreError, clearSession, loadSession, storeSession } from "./credentials";
import { log } from "./logger";

/** Refresh when the access token has less than this long left. */
const EXPIRY_MARGIN_MS = 2 * 60 * 1000;

function isCredentialStoreError(err: unknown): err is CredentialStoreError {
  return (
    (typeof CredentialStoreError === "function" && err instanceof CredentialStoreError) ||
    (err instanceof Error && err.name === "CredentialStoreError")
  );
}

/**
 * Only treat HTTP 401 or a refresh-token-specific HTTP 400 (invalid_grant /
 * refresh_token_*) as a revoked/expired refresh token; other 4xx codes such as
 * 404, 408, 409, 422, or 429 may be transient or a misconfigured URL.
 */
function isRefreshTokenRejected(status: number, body: Record<string, unknown>): boolean {
  if (status === 401) return true;
  if (status !== 400) return false;
  const error = typeof body.error === "string" ? body.error.toLowerCase() : "";
  if (error === "invalid_grant" || error.startsWith("refresh_token_")) return true;
  const errorCode = typeof body.error_code === "string" ? body.error_code.toLowerCase() : "";
  if (errorCode.startsWith("refresh_token_")) return true;
  for (const key of ["error_description", "msg", "message"] as const) {
    const val = body[key];
    if (typeof val === "string" && /invalid refresh token/i.test(val)) return true;
  }
  return false;
}

export function tokenExpiresAt(accessToken: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString("utf-8"));
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

let inFlight: Promise<string | null> | null = null;

/**
 * Exchange the stored refresh token for a new session. Returns the new access
 * token, or null when signed out. A rejected refresh token clears the session
 * (normal signed-out state); a network failure keeps it so a later try can work.
 * Concurrent callers share one request because Supabase refresh tokens are single-use.
 */
export function refreshSession(): Promise<string | null> {
  if (!inFlight) {
    inFlight = doRefresh().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

async function doRefresh(): Promise<string | null> {
  const session = loadSession();
  if (!session) return null;
  const { supabaseUrl, supabaseAnonKey, damUrl } = getConfig();
  const base = (supabaseUrl || damUrl).replace(/\/$/, "");
  let res: Response;
  try {
    res = await fetch(`${base}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: supabaseAnonKey || "" },
      body: JSON.stringify({ refresh_token: session.refreshToken }),
    });
  } catch (e) {
    log.warn("Session refresh failed (network):", e instanceof Error ? e.message : String(e));
    return null;
  }
  const rawJson = await res.json().catch(() => null);
  const json =
    rawJson && typeof rawJson === "object" && !Array.isArray(rawJson)
      ? (rawJson as Record<string, unknown>)
      : {};
  if (!res.ok) {
    if (isRefreshTokenRejected(res.status, json)) {
      log.warn(`Session refresh rejected (${res.status}); signing out.`);
      try {
        clearSession();
      } catch (e) {
        if (isCredentialStoreError(e)) {
          log.warn("Could not clear rejected session from credential store:", e.message);
          return null;
        }
        throw e;
      }
    } else {
      log.warn(`Session refresh failed (${res.status}); will retry later.`);
    }
    return null;
  }
  const accessToken = json.access_token as string | undefined;
  const refreshToken = json.refresh_token as string | undefined;
  if (!accessToken || !refreshToken) {
    log.warn("Session refresh returned no tokens.");
    return null;
  }
  try {
    storeSession(accessToken, refreshToken);
  } catch (e) {
    if (isCredentialStoreError(e)) {
      log.warn("Could not save refreshed session to credential store:", e.message);
      return null;
    }
    throw e;
  }
  log.info("Session refreshed.");
  return accessToken;
}

/** Current access token, refreshed first if it is expired or about to expire. */
export async function getValidAccessToken(): Promise<string | null> {
  const session = loadSession();
  if (!session) return null;
  const exp = tokenExpiresAt(session.accessToken);
  if (exp !== null && exp - Date.now() < EXPIRY_MARGIN_MS) {
    return (await refreshSession()) ?? (exp > Date.now() ? session.accessToken : null);
  }
  return session.accessToken;
}
