import { externalSupabase } from "@/lib/external-supabase";

const MAX_REPORTS_PER_PAGE_LOAD = 5;
const MAX_TEXT = 2_000;

const reported = new Set<string>();

function describe(error: unknown): { message: string; stack: string } {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`, stack: error.stack ?? "" };
  // Database errors are plain objects. Take only the message: the rest can hold row contents.
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return { message: typeof message === "string" ? message : "A value that is not an error was thrown", stack: "" };
}

/**
 * Sends a website error to the server's log (#2185): the message, the stack, the
 * page path without its query, and the build. The server masks personal data.
 * A failed report is ignored on purpose: reporting must never cause an error.
 */
export async function reportError(error: unknown): Promise<void> {
  try {
    const { message, stack } = describe(error);
    // A harmless browser notice that grids trigger while resizing.
    if (message.includes("ResizeObserver loop")) return;
    const path = window.location.pathname;
    const key = `${path} ${message}`;
    if (reported.size >= MAX_REPORTS_PER_PAGE_LOAD || reported.has(key)) return;
    reported.add(key);
    // The server accepts signed-in people only.
    const { data } = await externalSupabase.auth.getSession();
    if (!data.session) return;
    await externalSupabase.functions.invoke("report-client-error", {
      body: {
        message: message.slice(0, MAX_TEXT),
        stack: stack.slice(0, MAX_TEXT),
        path: path.slice(0, 200),
        commit: __APP_COMMIT__,
      },
    });
  } catch {
    // Ignored on purpose, see above.
  }
}

/** Errors that no error screen sees: click handlers and awaited code. */
export function reportUncaughtErrors(): void {
  window.addEventListener("error", (event) => void reportError(event.error ?? { message: event.message }));
  window.addEventListener("unhandledrejection", (event) => void reportError(event.reason));
}
