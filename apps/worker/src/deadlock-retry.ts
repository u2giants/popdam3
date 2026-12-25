/**
 * Jobs that run side by side may lock the same rows in opposite order. Postgres
 * then cancels one of the two requests (40P01) and undoes all of it, so sending
 * the same request again is safe, and a paid result is not lost with it.
 */
import { logger } from "./logger.js";

const MAX_REPEATS = 3;

async function isDeadlock(response: Response): Promise<boolean> {
  if (response.ok) return false;
  const body = await response.clone().json().catch(() => null) as { code?: unknown } | null;
  return body?.code === "40P01";
}

/** The database client's fetch. */
export async function fetchRepeatingDeadlocks(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  for (let repeats = 0; ; repeats++) {
    const response = await fetch(input, init);
    // Only a text body can be sent twice.
    const repeatable = !(input instanceof Request) && (init?.body == null || typeof init.body === "string");
    if (repeats >= MAX_REPEATS || !repeatable || !await isDeadlock(response)) return response;
    logger.warn("database deadlock; sending the request again", { path: new URL(String(input)).pathname, repeat: repeats + 1 });
    // A random pause, so the two requests do not meet again.
    await new Promise((resolve) => setTimeout(resolve, 50 + Math.random() * 200));
  }
}
