/**
 * The one PopDAM access gate for edge functions that work with the service key.
 *
 * Being signed in is not enough: the caller must hold PopDAM access, decided by
 * the same database function that ranked search uses (issue #2035). The check
 * runs with the caller's own token, because with the service key
 * `require_dam_access` always says yes.
 *
 * Answers: 401 not signed in, 403 signed in without PopDAM access, 503 when the
 * check itself fails. A failed check never lets the caller through.
 */
import { logger } from "./logger.ts";
import { requiredEnv } from "./env.ts";
import { authenticateUser } from "./admin-auth.ts";
import { extractBearerToken } from "./auth-policy.ts";
import { err } from "./http.ts";
import { requireDamAccess, searchAccessStatus } from "./search-access.ts";
import { createClient } from "./supabase-js.ts";
import type { Database } from "./typed-client.ts";

const ACCESS_CHECK_TIMEOUT_MS = 10_000;

/** For a caller whose sign-in was already verified: null when allowed, else the refusal to return. */
export async function damAccessRefusal(req: Request): Promise<Response | null> {
  const parsed = extractBearerToken(req.headers.get("Authorization"), "strict");
  if (parsed.kind !== "token") return err("Unauthorized", 401);
  try {
    const caller = createClient<Database>(
      requiredEnv("SUPABASE_URL"),
      requiredEnv("SUPABASE_ANON_KEY"),
      { global: { headers: { Authorization: `Bearer ${parsed.token}` } } },
    );
    await requireDamAccess({
      rpc: (name) => caller.rpc(name).abortSignal(AbortSignal.timeout(ACCESS_CHECK_TIMEOUT_MS)),
    });
    return null;
  } catch (error) {
    const status = searchAccessStatus(error);
    if (status === 401) return err("Unauthorized", 401);
    if (status === 403) return err("This account has no PopDAM access. Sign in with your company account, or ask an administrator for access.", 403);
    logger.error("PopDAM access check failed", { error });
    return err("Could not check PopDAM access. Please try again.", 503);
  }
}

/** Verify the user's sign-in and PopDAM access. Never accepts the service key. */
export async function requireDamCaller(req: Request): Promise<{ userId: string } | Response> {
  const auth = await authenticateUser(req, { parseMode: "strict" });
  if (!auth.ok) return err("Unauthorized", 401);
  return await damAccessRefusal(req) ?? { userId: auth.userId };
}
