/** Folder listings and path tests asked of the bridge agent, through the list of agent requests (#2107). */
import { json } from "../http.ts";
import { current, enqueue, find, outcomeOf, wakeBridge } from "../agent-requests.ts";
import { typedServiceClient as serviceClient } from "../typed-client.ts";
import { optionalString } from "../validators.ts";

type Kind = "DIR_BROWSE" | "PATH_TEST";

async function ask(kind: Kind, payload: Record<string, unknown>, userId: string) {
  const db = serviceClient();
  // "system" is the server itself, not a person's id.
  const { id } = await enqueue(db, kind, payload, { requestedBy: userId === "system" ? undefined : userId });
  await wakeBridge(db, kind);
  return json({ ok: true, request_id: id });
}

/** `result` is null until the named request has ended. A request that failed gives its error. */
async function answerTo(kind: Kind, body: Record<string, unknown>, timeKey: string) {
  const db = serviceClient();
  const id = optionalString(body, "request_id");
  const request = id ? await find(db, kind, id) : await current(db, kind);
  const outcome = outcomeOf(request);
  return json({ ok: true, result: outcome && { ...outcome, request_id: request!.id, [timeKey]: request!.finished_at } });
}

export const handleRequestDirBrowse = (body: Record<string, unknown>, userId: string) =>
  ask("DIR_BROWSE", { path: optionalString(body, "path") ?? "" }, userId);
/** Tabs opened before #2107 send no request_id: they get the newest answer and compare the id themselves. */
export const handleGetDirBrowseResult = (body: Record<string, unknown>) => answerTo("DIR_BROWSE", body, "listed_at");
export const handleRequestPathTest = (userId: string) => ask("PATH_TEST", {}, userId);
export const handleGetPathTestResult = (body: Record<string, unknown>) => answerTo("PATH_TEST", body, "tested_at");
