/**
 * Edge function: report-client-error (issue #2185).
 *
 * POST { message, stack, path, commit } writes one JSON line to the function
 * log, so website errors can be searched beside server errors. Nothing is
 * stored. It needs a signed-in person with PopDAM access (_shared/dam-gate.ts,
 * #2035), and every text is cut and masked before it is written.
 */

import { requireDamCaller } from "../_shared/dam-gate.ts";
import { corsServe, err, json } from "../_shared/http.ts";
import { maskEmailsInText } from "../_shared/log-redact.ts";

const MAX_BODY_BYTES = 10 * 1024;
const MAX_TEXT = 2_000;

/**
 * Removes what an error text can carry from a page: email addresses, tokens,
 * the query part of an address, and quoted text, which is where database
 * and JSON errors repeat what a person typed or the data that was read.
 */
function clean(value: unknown): string {
  if (typeof value !== "string") return "";
  const masked = maskEmailsInText(value)
    .replace(/\beyJ[\w-]+(\.[\w-]+)*/g, "<token>")
    .replace(/"[^"]*("|$)/g, '"<hidden>"')
    .replace(/(?<!\w)'(?:\\[\s\S]|[^'\\])*('|\\?$)/g, "'<hidden>'")
    // Keep stack line and column numbers after an absolute or relative URL.
    .replace(/(^|[\s("'=])([^\s?#"'()]+)[?#][^\s"']*?(?=:\d+:\d+(?:\s|\)|$)|[\s"')]|$)/g, "$1$2");
  return masked.slice(0, MAX_TEXT);
}

corsServe(async (req) => {
  if (req.method !== "POST") return err("Method not allowed", 405);
  const caller = await requireDamCaller(req);
  if (caller instanceof Response) return caller;

  if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) return err("Report too large", 413);
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength > MAX_BODY_BYTES) return err("Report too large", 413);

  let report: Record<string, unknown>;
  try {
    report = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return err("Invalid JSON body", 400);
  }
  if (typeof report?.message !== "string" || !report.message) return err("message is required", 400);

  console.error(JSON.stringify({
    event: "client_error",
    site: clean(req.headers.get("Origin")),
    commit: clean(report.commit),
    path: clean(report.path),
    message: clean(report.message),
    stack: clean(report.stack),
  }));
  return json({ ok: true });
});
