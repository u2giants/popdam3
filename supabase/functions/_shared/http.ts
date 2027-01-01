/**
 * Shared HTTP response utilities for edge functions.
 *
 * Import:
 *   import { corsServe, err, json } from "../_shared/http.ts";
 *
 * Usage — wrap your serve() handler with corsServe() for dynamic origin-aware CORS:
 *
 *   corsServe(async (req) => {
 *     // no OPTIONS check needed — corsServe handles it
 *     return json({ ok: true });
 *   });
 */

import { serve } from "./http-server.ts";
import { logger } from "./logger.ts";
import { ReadableFault, RequestError } from "./request-error.ts";
import { newRequestContext, requestContext, runWithRequestContext } from "./request-context.ts";
import { sandboxOrigin } from "./sandbox-origin.ts";

const CORS_ALLOW_HEADERS = "authorization, x-client-info, apikey, content-type, x-agent-key, " +
  "x-supabase-client-platform, x-supabase-client-platform-version, " +
  "x-supabase-client-runtime, x-supabase-client-runtime-version";

const CORS_EXPOSE_HEADERS = "X-Row-Count, Content-Disposition, Server-Timing, X-Request-Id";

// Exact browser origins allowed to call PopDAM edge functions:
//   dam.designflow.app — PopDAM frontend
//   sg.designflow.app  — PopSG (StyleGuides) sister app
//   localhost / 127.0.0.1 (any port) — local dev
// Agents, the helper, and server-to-server callers send no Origin header and
// do not need CORS headers at all.
const ALLOWED_ORIGINS = new Set([
  "https://dam.designflow.app",
  "https://sg.designflow.app",
]);
const LOCAL_DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export function isAllowedOrigin(origin: string | null): origin is string {
  if (!origin) return false;
  return ALLOWED_ORIGINS.has(origin) || LOCAL_DEV_ORIGIN.test(origin) || origin === sandboxOrigin();
}

function resolveAllowedOrigin(origin: string | null): string {
  return isAllowedOrigin(origin) ? origin : "";
}

function buildCorsHeaders(allowedOrigin: string): Record<string, string> {
  if (!allowedOrigin) return {}; // rejected origin — omit CORS headers entirely
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers": CORS_ALLOW_HEADERS,
    "Access-Control-Expose-Headers": CORS_EXPOSE_HEADERS,
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  };
}

/**
 * Static headers kept for backwards compatibility with edge functions that
 * haven't been migrated to corsServe yet.  Prefer corsServe() for new code.
 */
export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": CORS_ALLOW_HEADERS,
  "Access-Control-Expose-Headers": CORS_EXPOSE_HEADERS,
};

/** Name the reply type, `json<SomeReply>(...)`, to have its shape checked. */
export function json<Reply = unknown>(data: Reply, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function err(message: string, status = 400): Response {
  const context = requestContext();
  if (context && status >= 500) context.failure = message;
  return json({ ok: false, error: message }, status);
}

/** The answer when a function fails without giving one itself. The fault goes to the log only. */
function faultResponse(error: unknown, requestId: string): Response {
  const message = error instanceof ReadableFault ? error.message : "Something went wrong. Please try again.";
  return err(`${message} Reference: ${requestId}`, 500);
}

/**
 * Drop-in replacement for serve() that adds dynamic origin-aware CORS to every
 * response.  Handles OPTIONS preflights automatically; the inner handler never
 * needs to check req.method === "OPTIONS".
 *
 * Allowed origins: dam.designflow.app, sg.designflow.app, localhost (any port).
 * Requests from other origins, and non-browser requests with no Origin header,
 * receive no CORS headers. Every response carries Vary: Origin.
 *
 * Every request gets an id, sent back as X-Request-Id and written in every
 * logger.ts line (#2191). A handler that throws answers a readable 500 with
 * that id; without this the browser would see only a failed connection. A
 * RequestError answers its own status and message.
 */
export function corsServe(handler: (req: Request) => Promise<Response>): void {
  serve((req: Request) => {
    const context = newRequestContext(req.url);
    return runWithRequestContext(context, async () => {
      const hdrs = {
        ...buildCorsHeaders(resolveAllowedOrigin(req.headers.get("Origin"))),
        Vary: "Origin",
        "X-Request-Id": context.requestId,
      };

      if (req.method === "OPTIONS") {
        return new Response(null, { headers: hdrs });
      }

      let response: Response;
      try {
        response = await handler(req);
        if (response.status >= 500) logger.error("request answered with a fault", { status: response.status, reason: context.failure });
      } catch (error) {
        if (error instanceof RequestError) {
          logger.warn("request refused", { status: error.status, reason: error.message });
          response = err(error.message, error.status);
        } else {
          logger.error("request failed", { status: 500, error });
          response = faultResponse(error, context.requestId);
        }
      }

      const headers = new Headers(response.headers);

      // json()/err() keep wildcard CORS for older non-corsServe functions.  Once a
      // function opts into corsServe, this wrapper owns CORS and must remove those
      // fallback headers for rejected browser origins.
      headers.delete("Access-Control-Allow-Origin");
      headers.delete("Access-Control-Allow-Headers");
      headers.delete("Access-Control-Expose-Headers");
      headers.delete("Access-Control-Allow-Methods");
      for (const [k, v] of Object.entries(hdrs)) headers.set(k, v);

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    });
  });
}
