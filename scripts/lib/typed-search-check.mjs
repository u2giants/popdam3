/**
 * Decides whether typed search is down, from the warm-up searches that the
 * production canary runs (issue #2190).
 *
 * A warm-up is down when it got no answer (no status: a thrown error or
 * timeout) or a server error (status 500 or higher). Slowness and 4xx answers
 * never count as down. The check fails only when every warm-up is down, or when
 * there were no warm-ups at all (no evidence that search works).
 *
 * The detail line names only the status codes or "no answer". It never includes
 * the query text or raw error text.
 */
const isDown = (entry) => !Number.isInteger(entry?.status) || entry.status >= 500;

export function typedSearchCheck(warmups) {
  const entries = Array.isArray(warmups) ? warmups : [];
  if (entries.length === 0) return { ok: false, detail: "no typed search warm-ups ran" };

  const down = entries.filter(isDown);
  const causes = down.map((entry) => (Number.isInteger(entry?.status) ? `HTTP ${entry.status}` : "no answer"));
  const detail = `${down.length} of ${entries.length} searches failed` +
    (causes.length > 0 ? ` (${causes.join(", ")})` : "");

  return { ok: down.length < entries.length, detail };
}
