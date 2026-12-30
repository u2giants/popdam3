/** The scan screens: the state of the last scan of a kind, and its stop button. */
import { asScan, cancel, current } from "../agent-requests.ts";
import { err, json } from "../http.ts";
import { typedServiceClient as serviceClient } from "../typed-client.ts";

const KINDS = ["HYGIENE_SCAN", "TIFF_SCAN"];

export async function handleGetScanRequest(body: Record<string, unknown>) {
  const kind = body.kind as string;
  if (!KINDS.includes(kind)) return err(`kind must be one of ${KINDS.join(", ")}`);
  return json({ ok: true, request: asScan(await current(serviceClient(), kind)) });
}

export async function handleCancelScanRequest(body: Record<string, unknown>) {
  const kind = body.kind as string;
  if (!KINDS.includes(kind)) return err(`kind must be one of ${KINDS.join(", ")}`);
  const db = serviceClient();
  const request = await current(db, kind);
  return json({ ok: true, cancelled: !!request && await cancel(db, request.id, "Stopped by a user.") });
}
