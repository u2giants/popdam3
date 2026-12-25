/**
 * A mistake in the request, as opposed to a fault on our side (#2191).
 *
 * corsServe() answers a thrown RequestError with its status and message. Callers
 * treat 4xx as final and may send a 5xx again, so throw this only when sending
 * the same request again cannot succeed.
 */
export class RequestError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
    this.name = "RequestError";
  }
}

/**
 * A fault on our side whose message is written for the reader and holds nothing
 * private. corsServe() shows it with the reference; every other fault gets the
 * general text.
 */
export class ReadableFault extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReadableFault";
  }
}

/**
 * The request body, which must be a JSON object. Typed like `req.json()`.
 * `allowEmpty` accepts a request without a body, for actions that need none.
 */
export async function readJsonObject(req: Request, { allowEmpty = false } = {}): Promise<ReturnType<typeof JSON.parse>> {
  const text = await req.text();
  if (allowEmpty && text.trim() === "") return {};
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new RequestError("Invalid JSON body");
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw new RequestError("The body must be a JSON object");
  return body;
}
