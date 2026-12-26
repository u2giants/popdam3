import { externalSupabase } from "@/lib/external-supabase";

const MAX_REPORTS_PER_PAGE_LOAD = 5;
const MAX_TEXT = 2_000;

const reported = new Set<string>();

// Error text, custom names and even the first stack line can repeat private input.
const errorTypes = new Set(["TypeError", "RangeError", "ReferenceError", "SyntaxError", "URIError", "PageLoadError"]);

function safeStack(stack: string): string {
  // Keep source coordinates only, never function names, URLs or the exception text.
  return stack.split("\n").flatMap((line) => {
    const frame = line.match(/\.m?js:(\d{1,9}):(\d{1,9})\)?$/);
    return frame ? ["at " + frame[1] + ":" + frame[2]] : [];
  }).join("\n").slice(0, MAX_TEXT);
}

/** Report a category and source locations. Reporting must never cause an error. */
export async function reportError(error: unknown): Promise<void> {
  try {
    const text = (error as { message?: unknown } | null)?.message;
    const message = typeof text === "string" ? text : "";
    const name = error instanceof Error ? error.name : "Error";
    // A harmless browser notice that grids trigger while resizing.
    if (message.includes("ResizeObserver loop")) return;
    const path = window.location.pathname;
    const key = `${path} ${name} ${message}`;
    if (reported.size >= MAX_REPORTS_PER_PAGE_LOAD || reported.has(key)) return;
    reported.add(key);
    // The server accepts signed-in people only.
    const { data } = await externalSupabase.auth.getSession();
    if (!data.session) return;
    await externalSupabase.functions.invoke("report-client-error", {
      body: {
        message: errorTypes.has(name) ? name : "Error",
        stack: error instanceof Error ? safeStack(error.stack ?? "") : "",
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
