import { externalSupabase } from "@/lib/external-supabase";

const MAX_REPORTS_PER_PAGE_LOAD = 5;
const MAX_TEXT = 2_000;

const reported = new Set<string>();

// Only fixed labels and bundle locations may leave the browser. Error names,
// messages, frame names and even the first stack line can contain user input.
const errorTypes = new Set(["Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError", "URIError", "PageLoadError"]);
const routes = new Set([
  "/", "/login", "/forgot-password", "/reset-password", "/auth/callback", "/privacy", "/terms",
  "/__visual/property-reconciliation", "/library", "/files", "/sell-through", "/orders", "/reconcile",
  "/styles", "/settings", "/settings/ai-tagging-failures", "/settings/ai-tagging-detail",
  "/settings/scan-diagnostics", "/downloads", "/setup",
]);

function bundleFrames(stack: string): string {
  return stack.split("\n").flatMap((line) => {
    if (!/^\s*at\s/.test(line) && !line.includes("@")) return [];
    const start = line.indexOf(window.location.origin + "/assets/");
    if (start < 0) return [];
    const frame = line.slice(start + window.location.origin.length).match(/^\/assets\/[\w.-]+-([\w-]{8})\.js:(\d{1,7}):(\d{1,7})\)?$/);
    return frame ? [`bundle ${frame[1]}:${frame[2]}:${frame[3]}`] : [];
  }).join("\n").slice(0, MAX_TEXT);
}

/** A failed report is ignored on purpose: reporting must never cause an error. */
export async function reportError(error: unknown): Promise<void> {
  try {
    const raw = (error as { message?: unknown } | null)?.message;
    const message = typeof raw === "string" ? raw : "";
    const type = error instanceof Error && errorTypes.has(error.name) ? error.name : "Error";
    // A harmless browser notice that grids trigger while resizing.
    if (message.includes("ResizeObserver loop")) return;
    const path = window.location.pathname;
    const key = `${path} ${type} ${message}`;
    if (reported.size >= MAX_REPORTS_PER_PAGE_LOAD || reported.has(key)) return;
    reported.add(key);
    // The server accepts signed-in people only.
    const { data } = await externalSupabase.auth.getSession();
    if (!data.session) return;
    await externalSupabase.functions.invoke("report-client-error", {
      body: {
        message: type,
        stack: error instanceof Error ? bundleFrames(error.stack ?? "") : "",
        path: routes.has(path) ? path : "/unknown",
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
